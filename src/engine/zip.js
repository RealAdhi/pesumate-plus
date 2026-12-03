import { zipSync } from 'fflate';

// Formats that are already compressed: store them (P5).
const STORE_EXT = new Set(['pdf', 'pptx', 'docx', 'xlsx', 'zip', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'mp4', 'mp3']);

// entries: [{path, bytes}] -> Uint8Array (ZIP)
export function buildZip(entries) {
  const tree = {};
  for (const e of entries) {
    const ext = (e.path.match(/\.([^./]+)$/) || [])[1];
    const level = ext && STORE_EXT.has(ext.toLowerCase()) ? 0 : 6;
    tree[e.path] = [e.bytes instanceof Uint8Array ? e.bytes : new Uint8Array(e.bytes), { level }];
  }
  return zipSync(tree);
}
