// Runs inside the Folio page (main world): imports the bundle with Folio's own
// backup restore, then opens the unit. Existing notes and progress are kept.
(() => {
  const note = (text) => {
    let box = document.getElementById('pesumate-note');
    if (!box) {
      box = document.createElement('div');
      box.id = 'pesumate-note';
      box.setAttribute('role', 'status');
      box.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483647;'
        + 'max-width:min(90vw,520px);padding:12px 16px;background:#f6dc84;color:#111;border:3px solid #111;'
        + 'box-shadow:5px 5px 0 #0008;font:600 14px/1.4 system-ui,sans-serif;text-align:center';
      document.body.append(box);
    }
    box.textContent = text;
  };

  const ready = async () => {
    for (let i = 0; i < 150; i++) {
      if (window.folioWebTransfer) return window.folioWebTransfer;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('this version of Folio has no import hook');
  };

  // Last resort: save the bundle so it can be imported by hand.
  const download = (file) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
  };

  if (location.hash.startsWith('#pesumate=')) note('PESUmate is bringing your slides over...');

  window.addEventListener('message', async (e) => {
    if (e.source !== window || !e.data || e.data.source !== 'pesumate-bridge') return;
    const { file, error } = e.data;
    if (error) return note('PESUmate: ' + error);
    note('Adding your slides to Folio...');
    try {
      const { primary } = await (await ready()).restore(file);
      window.postMessage({ source: 'pesumate-page', imported: true }, location.origin);
      location.replace(location.pathname + (primary ? '?deck=' + encodeURIComponent(primary.path) : ''));
    } catch (err) {
      download(file);
      note('Could not add the slides automatically (' + err.message + '). The .folio file was downloaded: press "Import backup" and choose it.');
    }
  });
})();
