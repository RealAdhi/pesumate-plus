// Service worker: stateless relay between the course tab (content script) and
// the offscreen document that does the heavy work, plus chrome.downloads.
// Every message carries tabId/frameId, so a restarted worker loses nothing.

const OFFSCREEN = 'offscreen.html';
const ORIGIN = 'https://www.pesuacademy.com';
const FOLIO = 'https://youngcaptainkeos.github.io/Folio/';
const tokenPattern = /^[a-f0-9]{32}$/;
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

  // From the offscreen document.
  if (msg.target !== 'sw') return false;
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
  if (msg.type === 'open-folio' && sender.url === chrome.runtime.getURL(OFFSCREEN)) {
    if (!tokenPattern.test(msg.token)) return false;
    const fragment = new URLSearchParams({ pesumate: chrome.runtime.id, transfer: msg.token });
    chrome.tabs.create({ url: FOLIO + '#' + fragment })
      .then(() => sendResponse({ ok: true }), error => sendResponse({ ok: false, error: error.message }));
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

chrome.runtime.onMessageExternal.addListener((message, sender, respond) => {
  let url;
  try { url = new URL(sender.url); } catch { return false; }
  if (url.origin + url.pathname !== FOLIO || !Number.isInteger(sender.tab?.id) ||
      sender.frameId !== 0 || message?.type !== 'pesumate:folio' || !tokenPattern.test(message.token) ||
      !['info', 'read', 'done', 'failed'].includes(message.action)) return false;
  const { token, action, offset } = message;
  if (action === 'read' && (!Number.isSafeInteger(offset) || offset < 0)) return false;
  scheduleClose();
  chrome.runtime.sendMessage({ target: 'offscreen', type: 'folio-chunk', token, action, offset, tabId: sender.tab.id })
    .then(result => respond(result), () => respond({ ok: false, error: 'The Folio transfer has expired.' }));
  return true;
});
