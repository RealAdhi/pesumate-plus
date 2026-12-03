import { PDFDocument } from 'pdf-lib';

// Append every PDF's pages in order. Encrypted PDFs are not merged (pdf-lib
// cannot decrypt them; ignoreEncryption would produce blank/garbled pages, B08).
export async function mergePdfs(files, onStep) {
  const out = await PDFDocument.create();
  const results = [];
  for (const f of files) {
    if (onStep) onStep(f);
    if (f.encrypted) {
      results.push({ file: f, status: 'skipped', reason: 'encrypted PDF (original kept in ZIP)' });
      continue;
    }
    try {
      const src = await PDFDocument.load(f.bytes, { updateMetadata: false });
      const startPage = out.getPageCount();
      const pages = await out.copyPages(src, src.getPageIndices());
      for (const p of pages) out.addPage(p);
      results.push({ file: f, status: 'merged', startPage, pages: pages.length });
    } catch (e) {
      results.push({ file: f, status: 'failed', reason: 'could not read PDF: ' + (e && e.message ? e.message : e) });
    }
  }
  return { doc: out, results };
}
