// Folio study bundle (.folio, format version 1), as read by Folio's desktop and
// web apps (github.com/youngcaptainkeos/folio):
//   4-byte big-endian JSON length, JSON manifest, then the PDFs back to back.
// PDFs are identified by their SHA-256, so notes survive a re-export.

const enc = new TextEncoder();
const MAX_MANIFEST = 32 * 1024 * 1024;

async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

const asBytes = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));

/**
 * title: collection name; decks: [{name, bytes}] in reading order (PDF bytes).
 * Returns {bytes, count, path} where path is the collection to open.
 */
export async function buildFolio(title, decks) {
  const docs = {};
  const collections = {};
  const files = [];
  const entries = [];
  const used = new Set();
  for (const deck of decks) {
    const bytes = asBytes(deck.bytes);
    const id = await sha256(bytes);
    if (docs[id]) continue; // the same PDF attached to two classes
    let name = deck.name;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = deck.name + ' (' + n + ')';
    used.add(name.toLowerCase());
    docs[id] = { marks: {}, notes: {} };
    entries.push({ id, path: 'pdf:' + id, filename: name + '.pdf', title: name });
    files.push({ id, bytes });
  }
  if (!entries.length) throw new Error('Nothing here can be opened in Folio (it reads PDF, PowerPoint and Word files).');

  const name = String(title).trim().slice(0, 120) || 'PESU unit';
  let path = entries[0].path;
  if (entries.length === 1) {
    collections[path] = { path, kind: 'file', title: name, originalTitle: name, entries };
  } else {
    path = 'group:' + (await sha256(enc.encode(JSON.stringify([name, entries.map((e) => e.id)]))));
    collections[path] = { path, kind: 'folder', title: name, originalTitle: name, entries };
    for (const e of entries) {
      collections[e.path] = { path: e.path, kind: 'file', title: e.title, originalTitle: e.title, entries: [e], deckTab: true };
    }
  }

  const manifest = enc.encode(JSON.stringify({
    format: 'folio-web-library',
    version: 1,
    state: { settings: {}, docs, scopes: {}, collections },
    files: files.map((f) => ({ id: f.id, size: f.bytes.length })),
  }));
  if (manifest.length > MAX_MANIFEST) throw new Error('Too many files for one Folio bundle.');
  const out = new Uint8Array(4 + manifest.length + files.reduce((n, f) => n + f.bytes.length, 0));
  new DataView(out.buffer).setUint32(0, manifest.length);
  out.set(manifest, 4);
  let offset = 4 + manifest.length;
  for (const f of files) {
    out.set(f.bytes, offset);
    offset += f.bytes.length;
  }
  return { bytes: out, count: files.length, path };
}
