// Offscreen document: runs export jobs (download, convert, build outputs) in
// the extension's own origin, away from the PESU page. Talks to the service
// worker only (which relays to the tab and owns chrome.downloads).
import { darkenPdf } from '../engine/darkpdf.js';
import { putHandoff } from '../core/handoff.js';
import { runExport } from '../engine/job.js';
import { describeFile } from '../engine/files.js';
import { fetchWithRetry } from '../core/net.js';
import { PmError, errMsg } from '../core/errors.js';
import { sniff } from '../core/sniff.js';
import { sanitizeFilename } from '../core/names.js';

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

// ── Pictures ──
// Encode with toDataURL: in a hidden document convertToBlob waits for idle time,
// about a second per picture.
function encodeCanvas(canvas, mime, quality) {
  return b64ToBytes(canvas.toDataURL(mime, quality).split(',')[1]);
}

function newCanvas(width, height) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

// For formats pdf-lib/Word cannot embed.
async function toPng(bytes, mime) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime || 'application/octet-stream' }));
  const s = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
  const c = newCanvas(Math.max(1, Math.round(bmp.width * s)), Math.max(1, Math.round(bmp.height * s)));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return encodeCanvas(c, 'image/png');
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

// JPEG pictures inside PDFs, for dark mode.
const imageCodec = {
  async decodeJpeg(bytes) {
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }), { colorSpaceConversion: 'none' });
    const c = newCanvas(bmp.width, bmp.height);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0);
    bmp.close();
    return g.getImageData(0, 0, c.width, c.height);
  },
  async encodeJpeg({ data, width, height }) {
    const c = newCanvas(width, height);
    c.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
    return encodeCanvas(c, 'image/jpeg', 0.9);
  },
};

// PowerPoint slides as pictures (slides.js, loaded for the first deck only).
async function renderDeck(bytes, options) {
  const { renderDeck: render } = await import(chrome.runtime.getURL('slides.js'));
  return render(bytes, {
    ...options,
    pdfjs: { moduleUrl: chrome.runtime.getURL('pdfjs/pdf.min.mjs'), workerUrl: chrome.runtime.getURL('pdfjs/pdf.worker.min.mjs') },
  });
}

// "Open in Folio": park the bundle, open the reader, wait for it to say it has it.
const waiting = new Map(); // token -> resolve(ok)
async function handoff(bytes, name) {
  const id = await putHandoff(new Blob([bytes], { type: 'application/octet-stream' }), name);
  let timer;
  const reply = new Promise((resolve) => {
    waiting.set(id, resolve);
    timer = setTimeout(() => resolve(false), 60000);
  });
  try {
    const r = await toSw({ type: 'open-folio', id });
    if (!r || !r.ok) throw new Error('could not open a tab');
    if (!(await reply)) throw new Error('Folio did not take the files');
  } finally {
    clearTimeout(timer);
    waiting.delete(id);
  }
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
      toPng,
      imageCodec,
      handoff,
      renderDeck,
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
    let bytes = f.bytes;
    if (msg.dark && f.type.kind === 'pdf' && !f.encrypted) {
      try { bytes = await darkenPdf(f.bytes, { codec: imageCodec, signal: ctrl.signal }); } catch { /* keep the original */ }
    }
    const r = await save(ctx, bytes, f.fileName, f.type.mime, '');
    emit({ type: 'done', result: { name: r.name } });
  } catch (e) {
    emit({ type: 'error', error: errMsg(e), code: e && (e.code || e.name) });
  } finally {
    jobs.delete(msg.jobId);
  }
}

chrome.runtime.onMessage.addListener((msg) => {
  if (!msg) return false;
  if (msg.type === 'pm:relay-chunk') { onRelayChunk(msg); return false; }
  if (msg.target !== 'offscreen') return false;
  if (msg.type === 'folio-result') { waiting.get(msg.token)?.(msg.ok); return false; }
  if (msg.type === 'pm:export') startExport(msg);
  else if (msg.type === 'pm:download-one') downloadOne(msg);
  else if (msg.type === 'pm:cancel') { const j = jobs.get(msg.jobId); if (j) j.ctrl.abort(); }
  return false;
});
