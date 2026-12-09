// Merged PDF: contents page(s) with links, bookmarks (Class > File > Slide),
// original PDF pages, and simplified pages for PPTX/DOCX/encrypted PDFs that
// keep the structure (title, bullet levels, tables, images, speaker notes).
import { PDFDocument, StandardFonts, rgb, PDFName, PDFHexString, PDFNull, PDFNumber } from 'pdf-lib';
import { pad2 } from '../core/names.js';
import { kindLabel } from './render-text.js';

const A4 = [595.28, 841.89];
const NAVY = rgb(0.114, 0.216, 0.337);
const BLUE = rgb(0, 0.569, 0.804);
const GREY = rgb(0.36, 0.42, 0.48);
const LIGHT = rgb(0.85, 0.88, 0.9);

// Characters Helvetica (WinAnsi) cannot draw are transliterated or replaced.
const TRANSLIT = {
  '→': '->', '←': '<-', '↔': '<->', '⇒': '=>', '⇐': '<=', '⇔': '<=>', '↑': '^', '↓': 'v',
  '≤': '<=', '≥': '>=', '≠': '!=', '≈': '~', '≡': '==', '∞': 'inf', '∑': 'Sum', '∏': 'Prod',
  '√': 'sqrt', '∈': ' in ', '∉': ' not in ', '∀': 'for all ', '∃': 'exists ', '∅': '{}', '∩': ' n ', '∪': ' u ',
  '∧': ' AND ', '∨': ' OR ', '¬': 'NOT ', '−': '-', '′': "'", '″': '"', '…': '...',
  '▪': '•', '●': '•', '○': 'o', '◦': 'o', '■': '•', '□': '-', '➢': '>', '►': '>', '‣': '>', '✓': 'v', '✔': 'v', '✗': 'x', '✘': 'x',
  '': '•', '': '•', '': '•', '': '>', '': 'v', ' ': ' ', '\t': '    ',
  '\u200b': '', '\u200c': '', '\u200d': '', '\u2060': '', '\ufeff': '', '\u27f9': '=>', '\u27f8': '<=', '\u27fa': '<=>', '\u27f6': '->', '\u27f5': '<-',
  '∂': 'd', '∇': 'grad ', '∝': ' ~ ', '∼': '~', '≪': '<<', '≫': '>>', '‖': '||', '∥': '||', '⟨': '<', '⟩': '>',
  '∗': '*', '⋅': '·', '∙': '·', '∘': 'o', '⊤': 'T', 'η': 'eta', 'ξ': 'xi', 'ρ': 'rho', 'κ': 'kappa', 'ν': 'nu', 'ζ': 'zeta', 'χ': 'chi', 'ψ': 'psi',
  'ϵ': 'epsilon', 'ϕ': 'phi', 'Φ': 'Phi', 'Γ': 'Gamma', 'Λ': 'Lambda', 'Θ': 'Theta',
  'α': 'alpha', 'β': 'beta', 'γ': 'gamma', 'δ': 'delta', 'ε': 'epsilon', 'θ': 'theta', 'λ': 'lambda', 'μ': 'mu',
  'π': 'pi', 'σ': 'sigma', 'τ': 'tau', 'φ': 'phi', 'ω': 'omega', 'Δ': 'Delta', 'Σ': 'Sigma', 'Ω': 'Omega', 'Π': 'Pi',
};

export function makeSanitizer(font) {
  const ok = new Set(font.getCharacterSet());
  return (s) => {
    let out = '';
    for (const ch of String(s)) {
      const cp = ch.codePointAt(0);
      if (ok.has(cp)) { out += ch; continue; }
      if (TRANSLIT[ch] !== undefined) { out += TRANSLIT[ch]; continue; }
      const base = ch.normalize('NFKD').replace(/[̀-ͯ]/g, '');
      // Maths letters (italic theta and friends) normalise to ones we can spell out.
      const parts = [...base].map((c) => (ok.has(c.codePointAt(0)) ? c : TRANSLIT[c]));
      if (base && parts.every((c) => c !== undefined)) { out += parts.join(''); continue; }
      if (cp === 10) { out += '\n'; continue; }
      if (cp < 32) continue;
      out += '?';
    }
    return out;
  };
}

function wrap(text, font, size, width) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    const words = para.split(/ +/);
    let line = '';
    for (let w of words) {
      const cand = line ? line + ' ' + w : w;
      if (font.widthOfTextAtSize(cand, size) <= width) { line = cand; continue; }
      if (line) lines.push(line);
      // Break words longer than a line.
      while (font.widthOfTextAtSize(w, size) > width && w.length > 1) {
        let k = w.length - 1;
        while (k > 1 && font.widthOfTextAtSize(w.slice(0, k), size) > width) k--;
        lines.push(w.slice(0, k));
        w = w.slice(k);
      }
      line = w;
    }
    lines.push(line);
  }
  return lines;
}

class Writer {
  constructor(doc, fonts, clean, pageSize, footer) {
    Object.assign(this, { doc, fonts, clean, pageSize, footer });
    this.m = Math.max(28, Math.round(pageSize[0] * 0.05));
    this.page = null;
    this.pages = [];
  }
  get width() { return this.pageSize[0] - 2 * this.m; }
  newPage(title, cont) {
    this.page = this.doc.addPage(this.pageSize);
    this.pages.push(this.page);
    this.y = this.pageSize[1] - this.m;
    const f = this.fonts;
    this.page.drawRectangle({ x: 0, y: this.pageSize[1] - 4, width: this.pageSize[0], height: 4, color: BLUE });
    if (this.footer) this.page.drawText(this.clean(this.footer), { x: this.m, y: this.m * 0.45, size: 7.5, font: f.reg, color: GREY });
    if (title) {
      const size = Math.min(22, this.pageSize[1] * 0.045);
      for (const ln of wrap(this.clean(title + (cont ? ' (cont.)' : '')), f.bold, size, this.width).slice(0, 3)) {
        this.y -= size;
        this.page.drawText(ln, { x: this.m, y: this.y, size, font: f.bold, color: NAVY });
        this.y -= size * 0.25;
      }
      this.y -= 6;
      this.page.drawLine({ start: { x: this.m, y: this.y }, end: { x: this.m + this.width, y: this.y }, thickness: 0.6, color: LIGHT });
      this.y -= 10;
    }
    this.title = title;
  }
  space(h) {
    if (this.y - h < this.m * 0.9) { this.newPage(this.title, true); return false; }
    return true;
  }
  text(str, { size = 12, bold = false, indent = 0, color = NAVY, bullet = null, gap = 0.35 } = {}) {
    const font = bold ? this.fonts.bold : this.fonts.reg;
    const lines = wrap(this.clean(str), font, size, this.width - indent);
    lines.forEach((ln, i) => {
      this.space(size * 1.25);
      this.y -= size;
      if (bullet && i === 0) this.page.drawText(bullet, { x: this.m + indent - size * 0.9, y: this.y, size, font: this.fonts.reg, color: BLUE });
      this.page.drawText(ln, { x: this.m + indent, y: this.y, size, font, color });
      this.y -= size * 0.25;
    });
    this.y -= size * gap;
  }
  rule() {
    this.page.drawLine({ start: { x: this.m, y: this.y }, end: { x: this.m + this.width, y: this.y }, thickness: 0.5, color: LIGHT });
    this.y -= 6;
  }
  image(img) {
    const maxW = this.width;
    const maxH = (this.pageSize[1] - 2 * this.m) * 0.6;
    let s = Math.min(1, maxW / img.width, maxH / img.height);
    if (this.y - img.height * s < this.m) {
      if (this.y - this.m > 120) s = Math.min(s, (this.y - this.m) / img.height);
      else { this.newPage(this.title, true); s = Math.min(1, maxW / img.width, maxH / img.height); }
    }
    const w = img.width * s;
    const h = img.height * s;
    this.y -= h;
    this.page.drawImage(img, { x: this.m, y: this.y, width: w, height: h });
    this.y -= 8;
  }
}

async function embedImage(doc, b, cache, toPng) {
  if (cache.has(b.bytes)) return cache.get(b.bytes);
  let img = null;
  try {
    if (b.ext === 'png') img = await doc.embedPng(b.bytes);
    else if (b.ext === 'jpg' || b.ext === 'jpeg') img = await doc.embedJpg(b.bytes);
  } catch { img = null; }
  if (!img && toPng) {
    try {
      const png = b.png || (await toPng(b.bytes, b.mime));
      if (png) { b.png = png; img = await doc.embedPng(png); }
    } catch { img = null; }
  }
  cache.set(b.bytes, img);
  return img;
}

const SLIDE_W = 792; // 11 in landscape

// Render a model (slides/pages/sections) as simplified pages. Returns [{title, page}] per unit.
async function renderModel(doc, fonts, clean, f, opts, imgCache) {
  const isSlides = f.model.kind === 'slides';
  const size = isSlides && f.model.size && f.model.size.cx
    ? [SLIDE_W, Math.round((SLIDE_W * f.model.size.cy) / f.model.size.cx)]
    : A4;
  const total = f.model.units.length;
  const what = f.model.kind === 'slides' ? 'PowerPoint' : f.encrypted ? 'encrypted PDF' : kindLabel(f.type);
  const marks = [];
  for (const u of f.model.units) {
    const word = u.kind === 'slide' ? 'Slide' : u.kind === 'page' ? 'Page' : 'Part';
    const footer = f.fileName + '  ·  ' + word + ' ' + u.n + '/' + total + '  ·  simplified from ' + what + ' by PESUmate+ (original in ZIP)';
    const w = new Writer(doc, fonts, clean, size, footer);
    const title = u.title || (f.model.kind === 'document' ? f.title : word + ' ' + u.n);
    w.newPage(title);
    marks.push({ title: u.title || word + ' ' + u.n, page: w.page });
    const base = isSlides ? 15 : 11;
    for (const b of u.blocks) {
      if (b.t === 'p') {
        const ind = (b.bullet ? 16 : 0) + b.level * 18;
        const sz = Math.max(base - 2, base - b.level * 1.5);
        w.text(b.text, { size: sz, indent: ind, bullet: b.bullet ? (b.level % 2 ? '–' : '•') : null });
      } else if (b.t === 'h') {
        w.text(b.text, { size: base + 2, bold: true, gap: 0.2 });
      } else if (b.t === 'table') {
        b.rows.forEach((r, i) => {
          w.text(r.join('   |   '), { size: base - 2, bold: i === 0, gap: 0.1 });
          if (i === 0) w.rule();
        });
        w.y -= 6;
      } else if (b.t === 'img') {
        const img = opts.images === false ? null : await embedImage(doc, b, imgCache, opts.toPng);
        if (img) w.image(img);
        else w.text('[Image not shown: ' + (b.name || 'image') + ' (' + (b.ext || '?').toUpperCase() + ')]', { size: 9, color: GREY });
      }
    }
    if (opts.notes !== false && u.notes) {
      w.space(30);
      w.y -= 4;
      w.rule();
      w.text('Speaker notes', { size: 9, bold: true, color: BLUE, gap: 0.1 });
      w.text(u.notes, { size: 9.5, color: GREY });
    }
  }
  return marks;
}

function placeholderPage(doc, fonts, clean, f, reason) {
  const w = new Writer(doc, fonts, clean, A4, f.fileName + '  ·  not converted');
  w.newPage(f.title);
  w.text(f.fileName + '  (' + kindLabel(f.type) + ')', { size: 11, color: GREY });
  w.text(reason, { size: 12 });
  return w.page;
}

async function imagePage(doc, fonts, clean, f, imgCache, toPng) {
  const img = await embedImage(doc, { bytes: f.bytes, ext: f.type.ext, mime: f.type.mime }, imgCache, toPng);
  if (!img) return null;
  const w = new Writer(doc, fonts, clean, A4, f.fileName);
  w.newPage(f.title);
  w.image(img);
  return w.page;
}

function buildOutline(doc, items) {
  const ctx = doc.context;
  const rootRef = ctx.nextRef();
  const build = (list, parentRef) => {
    const refs = list.map(() => ctx.nextRef());
    let count = 0;
    list.forEach((it, i) => {
      const d = ctx.obj({});
      d.set(PDFName.of('Title'), PDFHexString.fromText(it.title));
      d.set(PDFName.of('Parent'), parentRef);
      if (i > 0) d.set(PDFName.of('Prev'), refs[i - 1]);
      if (i < list.length - 1) d.set(PDFName.of('Next'), refs[i + 1]);
      d.set(PDFName.of('Dest'), ctx.obj([it.page.ref, PDFName.of('XYZ'), PDFNull, PDFNull, PDFNull]));
      if (it.children && it.children.length) {
        const sub = build(it.children, refs[i]);
        d.set(PDFName.of('First'), sub.first);
        d.set(PDFName.of('Last'), sub.last);
        d.set(PDFName.of('Count'), PDFNumber.of(it.open ? sub.count : -sub.count));
        if (it.open) count += sub.count;
      }
      ctx.assign(refs[i], d);
      count++;
    });
    return { first: refs[0], last: refs[refs.length - 1], count };
  };
  const top = build(items, rootRef);
  ctx.assign(rootRef, ctx.obj({ Type: 'Outlines', First: top.first, Last: top.last, Count: top.count }));
  doc.catalog.set(PDFName.of('Outlines'), rootRef);
  doc.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}

// Contents pages: measure first (to know how many pages they take), then draw.
function tocLayout(entries, fonts, clean) {
  const m = 50;
  const width = A4[0] - 2 * m;
  const pages = [[]];
  let y = A4[1] - m - 70; // title area on first page
  for (const e of entries) {
    const size = e.level === 0 ? 11.5 : 10;
    const font = e.level === 0 ? fonts.bold : fonts.reg;
    const indent = e.level === 0 ? 0 : 16;
    const lines = wrap(clean(e.text), font, size, width - indent - 40);
    const h = lines.length * size * 1.3 + (e.level === 0 ? 8 : 2);
    if (y - h < m + 20) { pages.push([]); y = A4[1] - m; }
    pages[pages.length - 1].push({ e, lines, size, font, indent, y });
    y -= h;
  }
  return { pages, m, width };
}

function drawToc(doc, layout, title, subtitle, fonts, clean, offset) {
  const out = [];
  layout.pages.forEach((items, pi) => {
    const page = doc.insertPage(pi, A4);
    out.push(page);
    page.drawRectangle({ x: 0, y: A4[1] - 4, width: A4[0], height: 4, color: BLUE });
    if (pi === 0) {
      let ty = A4[1] - layout.m - 18;
      for (const ln of wrap(clean(title), fonts.bold, 18, layout.width).slice(0, 2)) {
        page.drawText(ln, { x: layout.m, y: ty, size: 18, font: fonts.bold, color: NAVY });
        ty -= 22;
      }
      page.drawText(clean(subtitle), { x: layout.m, y: ty + 4, size: 9, font: fonts.reg, color: GREY });
      page.drawText('Contents', { x: layout.m, y: ty - 22, size: 12, font: fonts.bold, color: BLUE });
    }
    for (const it of items) {
      let y = it.y - (pi === 0 ? 30 : 0);
      const target = it.e.page;
      const num = String(doc.getPages().indexOf(target) + 1 + offset(pi));
      it.lines.forEach((ln, li) => {
        y -= it.size;
        page.drawText(ln, { x: layout.m + it.indent, y, size: it.size, font: it.font, color: it.e.level === 0 ? NAVY : rgb(0.2, 0.25, 0.3) });
        if (li === it.lines.length - 1) {
          const nw = fonts.reg.widthOfTextAtSize(num, it.size);
          page.drawText(num, { x: layout.m + layout.width - nw, y, size: it.size, font: fonts.reg, color: GREY });
        }
        y -= it.size * 0.3;
      });
      // Clickable entry
      const top = it.y - (pi === 0 ? 30 : 0);
      const annot = doc.context.obj({
        Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0],
        Rect: [layout.m, y, layout.m + layout.width, top],
        Dest: [target.ref, 'XYZ', null, null, null],
      });
      page.node.addAnnot(doc.context.register(annot));
    }
  });
  return out;
}

async function newDocument(title) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('PESUmate+');
  doc.setProducer('PESUmate+ (pdf-lib)');
  const fonts = { reg: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) };
  return { doc, fonts, clean: makeSanitizer(fonts.reg) };
}

/** A deck as PDF: one page per slide picture. pages: [{width, height, jpeg}] (points). */
export async function buildSlidesPdf(title, pages) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setCreator('PESUmate+');
  doc.setProducer('PESUmate+ (pdf-lib)');
  // Same input, same bytes: Folio files notes under the PDF's hash.
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));
  for (const p of pages) {
    const image = await doc.embedJpg(p.jpeg);
    doc.addPage([p.width, p.height]).drawImage(image, { x: 0, y: 0, width: p.width, height: p.height });
  }
  return doc.save();
}

/** One non-PDF file as its own PDF (for readers that only take PDF). Null if it cannot be drawn. */
export async function buildDeckPdf(f, opts = {}) {
  const { doc, fonts, clean } = await newDocument(f.title);
  // Same input, same bytes: Folio files notes under the PDF's hash.
  doc.setCreationDate(new Date(0));
  doc.setModificationDate(new Date(0));
  const imgCache = new Map();
  if (f.model && f.model.units.length) await renderModel(doc, fonts, clean, f, opts, imgCache);
  else if (f.type.kind === 'image') await imagePage(doc, fonts, clean, f, imgCache, opts.toPng);
  return doc.getPageCount() ? doc.save() : null;
}

/**
 * exp: {title, subtitle, groups:[{index,name,files:[f]}]}; f: {title,fileName,type,bytes,encrypted,model,note}
 * opts: {notes, images, convert, toPng}
 * Returns {bytes, pages, results:[{file, status, reason, pages}]}
 */
export async function buildMergedPdf(exp, opts = {}) {
  const { doc, fonts, clean } = await newDocument(exp.title);
  const imgCache = new Map();
  const outline = [];
  const toc = [];
  const results = [];
  const dark = new Set(); // pages that arrived already in dark mode
  for (const g of exp.groups) {
    const gNode = { title: pad2(g.index + 1) + ' · ' + g.name, children: [], open: true };
    const gTocIdx = toc.length;
    toc.push({ level: 0, text: gNode.title, page: null });
    for (const f of g.files) {
      if (opts.onFile) opts.onFile(f);
      const before = doc.getPageCount();
      let first = null;
      let kids = [];
      let status = 'merged';
      let reason = '';
      if (f.type.kind === 'pdf' && !f.encrypted) {
        try {
          const src = await PDFDocument.load(f.darkBytes || f.bytes, { updateMetadata: false });
          const pages = await doc.copyPages(src, src.getPageIndices());
          pages.forEach((p) => doc.addPage(p));
          if (f.darkBytes) pages.forEach((p) => dark.add(p));
          first = pages[0] || null;
        } catch (e) {
          reason = 'PDF could not be read (' + (e && e.message ? e.message : e) + ')';
        }
      }
      if (!first && f.model && f.model.units.length && opts.convert !== false && (f.type.kind !== 'pdf' || f.encrypted || reason)) {
        kids = await renderModel(doc, fonts, clean, f, opts, imgCache);
        first = kids.length ? kids[0].page : null;
        status = 'converted';
        if (f.model.kind !== 'slides') kids = [];
      }
      if (!first && f.type.kind === 'image') {
        first = await imagePage(doc, fonts, clean, f, imgCache, opts.toPng);
        if (first) status = 'image';
      }
      if (!first) {
        status = 'placeholder';
        reason = reason || (f.type.kind === 'ole'
          ? 'Legacy Office file (.' + f.type.ext + ') - cannot be converted in the browser. The original is in the ZIP.'
          : f.encrypted ? 'Encrypted PDF - its text could not be extracted. The original is in the ZIP.'
            : f.type.kind === 'pptx' || f.type.kind === 'docx' ? 'Could not convert this file' + (f.modelError ? ' (' + f.modelError + ')' : '') + '. The original is in the ZIP.'
              : 'This file type is not merged into the PDF. The original is in the ZIP.');
        first = placeholderPage(doc, fonts, clean, f, reason);
      }
      const label = f.title + '  (' + kindLabel(f.type) + (status === 'converted' ? ', simplified' : '') + ')';
      toc.push({ level: 1, text: label, page: first });
      gNode.children.push({ title: f.title, page: first, children: kids.map((k) => ({ title: k.title, page: k.page })), open: false });
      results.push({ file: f, status, reason, pages: doc.getPageCount() - before });
    }
    if (gNode.children.length) {
      gNode.page = gNode.children[0].page;
      toc[gTocIdx].page = gNode.page;
      outline.push(gNode);
    } else toc.splice(gTocIdx, 1);
  }
  if (!doc.getPageCount()) return { bytes: null, pages: 0, results };
  const layout = tocLayout(toc, fonts, clean);
  const nToc = layout.pages.length;
  // Page numbers shown in the contents are physical numbers after inserting the contents pages.
  const tocPages = drawToc(doc, layout, exp.title, exp.subtitle || '', fonts, clean, (pi) => (nToc - pi - 1) - 0);
  const contentsNode = { title: 'Contents', page: tocPages[0], children: [], open: false };
  buildOutline(doc, [contentsNode, ...outline]);
  const light = doc.getPages().flatMap((p, i) => (dark.has(p) ? [] : [i]));
  const bytes = await doc.save();
  return { bytes, pages: doc.getPageCount(), results, light };
}
