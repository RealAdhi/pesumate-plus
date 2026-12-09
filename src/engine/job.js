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
import { buildMergedPdf } from './pdfbuild.js';
import { buildZip } from './zip.js';
import { buildFolio } from './folio.js';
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
  const needFolio = outputs.has('folio') || outputs.has('folio-web');
  const needText = outputs.has('md') || outputs.has('txt') || outputs.has('docx');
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
      if (f.type.kind === 'pptx' && (needText || needFolio || outputs.has('pdf'))) f.model = parsePptx(f.bytes);
      else if (f.type.kind === 'docx' && (needText || needFolio || outputs.has('pdf'))) f.model = parseDocx(f.bytes);
      else if (f.type.kind === 'pdf' && (needText || (f.encrypted && (needFolio || outputs.has('pdf'))))) {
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

  // Export model grouped by class (page order kept).
  const groups = [];
  for (const f of files) {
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
    saved.push({ name: (r && r.name) || name, size: bytes.byteLength ?? bytes.size });
  };
  const status = new Map();

  // 3. Outputs.
  if (outputs.has('pdf')) {
    io.onProgress(82, 'Building merged PDF…');
    const pdf = await buildMergedPdf(exp, { notes: flags.has('notes'), convert: true, toPng: io.toPng });
    for (const r of pdf.results) status.set(r.file.uuid, r);
    if (pdf.bytes) await save(pdf.bytes, base + ' - Merged.pdf', 'application/pdf');
  }
  check();
  if (outputs.has('zip')) {
    io.onProgress(88, 'Building ZIP…');
    const index = [exp.title, exp.subtitle, ''];
    for (const g of groups) for (const f of g.files) index.push(f.zipPath + '  [' + kindLabel(f.type) + ', ' + formatSize(f.size) + ']' + (f.note ? '  - ' + f.note : ''));
    for (const p of problems) index.push('MISSING: ' + p.item.className + ' / ' + p.item.title + '  - ' + p.reason);
    const entries = files.map((f) => ({ path: f.zipPath, bytes: f.bytes }));
    entries.push({ path: 'INDEX.txt', bytes: enc.encode(index.join('\r\n') + '\r\n') });
    await save(buildZip(entries), base + ' - Files.zip', 'application/zip');
  }
  check();
  let folioOpened = false;
  if (needFolio) {
    io.onProgress(90, 'Preparing Folio decks…');
    const { blob, skipped } = await buildFolio(exp, { notes: flags.has('notes'), toPng: io.toPng }, check);
    for (const problem of skipped) problems.push({ item: problem, reason: problem.reason });
    if (blob) {
      if (outputs.has('folio')) await save(blob, base + '.folio', 'application/octet-stream');
      if (outputs.has('folio-web')) {
        check();
        try {
          await io.openFolio(blob);
          folioOpened = true;
        } catch (error) {
          problems.push({ item: { title: 'Folio Web' }, reason: errMsg(error) });
          if (!outputs.has('folio')) await save(blob, base + '.folio', 'application/octet-stream');
        }
      }
    }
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
  return { saved, folioOpened, problems: problems.map((p) => ({ title: p.item.title, reason: p.reason })) };
}
