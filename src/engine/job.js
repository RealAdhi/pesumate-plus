// Export pipeline: download -> identify -> extract structure -> build outputs.
// Environment-free: all I/O goes through `io`, so the whole pipeline runs in
// Node tests with fixture files and in the offscreen document in Chrome.
import { runPool } from '../core/net.js';
import { PmError, errMsg } from '../core/errors.js';
import { sanitizeFilename, pad2, formatSize } from '../core/names.js';
import { describeFile } from './files.js';
import { parsePptx } from './pptx.js';
import { parseDocx } from './docx-read.js';
import { extractPdf } from './pdftext.js';
import { buildMergedPdf, buildDeckPdf } from './pdfbuild.js';
import { darkenPdf } from './darkpdf.js';
import { buildFolio } from './folio.js';
import { buildZip } from './zip.js';
import { renderMarkdown, renderText, kindLabel } from './render-text.js';
import { buildDocx } from './docx-write.js';

const enc = new TextEncoder();

import { OUTPUTS, FLAGS } from './options.js';

export { OUTPUTS, FLAGS };

function today() {
  const d = new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function summarizeModel(f) {
  if (!f.model || f.model.kind === 'document') return f.type.ext.toUpperCase();
  const n = f.model.units.length;
  const word = f.model.kind === 'slides' ? 'slide' : f.model.kind === 'pages' ? 'page' : 'part';
  return f.type.ext.toUpperCase() + ' · ' + n + ' ' + word + (n === 1 ? '' : 's');
}

export async function runExport(job, io) {
  const { signal } = io;
  const outputs = new Set(job.outputs);
  const flags = new Set(job.flags || []);
  const items = job.items;
  const used = new Map();
  const needText = outputs.has('md') || outputs.has('txt') || outputs.has('docx');
  const needPages = outputs.has('pdf') || outputs.has('folio');
  const dark = flags.has('dark');
  let done = 0;
  const check = () => { if (signal && signal.aborted) throw new PmError('cancelled', 'Cancelled'); };

  // 1. Download (bounded pool; the fetcher retries and times out).
  const res = await runPool(items, job.concurrency || 3, async (item) => {
    io.onItem(item.uuid, 'busy', 'downloading…');
    try {
      const r = await io.fetch(item, { signal, onProgress: (got) => io.onItem(item.uuid, 'busy', formatSize(got)) });
      const f = describeFile(item, r, used);
      if (f.type.kind === 'html') throw new PmError('login', 'got a web page instead of the file (logged out?)');
      io.onItem(item.uuid, 'busy', f.type.ext.toUpperCase() + ' · ' + formatSize(f.size));
      return f;
    } catch (e) {
      io.onItem(item.uuid, 'bad', errMsg(e));
      throw e;
    } finally {
      done++;
      io.onProgress(2 + (done / items.length) * 63, 'Downloaded ' + done + '/' + items.length);
    }
  }, signal);
  check();
  const files = res.filter((r) => r.value).map((r) => r.value);
  const problems = res.flatMap((r, i) => (r.error ? [{ item: items[i], reason: errMsg(r.error) }] : []));
  if (!files.length) {
    const first = res.find((r) => r.error);
    throw new PmError(first && first.error.code === 'login' ? 'login' : 'download', 'No file could be downloaded' + (first ? ': ' + errMsg(first.error) : ''));
  }

  // 2. Structure (only what the chosen outputs need).
  let pdfjs = null;
  for (let i = 0; i < files.length; i++) {
    check();
    const f = files[i];
    io.onProgress(65 + (i / files.length) * 15, 'Reading ' + f.fileName);
    try {
      if (f.type.kind === 'pptx' && (needText || needPages)) f.model = parsePptx(f.bytes);
      else if (f.type.kind === 'docx' && (needText || needPages)) f.model = parseDocx(f.bytes);
      else if (f.type.kind === 'pdf' && (needText || (f.encrypted && outputs.has('pdf')))) {
        if (!pdfjs) pdfjs = await io.loadPdfjs();
        f.model = await extractPdf(f.bytes, pdfjs);
      }
      if (f.model && io.toPng) {
        // Pre-convert images pdf-lib/Word cannot embed (GIF, BMP, WebP...) where the browser can.
        for (const u of f.model.units) for (const b of u.blocks) {
          if (b.t === 'img' && !['png', 'jpg', 'jpeg'].includes(b.ext) && !b.png) {
            try { b.png = await io.toPng(b.bytes, b.mime); } catch { b.png = null; }
          }
        }
      }
    } catch (e) {
      f.modelError = errMsg(e);
      f.note = 'Text could not be extracted: ' + f.modelError;
    }
    if (f.encrypted) f.note = (f.note ? f.note + ' ' : '') + 'Encrypted PDF: shown as text only; original in the ZIP.';
    if (f.type.kind === 'ole') f.note = 'Legacy .' + f.type.ext + ' file: not converted (original in the ZIP).';
    io.onItem(f.uuid, 'busy', summarizeModel(f));
  }

  // The same file is often attached twice (question bank and Q&A): the ZIP keeps
  // both, everything else includes it once.
  const firstOf = new Map();
  for (const f of files) {
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', f.bytes)), (b) => b.toString(16)).join('.');
    if (firstOf.has(hash)) f.copyOf = firstOf.get(hash);
    else firstOf.set(hash, f);
  }

  // Export model grouped by class (page order kept).
  const groups = [];
  for (const f of files) {
    if (f.copyOf) continue;
    let g = groups.find((x) => x.index === f.classIndex);
    if (!g) groups.push((g = { index: f.classIndex, name: f.className || 'Class ' + (f.classIndex + 1), files: [] }));
    g.files.push(f);
  }
  groups.sort((a, b) => a.index - b.index);
  const base = sanitizeFilename(job.base, 'PESUmate export', 100);
  const exp = {
    title: job.base,
    subtitle: 'Exported with PESUmate+ (adhi.fyi) on ' + today() + ' · ' + files.length + ' file' + (files.length === 1 ? '' : 's') + (job.courseName ? ' · ' + job.courseName : ''),
    groups,
  };
  const saved = [];
  const save = async (bytes, name, mime) => {
    check();
    const r = await io.save(bytes, name, mime);
    saved.push({ name: (r && r.name) || name, size: bytes.byteLength });
  };
  const status = new Map();

  // Dark copies of PDFs. A file that cannot be rewritten (encrypted, damaged) stays as it was.
  const toDark = async (bytes, only) => {
    try {
      return await darkenPdf(bytes, { codec: io.imageCodec, signal, only });
    } catch (e) {
      check();
      return null;
    }
  };
  // Each source PDF is converted once and shared by the merged PDF and the ZIP.
  if (dark && (outputs.has('pdf') || outputs.has('zip'))) {
    const pdfs = files.filter((f) => f.type.kind === 'pdf' && !f.encrypted);
    for (let i = 0; i < pdfs.length; i++) {
      check();
      io.onProgress(80 + (i / pdfs.length) * 8, 'Dark mode ' + (i + 1) + '/' + pdfs.length);
      pdfs[i].darkBytes = await toDark(pdfs[i].bytes);
    }
  }

  // 3. Outputs.
  if (outputs.has('pdf')) {
    io.onProgress(89, 'Building merged PDF…');
    const pdf = await buildMergedPdf(exp, { notes: flags.has('notes'), convert: true, toPng: io.toPng });
    for (const r of pdf.results) status.set(r.file.uuid, r);
    if (pdf.bytes) {
      // Only the pages we drew ourselves (contents, simplified pages) are still light.
      const bytes = (dark && pdf.light.length && (await toDark(pdf.bytes, new Set(pdf.light)))) || pdf.bytes;
      await save(bytes, base + (dark ? ' - Merged (dark).pdf' : ' - Merged.pdf'), 'application/pdf');
    }
  }
  check();
  if (outputs.has('zip')) {
    io.onProgress(91, 'Building ZIP…');
    const index = [exp.title, exp.subtitle, ''];
    for (const f of files) index.push(f.zipPath + '  [' + kindLabel(f.type) + ', ' + formatSize(f.size) + ']' + (f.note ? '  - ' + f.note : ''));
    for (const p of problems) index.push('MISSING: ' + p.item.className + ' / ' + p.item.title + '  - ' + p.reason);
    const entries = files.map((f) => ({ path: f.zipPath, bytes: f.darkBytes || f.bytes }));
    entries.push({ path: 'INDEX.txt', bytes: enc.encode(index.join('\r\n') + '\r\n') });
    await save(buildZip(entries), base + ' - Files.zip', 'application/zip');
  }
  check();
  let folio = null;
  let opened = false;
  let note = '';
  if (outputs.has('folio')) {
    io.onProgress(90, 'Packing for Folio…');
    // Original (light) pages: Folio has its own dark mode, which would flip dark ones back.
    const decks = [];
    for (const g of groups) for (const f of g.files) {
      check();
      const bytes = f.type.kind === 'pdf' ? f.bytes : await buildDeckPdf(f, { notes: flags.has('notes'), toPng: io.toPng });
      if (bytes) decks.push({ name: pad2(g.index + 1) + ' - ' + f.fileName.replace(/\.[^.]+$/, ''), bytes });
      else problems.push({ item: f, reason: 'Folio reads PDF only and this file could not be converted.' });
    }
    folio = await buildFolio(job.base, decks);
    if (job.openFolio && io.handoff) {
      check();
      try {
        await io.handoff(folio.bytes, base + '.folio');
        opened = true;
      } catch (e) {
        note = 'Folio did not pick up the slides, so the .folio file was saved. In Folio, press Import backup.';
        await save(folio.bytes, base + '.folio', 'application/octet-stream');
      }
    } else await save(folio.bytes, base + '.folio', 'application/octet-stream');
  }
  check();
  if (outputs.has('md')) {
    io.onProgress(92, 'Writing Markdown…');
    if (flags.has('mdImages')) {
      const assets = [];
      const md = renderMarkdown(exp, {
        notes: flags.has('notes'), images: 'link',
        imagePath: (f, u, b, n) => {
          const ext = ['png', 'jpg', 'jpeg', 'gif'].includes(b.ext) ? b.ext : b.png ? 'png' : b.ext;
          const p = 'assets/' + sanitizeFilename(f.fileName.replace(/\.[^.]+$/, ''), 'file', 60).replace(/\s+/g, '_') + '-' + (u.kind === 'slide' ? 's' : 'p') + u.n + '-' + n + '.' + ext;
          assets.push({ path: p, bytes: ext === 'png' && b.png ? b.png : b.bytes });
          return p;
        },
      });
      await save(buildZip([{ path: base + '.md', bytes: enc.encode(md) }, ...assets]), base + ' - Markdown.zip', 'application/zip');
    } else {
      await save(enc.encode(renderMarkdown(exp, { notes: flags.has('notes'), images: 'placeholder' })), base + '.md', 'text/markdown');
    }
  }
  if (outputs.has('txt')) {
    io.onProgress(95, 'Writing text…');
    await save(enc.encode(renderText(exp, { notes: flags.has('notes') })), base + '.txt', 'text/plain');
  }
  if (outputs.has('docx')) {
    io.onProgress(97, 'Writing DOCX…');
    await save(buildDocx(exp, { notes: flags.has('notes'), images: true }), base + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  }

  // Final per-file state.
  for (const f of files) {
    if (f.copyOf) {
      io.onItem(f.uuid, 'ok', 'duplicate, included once');
      continue;
    }
    const r = status.get(f.uuid);
    let text = summarizeModel(f);
    let cls = 'ok';
    if (r) {
      if (r.status === 'merged') text = r.pages + ' pg merged';
      else if (r.status === 'converted') text = summarizeModel(f) + ' · simplified';
      else if (r.status === 'image') text = 'image page';
      else { cls = 'warn'; text = outputs.has('zip') ? 'in ZIP only' : 'not merged'; }
    }
    if (f.note && cls === 'ok' && (f.encrypted || f.modelError)) cls = 'warn';
    if (r && r.status === 'placeholder') problems.push({ item: f, reason: r.reason });
    io.onItem(f.uuid, cls, text);
  }
  io.onProgress(100, 'Saved');
  // One entry per file, even if two outputs both had to skip it.
  const unique = new Map();
  for (const p of problems) {
    const seen = unique.get(p.item.uuid);
    unique.set(p.item.uuid, seen ? { item: p.item, reason: seen.reason + ' ' + p.reason } : p);
  }
  return { saved, opened, note, problems: [...unique.values()].map((p) => ({ title: p.item.title, reason: p.reason })) };
}
