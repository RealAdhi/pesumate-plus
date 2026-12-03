// Service worker (Phase 0): injects the heavy engine into the requesting tab's
// isolated world only when the user starts an export.
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'pm:load-engine' && sender.tab) {
    chrome.scripting
      .executeScript({ target: { tabId: sender.tab.id, frameIds: [sender.frameId || 0] }, files: ['engine.js'] })
      .then(() => sendResponse({ ok: true }), (e) => sendResponse({ ok: false, error: String(e && e.message) }));
    return true;
  }
  return false;
});
