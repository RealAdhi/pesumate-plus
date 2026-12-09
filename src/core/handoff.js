// A parked .folio bundle, shared between the offscreen document and the
// service worker (both on the extension's origin).
function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('pesumate-handoff', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('bundles');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, use) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('bundles', mode);
      const req = use(tx.objectStore('bundles'));
      tx.oncomplete = () => resolve(req && req.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

/** Only the newest bundle is kept. The id is the one-time token Folio asks with. */
export async function putHandoff(blob, name) {
  const id = crypto.randomUUID().replaceAll('-', '');
  await run('readwrite', (store) => {
    store.clear();
    return store.put({ blob, name }, id);
  });
  return id;
}
export const getHandoff = (id) => run('readonly', (store) => store.get(id));
export const dropHandoff = (id) => run('readwrite', (store) => store.delete(id));
