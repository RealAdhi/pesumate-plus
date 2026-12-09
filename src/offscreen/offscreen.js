// Offscreen document: runs export jobs (download, convert, build outputs) in
// the extension's own origin, away from the PESU page. Talks to the service
// worker only (which relays to the tab and owns chrome.downloads).
import { runExport } from '../engine/job.js';
import { describeFile } from '../engine/files.js';
import { fetchWithRetry } from '../core/net.js';
import { PmError, errMsg } from '../core/errors.js';
import { sniff } from '../core/sniff.js';
import { sanitizeFilename } from '../core/names.js';

const folioTransfers = new Map();
const folioChunkSize = 512 * 1024;
const jobs = new Map(); // jobId -> {ctrl, ctx, relay: bool}
const relays = new Map(); // reqId -> {chunks, resolve, reject, meta}

const toSw = (m) => chrome.runtime.sendMessage({ target: 'sw', ...m });

function emitter(ctx) {
  const last = new Map();
  return (event, throttleKey) => {
    if (throttleKey) {
      const now = Date.now();
      if (now - (last.get(throttleKey) || 0) < 200) return;
      last.set(throttleKey, now);
    }
    toSw({ type: 'event', jobId: ctx.jobId, tabId: ctx.tabId, frameId: ctx.frameId, event }).catch(() => {});
  };
}

// ── Fetching ──
// Direct: from the extension origin with the user's cookies (host permission,
// no CORS). Fallback "relay": the content script fetches in the page's origin
// and streams the bytes here (used if the site rejects extension requests).
function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function relayFetch(ctx, url, signal) {
  const reqId = ctx.jobId + ':' + Math.random().toString(36).slice(2);
  return new Promise((resolve, reject) => {
    const onAbort = () => { relays.delete(reqId); reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' })); };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    relays.set(reqId, { chunks: [], resolve: (v) => { signal && signal.removeEventListener('abort', onAbort); resolve(v); }, reject });
    toSw({ type: 'relay-fetch', reqId, url, tabId: ctx.tabId, frameId: ctx.frameId }).then((r) => {
      if (!r || !r.ok) { relays.delete(reqId); reject(new PmError('relay', 'Page relay unavailable: ' + (r && r.error))); }
    });
  });
}

function onRelayChunk(msg) {
  const r = relays.get(msg.reqId);
  if (!r) return;
  if (msg.error) { relays.delete(msg.reqId); r.reject(new PmError(msg.code || 'relay', msg.error)); return; }
  if (msg.data) r.chunks.push(b64ToBytes(msg.data));
  if (msg.meta) r.meta = msg.meta;
  if (msg.done) {
    relays.delete(msg.reqId);
    const len = r.chunks.reduce((a, c) => a + c.length, 0);
    const bytes = new Uint8Array(len);
    let o = 0;
    for (const c of r.chunks) { bytes.set(c, o); o += c.length; }
    r.resolve({ bytes, contentDisposition: (r.meta && r.meta.cd) || '', contentType: (r.meta && r.meta.ct) || '' });
  }
}

function makeFetcher(state, ctx) {
  return async (item, { signal, onProgress } = {}) => {
    if (!state.relay) {
      try {
        const res = await fetchWithRetry(ctx.origin + item.url, { signal, credentials: 'include', onProgress });
        if (sniff(res.bytes).kind !== 'html') return res;
        state.relay = true; // got the login page: cookies not sent to us
      } catch (e) {
        if (e.name === 'AbortError' || e.code === 'cancelled') throw e;
        if (!(e.code === 'http' && (e.status === 401 || e.status === 403)) && e.code !== 'network') throw e;
        state.relay = true;
      }
      console.info('[PESUmate+] switching to page relay for downloads');
    }
    return relayFetch(ctx, item.url, signal);
  };
}

// ── Saving through chrome.downloads (via the service worker) ──
async function save(ctx, bytes, name, mime, folder) {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  try {
    const filename = 'PESUmate/' + (folder ? sanitizeFilename(folder, 'Export', 100) + '/' : '') + sanitizeFilename(name, 'file', 120);
    const r = await toSw({ type: 'save', url, filename });
    if (!r || !r.ok) throw new Error('Saving ' + name + ' failed' + (r && (r.error || r.state) ? ': ' + (r.error || r.state) : ''));
    return { name, finalName: r.name };
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}

async function openFolio(blob) {
  if (blob.size > 512 * 1024 * 1024) throw new Error('This unit is too large to open directly. Import the Folio backup instead.');
  const token = crypto.randomUUID().replaceAll('-', '');
  let settle;
  const delivery = new Promise(resolve => { settle = resolve; });
  const transfer = { blob, settle, tabId: null, offset: 0, expiry: null };
  folioTransfers.set(token, transfer);
  updateFolioTimeout(transfer, 20_000);
  try {
    const result = await toSw({ type: 'open-folio', token });
    if (!result?.ok) throw new Error(result?.error || 'Could not open Folio Web.');
    if (!await delivery) throw new Error('Folio Web did not complete the import. Import the downloaded backup instead.');
  } finally {
    clearTimeout(transfer.expiry);
    folioTransfers.delete(token);
  }
}

function updateFolioTimeout(transfer, ms = 90_000) {
  clearTimeout(transfer.expiry);
  transfer.expiry = setTimeout(() => transfer.settle(false), ms);
}

async function folioChunk({ token, action, offset, tabId }) {
  const transfer = folioTransfers.get(token);
  if (!transfer || (transfer.tabId !== null && transfer.tabId !== tabId)) {
    return { ok: false, error: 'The Folio transfer has expired or was opened in another tab.' };
  }
  if (action === 'info' && transfer.tabId === null) {
    transfer.tabId = tabId;
    updateFolioTimeout(transfer);
    return { ok: true, size: transfer.blob.size, chunkSize: folioChunkSize };
  }
  if (transfer.tabId !== tabId) return { ok: false };
  if (action === 'failed' || (action === 'done' && transfer.offset === transfer.blob.size)) {
    transfer.settle(action === 'done');
    return { ok: true };
  }
  if (action !== 'read' || offset !== transfer.offset || offset >= transfer.blob.size || transfer.reading) {
    return { ok: false, error: 'An unexpected chunk was requested.' };
  }
  updateFolioTimeout(transfer);
  transfer.reading = true;
  try {
    const bytes = new Uint8Array(await transfer.blob.slice(offset, offset + folioChunkSize).arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 16384) binary += String.fromCharCode(...bytes.subarray(i, i + 16384));
    transfer.offset += bytes.length;
    return { ok: true, offset, data: btoa(binary) };
  } finally { transfer.reading = false; }
}

// ── Image conversion for formats pdf-lib/Word cannot embed ──
async function toPng(bytes, mime) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime || 'application/octet-stream' }));
  const s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.max(1, Math.round(bmp.width * s)), Math.max(1, Math.round(bmp.height * s)));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
}

let pdfjsPromise = null;
function loadPdfjs() {
  if (!pdfjsPromise) {
    const url = chrome.runtime.getURL('pdfjs/pdf.min.mjs');
    pdfjsPromise = import(url).then((lib) => {
      lib.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('pdfjs/pdf.worker.min.mjs');
      return lib;
    });
  }
  return pdfjsPromise;
}

// ── Jobs ──
async function startExport(msg) {
  const ctx = { jobId: msg.jobId, tabId: msg.tabId, frameId: msg.frameId, origin: msg.origin };
  const ctrl = new AbortController();
  const state = { relay: !!msg.job.forceRelay };
  jobs.set(msg.jobId, { ctrl });
  const emit = emitter(ctx);
  const keepAlive = setInterval(() => emit({ type: 'ping' }), 20000);
  try {
    const result = await runExport(msg.job, {
      signal: ctrl.signal,
      fetch: makeFetcher(state, ctx),
      save: (bytes, name, mime) => save(ctx, bytes, name, mime, msg.job.base),
      onItem: (uuid, cls, text) => emit({ type: 'item', uuid, cls, text }, cls === 'busy' ? uuid : null),
      onProgress: (pct, text) => emit({ type: 'progress', pct, text }, pct >= 100 ? null : 'progress'),
      loadPdfjs,
      openFolio,
      toPng,
    });
    emit({ type: 'done', result: { ...result, relay: state.relay } });
  } catch (e) {
    emit({ type: 'error', error: errMsg(e), code: e && (e.code || e.name) });
  } finally {
    clearInterval(keepAlive);
    jobs.delete(msg.jobId);
  }
}

async function downloadOne(msg) {
  const ctx = { jobId: msg.jobId, tabId: msg.tabId, frameId: msg.frameId, origin: msg.origin };
  const ctrl = new AbortController();
  jobs.set(msg.jobId, { ctrl });
  const emit = emitter(ctx);
  try {
    const res = await makeFetcher({ relay: !!msg.forceRelay }, ctx)(msg.item, { signal: ctrl.signal });
    const f = describeFile({ ...msg.item, classIndex: msg.item.classIndex || 0 }, res, new Map());
    if (f.type.kind === 'html') throw new PmError('login', 'Got a web page instead of the file - log in again?');
    const r = await save(ctx, f.bytes, f.fileName, f.type.mime, '');
    emit({ type: 'done', result: { name: r.name } });
  } catch (e) {
    emit({ type: 'error', error: errMsg(e), code: e && (e.code || e.name) });
  } finally {
    jobs.delete(msg.jobId);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  if (!msg) return false;
  if (msg.type === 'pm:relay-chunk') { onRelayChunk(msg); return false; }
  if (msg.target !== 'offscreen') return false;
  if (msg.type === 'folio-chunk' && sender.id === chrome.runtime.id && !sender.tab) {
    folioChunk(msg).then(respond, () => respond({ ok: false, error: 'Could not read the Folio backup.' }));
    return true;
  }
  if (msg.type === 'pm:export') startExport(msg);
  else if (msg.type === 'pm:download-one') downloadOne(msg);
  else if (msg.type === 'pm:cancel') { const j = jobs.get(msg.jobId); if (j) j.ctrl.abort(); }
  return false;
});
