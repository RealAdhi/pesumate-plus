// Phase 0 engine, injected on demand into the content script's isolated world
// (keeps pdf-lib/fflate off every other PESU page, P1).
import { mergePdfs } from './pdfmerge.js';
import { buildZip } from './zip.js';

async function build(files, opts) {
  const report = [];
  let pdf = null;
  let zip = null;
  if (opts.pdf) {
    const pdfs = files.filter((f) => f.type.kind === 'pdf');
    if (pdfs.length) {
      const { doc, results } = await mergePdfs(pdfs);
      report.push(...results);
      if (doc.getPageCount()) pdf = { bytes: await doc.save(), pages: doc.getPageCount() };
    }
  }
  if (opts.zip) {
    const entries = files.filter((f) => f.type.kind !== 'html').map((f) => ({ path: f.zipPath, bytes: f.bytes }));
    if (entries.length) zip = { bytes: buildZip(entries), count: entries.length };
  }
  return { pdf, zip, report };
}

globalThis.PESUmateEngine = { build, version: 0 };
