import { sanitizeFilename, pad2 } from '../core/names.js';
import { buildMergedPdf } from './pdfbuild.js';

const encoder = new TextEncoder();
const hash = async bytes => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
  byte => byte.toString(16).padStart(2, '0')).join('');

export async function buildFolio(exp, options, check) {
  const title = exp.title.slice(0, 120);
  const state = { settings: {}, docs: {}, scopes: {}, collections: {} };
  const entries = [], files = [], payload = [], skipped = [];
  const filenames = new Set();
  for (const group of exp.groups) {
    for (const file of group.files) {
      check();
      let bytes = file.type.kind === 'pdf' && !file.encrypted ? file.bytes : null;
      if (!bytes && (file.model || file.type.kind === 'image')) {
        const pdf = await buildMergedPdf({ title: file.title, groups: [{ ...group, files: [file] }] },
          { ...options, convert: true, contents: false });
        if (pdf.results[0]?.status !== 'placeholder') bytes = pdf.bytes;
      }
      if (!bytes) {
        skipped.push({ title: file.title, reason: 'Unavailable as a Folio PDF. Use ZIP of originals.' });
        continue;
      }
      const id = await hash(bytes);
      if (Object.hasOwn(state.docs, id)) continue;
      const stem = sanitizeFilename(pad2(group.index + 1) + ' - ' + file.fileName.replace(/\.[^.]+$/, ''), 'Deck', 110);
      let filename = stem + '.pdf';
      let suffix = 2;
      while (filenames.has(filename.toLowerCase())) filename = stem + ' (' + suffix++ + ').pdf';
      filenames.add(filename.toLowerCase());
      const path = 'pdf:' + id;
      const entry = { id, path, title: file.title, filename };
      entries.push(entry);
      state.docs[id] = { marks: {}, notes: {} };
      state.collections[path] = {
        path, kind: 'file', title: file.title, originalTitle: file.title, entries: [entry], deckTab: true,
      };
      files.push({ id, size: bytes.byteLength });
      payload.push(bytes);
    }
  }
  if (!entries.length) return { blob: null, skipped };
  const path = 'group:' + await hash(encoder.encode(JSON.stringify([title, entries.map(entry => entry.id)])));
  state.collections[path] = {
    path, kind: 'folder', title, originalTitle: title, entries, resume: entries[0].id, touched: Date.now(),
  };
  state.scopes[path] = { docs: {}, intervals: [], epoch: 0 };
  const manifest = encoder.encode(JSON.stringify({ format: 'folio-web-library', version: 1, state, files }));
  if (manifest.byteLength > 32 * 1024 * 1024) throw new Error('This unit is too large for one Folio backup.');
  const header = new ArrayBuffer(4);
  new DataView(header).setUint32(0, manifest.byteLength);
  return { blob: new Blob([header, manifest, ...payload], { type: 'application/octet-stream' }), skipped };
}
