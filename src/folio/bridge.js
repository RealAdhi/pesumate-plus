// Runs on the Folio web page (isolated world). Collects the bundle PESUmate
// parked and passes it to the page. Nothing leaves the browser.
(async () => {
  const match = location.hash.match(/^#pesumate=([\w-]+)$/);
  if (!match) return;
  const id = match[1];
  history.replaceState(null, '', location.pathname);
  const post = (message) => window.postMessage({ source: 'pesumate-bridge', ...message }, location.origin);

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'pesumate-page' || !e.data.imported) return;
    chrome.runtime.sendMessage({ type: 'pm:folio-done', id }).catch(() => {});
  });

  try {
    const parts = [];
    let offset = 0;
    let name = 'PESU unit.folio';
    for (;;) {
      const r = await chrome.runtime.sendMessage({ type: 'pm:folio-piece', id, offset });
      if (!r || !r.ok) throw new Error((r && r.error) || 'PESUmate did not answer');
      const bin = atob(r.data);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      parts.push(bytes);
      offset = r.next;
      name = r.name;
      if (r.done) break;
    }
    post({ file: new File(parts, name, { type: 'application/octet-stream' }) });
  } catch (e) {
    post({ error: e.message });
  }
})();
