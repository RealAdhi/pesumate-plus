// Service worker: stateless relay between the course tab (content script) and
// the offscreen document that does the heavy work, plus chrome.downloads.
// Every message carries tabId/frameId, so a restarted worker loses nothing.

import { getHandoff, dropHandoff } from '../core/handoff.js';

const OFFSCREEN = 'offscreen.html';
const ORIGIN = 'https://www.pesuacademy.com';
let creating = null;
let idleTimer = null;

async function ensureOffscreen() {
  clearTimeout(idleTimer);
  if (await chrome.offscreen.hasDocument()) return;
  if (!creating) {
    creating = chrome.offscreen
      .createDocument({
        url: OFFSCREEN,
        reasons: ['BLOBS', 'WORKERS'],
        justification: 'Download course files and build the merged PDF/ZIP/Markdown/DOCX outputs without blocking the page.',
      })
      .finally(() => { creating = null; });
  }
  await creating;
}

const FOLIO = 'https://youngcaptainkeos.github.io/Folio/';

const toBase64 = (u8) => {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
};

// The Folio tab collects the parked bundle in 4 MB pieces.
async function folioPiece(msg) {
  if (msg.type === 'pm:folio-done') {
    await dropHandoff(msg.id);
    return { ok: true };
  }
  const hit = await getHandoff(msg.id);
  if (!hit) return { ok: false, error: 'This hand-over has expired. Press "Open in Folio" again.' };
  const end = Math.min(hit.blob.size, msg.offset + 4 * 1024 * 1024);
  const data = toBase64(new Uint8Array(await hit.blob.slice(msg.offset, end).arrayBuffer()));
  return { ok: true, name: hit.name, data, next: end, done: end >= hit.blob.size };
}

// Close the offscreen document (and free its memory) a while after the last job.
function scheduleClose() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(async () => {
    try { if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument(); } catch { /* already closed */ }
  }, 90000);
}

// Only course-file paths on the PESU host are ever fetched (defence in depth).
export function validItem(it) {
  return it && typeof it.url === 'string' && /^\/Academy\/[as]\/referenceMeterials\/download(slide)?coursedoc\/[\w-]+$/.test(it.url);
}

function waitForDownload(id) {
  return new Promise((resolve) => {
    const done = (state) => {
      chrome.downloads.onChanged.removeListener(listener);
      chrome.downloads.search({ id }).then(([d]) => resolve({ ok: state === 'complete', state, name: d ? d.filename.split(/[\\/]/).pop() : '', error: d && d.error }));
    };
    const listener = (delta) => {
      if (delta.id !== id || !delta.state) return;
      if (delta.state.current === 'complete' || delta.state.current === 'interrupted') done(delta.state.current);
    };
    chrome.downloads.onChanged.addListener(listener);
    chrome.downloads.search({ id }).then(([d]) => { if (d && (d.state === 'complete' || d.state === 'interrupted')) done(d.state); });
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;

  // From the content script.
  if ((msg.type === 'pm:export' || msg.type === 'pm:download-one') && sender.tab) {
    const items = msg.type === 'pm:export' ? msg.job.items : [msg.item];
    if (!items.every(validItem)) { sendResponse({ ok: false, error: 'Unexpected file URL' }); return false; }
    ensureOffscreen()
      .then(() => chrome.runtime.sendMessage({ ...msg, target: 'offscreen', origin: ORIGIN, tabId: sender.tab.id, frameId: sender.frameId || 0 }))
      .then(() => sendResponse({ ok: true }), (e) => sendResponse({ ok: false, error: String(e && e.message) }));
    return true;
  }
  if (msg.type === 'pm:cancel' && sender.tab) {
    chrome.runtime.sendMessage({ target: 'offscreen', type: 'pm:cancel', jobId: msg.jobId }).catch(() => {});
    return false;
  }

  // From the content script on the Folio page.
  if (msg.type === 'pm:folio-piece' || msg.type === 'pm:folio-done') {
    if (!sender.tab || !String(sender.url || '').startsWith(FOLIO)) return false;
    folioPiece(msg).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e && e.message) }));
    return true;
  }

  // From the offscreen document.
  if (msg.target !== 'sw') return false;
  if (msg.type === 'open-folio') {
    chrome.tabs.create({ url: FOLIO + '#pesumate=' + encodeURIComponent(msg.id) })
      .then(() => sendResponse({ ok: true }), (e) => sendResponse({ ok: false, error: String(e && e.message) }));
    return true;
  }
  if (msg.type === 'event') {
    chrome.tabs.sendMessage(msg.tabId, { type: 'pm:event', jobId: msg.jobId, event: msg.event }, { frameId: msg.frameId }).catch(() => {});
    if (msg.event && (msg.event.type === 'done' || msg.event.type === 'error')) scheduleClose();
    return false;
  }
  if (msg.type === 'relay-fetch') {
    chrome.tabs.sendMessage(msg.tabId, { type: 'pm:relay-fetch', reqId: msg.reqId, url: msg.url }, { frameId: msg.frameId })
      .then(() => sendResponse({ ok: true }), (e) => sendResponse({ ok: false, error: String(e && e.message) }));
    return true;
  }
  if (msg.type === 'save') {
    chrome.downloads
      .download({ url: msg.url, filename: msg.filename, conflictAction: 'uniquify', saveAs: false })
      .then(waitForDownload)
      .then(sendResponse, (e) => sendResponse({ ok: false, error: String(e && e.message) }));
    return true;
  }
  return false;
});
