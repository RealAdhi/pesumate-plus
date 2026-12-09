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
import { buildMergedPdf, buildDeckPdf, buildSlidesPdf } from './pdfbuild.js';
import { mergePptx } from './pptx-merge.js';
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
  if (f.slideCount) return f.type.ext.toUpperCase() + ' · ' + f.slideCount + ' slide' + (f.slideCount === 1 ? '' : 's');
  if (!f.model || f.model.kind === 'document') return f.type.ext.toUpperCase();
  const n = f.model.units.length;
  const word = f.model.kind === 'slides' ? 'slide' : f.model.kind === 'pages' ? 'page' : 'part';
  return f.type.ext.toUpperCase() + ' · ' + n + ' ' + word + (n === 1 ? '' : 's');
}

// A job exports one set of files, or several (slides and notes, each in its own
// formats): job.sets = [{typeId, label, outputs, zipAs}].
function setsOf(job) {
  const list = job.sets && job.sets.length ? job.sets : [{ outputs: job.outputs, zipAs: job.zipAs }];
  return list.filter((s) => s.outputs && s.outputs.length).map((s) => ({
    typeId: s.typeId || null,
    label: s.label || '',
    outputs: new Set(s.outputs),
    zipAs: s.zipAs === 'pdf' ? 'pdf' : 'pptx',
    has: (f) => !s.typeId || String(f.typeId) === String(s.typeId),
  }));
}

export async function runExport(job, io) {
  const { signal } = io;
  const sets = setsOf(job);
  const flags = new Set(job.flags || []);
  const items = job.items.filter((i) => sets.some((s) => s.has(i)));
  const used = new Map();
  const dark = flags.has('dark');
  const wants = (f, ...ids) => sets.some((s) => s.has(f) && ids.some((id) => s.outputs.has(id)));
  const pdfZip = (f) => sets.some((s) => s.has(f) && s.outputs.has('zip') && s.zipAs === 'pdf');
  let done = 0;
  const check = () => { if (signal && signal.aborted) throw new PmError('cancelled', 'Cancelled'); };

  // 1. Download (bounded pool; the fetcher retries and times out).
  const res = await runPool(items, job.concurrency || 3, async (item) => {
    io.onItem(item.uuid, 'busy', 'downloading…');
    try {
      const r = await io.fetch(item, { signal, onProgress: (got) => io.onItem(item.uuid, 'busy', formatSize(got)) });
      const f = describeFile(item, r, used);
      if (f.type.kind === 'html') throw new PmError('login', 'got a web page instead of the file (logged out?)');
      f.typeId = item.typeId;
      io.onItem(item.uuid, 'busy', f.type.ext.toUpperCase() + ' · ' + formatSize(f.size));
      return f;
    } catch (e) {
      io.onItem(item.uuid, 'bad', errMsg(e));
      throw e;
    } finally {
      done++;
      io.onProgress(2 + (done / items.length) * 48, 'Downloaded ' + done + '/' + items.length);
    }
  }, signal);
  check();
  const files = res.filter((r) => r.value).map((r) => r.value);
  const problems = res.flatMap((r, i) => (r.error ? [{ item: items[i], reason: errMsg(r.error) }] : []));
  if (!files.length) {
    const first = res.find((r) => r.error);
    throw new PmError(first && first.error.code === 'login' ? 'login' : 'download', 'No file could be downloaded' + (first ? ': ' + errMsg(first.error) : ''));
  }

  // The same file is often attached twice: ZIPs keep both, everything else
  // includes it once.
  for (const f of files) {
    f.hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', f.bytes)), (b) => b.toString(16)).join('.');
  }

  // 2. PowerPoint slides as pictures, where an output is made of PDF pages.
  const decks = io.renderDeck ? files.filter((f) => f.type.kind === 'pptx' && (wants(f, 'pdf', 'folio') || pdfZip(f))) : [];
  const rendered = new Map(); // hash -> pages
  for (let i = 0; i < decks.length; i++) {
    check();
    const f = decks[i];
    const pdfWanted = wants(f, 'pdf') || pdfZip(f);
    const light = wants(f, 'folio') || (pdfWanted && !dark);
    const share = (n, of) => 50 + ((i + n / of) / decks.length) * 36;
    try {
      let pages = rendered.get(f.hash);
      if (!pages) {
        pages = await io.renderDeck(f.bytes, {
          light, dark: dark && pdfWanted, signal,
          onSlide: (n, of) => {
            io.onItem(f.uuid, 'busy', 'slide ' + (n + 1) + '/' + of);
            io.onProgress(share(n, of), 'Converting ' + f.fileName + ' · slide ' + (n + 1) + '/' + of);
          },
        });
        rendered.set(f.hash, pages);
      }
      if (!pages.length) throw new Error('no slides found');
      f.slideCount = pages.length;
      f.view = {};
      for (const k of ['light', 'dark']) {
        if (pages[0][k]) f.view[k] = await buildSlidesPdf(f.title, pages.map((p) => ({ width: p.width, height: p.height, jpeg: p[k] })));
      }
      io.onItem(f.uuid, 'busy', summarizeModel(f));
    } catch (e) {
      check();
      f.modelError = errMsg(e);
      f.note = 'Slides could not be converted: ' + f.modelError;
      problems.push({ item: f, reason: f.note });
    }
  }

  // 3. Text structure (only what the chosen outputs need).
  let pdfjs = null;
  for (let i = 0; i < files.length; i++) {
    check();
    const f = files[i];
    const needText = wants(f, 'md', 'txt', 'docx');
    const needPages = wants(f, 'pdf', 'folio');
    io.onProgress(86 + (i / files.length) * 3, 'Reading ' + f.fileName);
    try {
      if (f.type.kind === 'pptx' && (needText || (needPages && !io.renderDeck))) f.model = parsePptx(f.bytes);
      else if (f.type.kind === 'docx' && (needText || needPages)) f.model = parseDocx(f.bytes);
      else if (f.type.kind === 'pdf' && (needText || (f.encrypted && wants(f, 'pdf')))) {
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
    if (!f.view) io.onItem(f.uuid, 'busy', summarizeModel(f));
  }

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
  if (dark) {
    const pdfs = files.filter((f) => f.type.kind === 'pdf' && !f.encrypted && wants(f, 'pdf', 'zip'));
    for (let i = 0; i < pdfs.length; i++) {
      check();
      io.onProgress(89 + (i / pdfs.length) * 4, 'Dark mode ' + (i + 1) + '/' + pdfs.length);
      pdfs[i].darkBytes = await toDark(pdfs[i].bytes);
    }
  }

  // A converted deck seen as a PDF file.
  const asPdf = (f) => {
    if (!f.view) return f;
    const name = (s) => s.replace(/\.[^./]+$/, '') + '.pdf';
    return {
      ...f, type: { ...f.type, kind: 'pdf', ext: 'pdf', mime: 'application/pdf' },
      bytes: f.view.light || f.view.dark, darkBytes: f.view.dark, model: null, note: '',
      fileName: name(f.fileName), zipPath: name(f.zipPath), size: (f.view.light || f.view.dark).byteLength,
    };
  };
  const base = sanitizeFilename(job.base, 'PESUmate export', 100);
  let opened = false;
  let note = '';

  // 4. Outputs, one round per set.
  for (const set of sets) {
    check();
    const mine = files.filter(set.has);
    if (!mine.length) continue;
    const outputs = set.outputs;
    const tag = sets.length > 1 && set.label ? ' - ' + set.label : '';
    // Export model grouped by class (page order kept), duplicates once.
    const seen = new Set();
    const groups = [];
    for (const f of mine) {
      if (seen.has(f.hash)) { f.duplicate = true; continue; }
      seen.add(f.hash);
      let g = groups.find((x) => x.index === f.classIndex);
      if (!g) groups.push((g = { index: f.classIndex, name: f.className || 'Class ' + (f.classIndex + 1), files: [] }));
      g.files.push(f);
    }
    groups.sort((a, b) => a.index - b.index);
    const ordered = groups.flatMap((g) => g.files);
    const exp = {
      title: job.base + tag,
      subtitle: 'Exported with PESUmate+ (adhi.fyi) on ' + today() + ' · ' + mine.length + ' file' + (mine.length === 1 ? '' : 's') + (job.courseName ? ' · ' + job.courseName : ''),
      groups,
    };
    const pdfExp = { ...exp, groups: groups.map((g) => ({ ...g, files: g.files.map(asPdf) })) };

    if (outputs.has('pdf')) {
      io.onProgress(93, 'Building merged PDF…');
      const pdf = await buildMergedPdf(pdfExp, { notes: flags.has('notes'), convert: true, toPng: io.toPng });
      for (const r of pdf.results) status.set(r.file.uuid, r);
      if (pdf.bytes) {
        // Only the pages we drew ourselves (contents, simplified pages) are still light.
        const bytes = (dark && pdf.light.length && (await toDark(pdf.bytes, new Set(pdf.light)))) || pdf.bytes;
        await save(bytes, base + tag + (dark ? ' - Merged (dark).pdf' : ' - Merged.pdf'), 'application/pdf');
      }
    }
    check();
    if (outputs.has('pptx')) {
      io.onProgress(94, 'Merging PowerPoint…');
      const pptx = ordered.filter((f) => f.type.kind === 'pptx');
      for (const f of ordered) {
        if (f.type.kind !== 'pptx') problems.push({ item: f, reason: 'Not a .pptx file, so it is not in the merged PowerPoint.' });
      }
      if (pptx.length) {
        try {
          await save(mergePptx(pptx.map((f) => f.bytes)), base + tag + ' - Merged.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
        } catch (e) {
          check();
          problems.push({ item: pptx[0], reason: 'The PowerPoint files could not be merged: ' + errMsg(e) });
        }
      }
    }
    check();
    if (outputs.has('zip')) {
      io.onProgress(95, 'Building ZIP…');
      const list = set.zipAs === 'pdf' ? mine.map(asPdf) : mine;
      const index = [exp.title, exp.subtitle, ''];
      for (const f of list) index.push(f.zipPath + '  [' + kindLabel(f.type) + ', ' + formatSize(f.size) + ']' + (f.note ? '  - ' + f.note : ''));
      for (const p of problems) if (p.item.url && set.has(p.item)) index.push('MISSING: ' + p.item.className + ' / ' + p.item.title + '  - ' + p.reason);
      const entries = list.map((f) => ({ path: f.zipPath, bytes: f.darkBytes || f.bytes }));
      entries.push({ path: 'INDEX.txt', bytes: enc.encode(index.join('\r\n') + '\r\n') });
      await save(buildZip(entries), base + tag + ' - Files.zip', 'application/zip');
    }
    check();
    if (outputs.has('folio')) {
      io.onProgress(96, 'Packing for Folio…');
      // Plain light pages: Folio has its own dark mode, which would flip dark ones back.
      const books = [];
      for (const g of groups) for (const f of g.files) {
        check();
        const bytes = f.view ? f.view.light
          : f.type.kind === 'pdf' ? f.bytes
            : f.modelError && f.type.kind === 'pptx' ? null
              : await buildDeckPdf(f, { notes: flags.has('notes'), toPng: io.toPng });
        if (bytes) books.push({ name: pad2(g.index + 1) + ' - ' + f.fileName.replace(/\.[^.]+$/, ''), bytes });
        else problems.push({ item: f, reason: 'Folio reads PDF only and this file could not be converted.' });
      }
      const folio = await buildFolio(job.base, books);
      if (job.openFolio && io.handoff) {
        check();
        try {
          await io.handoff(folio.bytes, base + '.folio');
          opened = true;
        } catch (e) {
          note = 'Folio did not pick up the slides, so the .folio file was saved. In Folio, press Import backup.';
          await save(folio.bytes, base + '.folio', 'application/octet-stream');
        }
      } else await save(folio.bytes, base + tag + '.folio', 'application/octet-stream');
    }
    check();
    const textOptions = { notes: flags.has('notes') };
    if (outputs.has('md')) {
      io.onProgress(97, 'Writing Markdown…');
      if (flags.has('mdImages')) {
        const assets = [];
        const md = renderMarkdown(exp, {
          ...textOptions, images: 'link',
          imagePath: (f, u, b, n) => {
            const ext = ['png', 'jpg', 'jpeg', 'gif'].includes(b.ext) ? b.ext : b.png ? 'png' : b.ext;
            const p = 'assets/' + sanitizeFilename(f.fileName.replace(/\.[^.]+$/, ''), 'file', 60).replace(/\s+/g, '_') + '-' + (u.kind === 'slide' ? 's' : 'p') + u.n + '-' + n + '.' + ext;
            assets.push({ path: p, bytes: ext === 'png' && b.png ? b.png : b.bytes });
            return p;
          },
        });
        await save(buildZip([{ path: base + tag + '.md', bytes: enc.encode(md) }, ...assets]), base + tag + ' - Markdown.zip', 'application/zip');
      } else {
        await save(enc.encode(renderMarkdown(exp, { ...textOptions, images: 'placeholder' })), base + tag + '.md', 'text/markdown');
      }
    }
    if (outputs.has('txt')) {
      io.onProgress(98, 'Writing text…');
      await save(enc.encode(renderText(exp, textOptions)), base + tag + '.txt', 'text/plain');
    }
    if (outputs.has('docx')) {
      io.onProgress(99, 'Writing DOCX…');
      await save(buildDocx(exp, { ...textOptions, images: true }), base + tag + '.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    }
  }

  // Final per-file state.
  const inZip = sets.some((s) => s.outputs.has('zip'));
  for (const f of files) {
    if (f.duplicate) {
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
      else { cls = 'warn'; text = inZip ? 'in ZIP only' : 'not merged'; }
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
    unique.set(p.item.uuid, seen ? { item: p.item, reason: seen.reason.includes(p.reason) ? seen.reason : seen.reason + ' ' + p.reason } : p);
  }
  return { saved, opened, note, problems: [...unique.values()].map((p) => ({ title: p.item.title, reason: p.reason })) };
}
