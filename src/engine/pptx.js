// PPTX -> structured model: slide titles, bullet hierarchy, tables, images,
// speaker notes. Keeps reading order (title first, then shapes top-to-bottom,
// left-to-right) so the result reads well for people and LLMs.
import { unzipSync } from 'fflate';
import { parseXml, kid, kids, find, first, textOf, readRels } from './xml.js';
import { mathText } from './omml.js';

const dec = new TextDecoder();
const decode = (u8) => dec.decode(u8);

export const IMAGE_MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml', tif: 'image/tiff', tiff: 'image/tiff', emf: 'image/emf', wmf: 'image/wmf' };

export function unzipOffice(bytes) {
  // Only XML/rels parts and media are needed.
  return unzipSync(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), {
    filter: (f) => /\.(xml|rels)$/i.test(f.name) || /\/media\//i.test(f.name),
  });
}

function paraText(p) {
  let s = '';
  const walk = (el) => {
    for (const c of el.children) {
      if (c.name === 'a:r' || c.name === 'a:fld') s += textOf(kid(c, 'a:t'));
      else if (c.name === 'a:br') s += '\n';
      else if (c.name === 'm:oMath') s += ' ' + mathText(c).trim() + ' ';
      else if (['mc:AlternateContent', 'mc:Choice', 'a14:m', 'm:oMathPara'].includes(c.name)) walk(c);
    }
  };
  walk(p);
  return s.replace(/[ \t ]+/g, ' ').trim();
}

// Paragraphs of a txBody. `bulletDefault`: body placeholders bullet by default.
export function txBodyBlocks(txBody, bulletDefault) {
  const out = [];
  for (const p of kids(txBody, 'a:p')) {
    const text = paraText(p);
    if (!text) continue;
    const pPr = kid(p, 'a:pPr');
    const level = pPr && pPr.attrs.lvl ? Math.min(8, parseInt(pPr.attrs.lvl, 10) || 0) : 0;
    let bullet = bulletDefault;
    if (pPr) {
      if (kid(pPr, 'a:buNone')) bullet = false;
      else if (kid(pPr, 'a:buChar') || kid(pPr, 'a:buAutoNum')) bullet = true;
    }
    out.push({ t: 'p', text, level, bullet });
  }
  return out;
}

function tableBlock(tbl) {
  const rows = kids(tbl, 'a:tr').map((tr) => kids(tr, 'a:tc').map((tc) =>
    kids(kid(tc, 'a:txBody'), 'a:p').map(paraText).filter(Boolean).join(' ')));
  return rows.length ? [{ t: 'table', rows }] : [];
}

function pos(el, xfrmParent) {
  const xfrm = first(xfrmParent || el, 'a:xfrm') || first(el, 'p:xfrm');
  const off = xfrm && kid(xfrm, 'a:off');
  const ext = xfrm && kid(xfrm, 'a:ext');
  return {
    x: off ? +off.attrs.x || 0 : 0,
    y: off ? +off.attrs.y || 0 : 0,
    cx: ext ? +ext.attrs.cx || 0 : 0,
    cy: ext ? +ext.attrs.cy || 0 : 0,
  };
}

function placeholder(sp) {
  const ph = first(kid(sp, 'p:nvSpPr'), 'p:ph');
  if (!ph) return null;
  return { type: ph.attrs.type || 'body', idx: ph.attrs.idx || '' };
}

// Walk a shape tree; returns positioned entries {y, x, title?, blocks}.
function walkTree(tree, ctx) {
  const entries = [];
  for (const node of tree.children) {
    let el = node;
    if (el.name === 'mc:AlternateContent') {
      const alt = kid(el, 'mc:Fallback') || kid(el, 'mc:Choice');
      if (!alt) continue;
      entries.push(...walkTree(alt, ctx));
      continue;
    }
    if (el.name === 'p:sp') {
      const ph = placeholder(el);
      const p = pos(kid(el, 'p:spPr'));
      const body = kid(el, 'p:txBody');
      if (ph && (ph.type === 'title' || ph.type === 'ctrTitle')) {
        const t = kids(body, 'a:p').map(paraText).filter(Boolean).join(' ');
        if (t) entries.push({ ...p, title: t, blocks: [] });
        continue;
      }
      if (ph && ['sldNum', 'dt', 'ftr', 'hdr'].includes(ph.type)) continue;
      const bulletDefault = !!ph && (ph.type === 'body' || ph.type === 'obj' || ph.type === '');
      const blocks = body ? txBodyBlocks(body, bulletDefault && ph.type !== 'subTitle') : [];
      if (blocks.length) entries.push({ ...p, blocks });
    } else if (el.name === 'p:pic') {
      const blip = first(el, 'a:blip');
      const rid = blip && (blip.attrs['r:embed'] || blip.attrs['r:link']);
      const rel = rid && ctx.rels[rid];
      const p = pos(kid(el, 'p:spPr'));
      const name = first(kid(el, 'p:nvPicPr'), 'p:cNvPr');
      if (rel && rel.target && ctx.files[rel.target]) {
        const ext = (rel.target.split('.').pop() || '').toLowerCase();
        entries.push({ ...p, blocks: [{ t: 'img', bytes: ctx.files[rel.target], mime: IMAGE_MIME[ext] || 'application/octet-stream', ext, name: rel.target.split('/').pop(), alt: (name && (name.attrs.descr || name.attrs.name)) || '', w: p.cx, h: p.cy }] });
      }
    } else if (el.name === 'p:graphicFrame') {
      const tbl = first(el, 'a:tbl');
      const p = pos(el, kid(el, 'p:xfrm'));
      if (tbl) entries.push({ ...p, blocks: tableBlock(tbl) });
      else {
        // Charts/SmartArt: keep any text we can find so nothing is silently lost.
        const texts = find(el, 'a:t').map(textOf).filter(Boolean);
        if (texts.length) entries.push({ ...p, blocks: [{ t: 'p', text: texts.join(' · '), level: 0, bullet: false }] });
      }
    } else if (el.name === 'p:grpSp') {
      const p = pos(kid(el, 'p:grpSpPr'));
      const inner = walkTree(el, ctx);
      sortEntries(inner);
      const titleEntry = inner.find((e) => e.title);
      const blocks = inner.flatMap((e) => (e.title && e !== titleEntry ? [{ t: 'p', text: e.title, level: 0, bullet: false }] : e.blocks));
      if (titleEntry) entries.push({ ...p, title: titleEntry.title, blocks: [] });
      if (blocks.length) entries.push({ ...p, blocks });
    }
  }
  return entries;
}

function sortEntries(entries) {
  // Rows: shapes whose tops are within ~0.25 inch are on the same line.
  const ROW = 228600;
  entries.sort((a, b) => (Math.abs(a.y - b.y) < ROW ? a.x - b.x : a.y - b.y));
}

function notesOf(files, slidePath, rels) {
  const rel = Object.values(rels).find((r) => r.type === 'notesSlide' && r.target);
  if (!rel || !files[rel.target]) return '';
  const doc = parseXml(decode(files[rel.target]));
  const parts = [];
  for (const sp of find(doc, 'p:sp')) {
    const ph = placeholder(sp);
    if (!ph || ph.type !== 'body') continue;
    for (const p of kids(kid(sp, 'p:txBody'), 'a:p')) {
      const t = paraText(p);
      if (t) parts.push(t);
    }
  }
  void slidePath;
  return parts.join('\n');
}

// Returns {kind:'slides', size:{cx,cy}, units:[{n, title, blocks, notes, hidden}]}
export function parsePptx(bytes) {
  const files = unzipOffice(bytes);
  const presPath = 'ppt/presentation.xml';
  if (!files[presPath]) throw new Error('not a PowerPoint file (no ppt/presentation.xml)');
  const pres = parseXml(decode(files[presPath]));
  const presRels = readRels(files, presPath, decode);
  const sz = first(pres, 'p:sldSz');
  const size = { cx: sz ? +sz.attrs.cx : 9144000, cy: sz ? +sz.attrs.cy : 6858000 };
  let slidePaths = find(first(pres, 'p:sldIdLst'), 'p:sldId').map((s) => presRels[s.attrs['r:id']]).filter((r) => r && r.target).map((r) => r.target);
  if (!slidePaths.length) {
    slidePaths = Object.keys(files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
      .sort((a, b) => parseInt(a.match(/\d+/)[0], 10) - parseInt(b.match(/\d+/)[0], 10));
  }
  const units = [];
  slidePaths.forEach((path, i) => {
    if (!files[path]) return;
    const doc = parseXml(decode(files[path]));
    const sld = first(doc, 'p:sld');
    const rels = readRels(files, path, decode);
    const tree = first(doc, 'p:spTree');
    const entries = tree ? walkTree(tree, { files, rels }) : [];
    const titleEntry = entries.find((e) => e.title);
    const rest = entries.filter((e) => e !== titleEntry);
    sortEntries(rest);
    const blocks = rest.flatMap((e) => (e.title ? [{ t: 'p', text: e.title, level: 0, bullet: false }] : e.blocks));
    units.push({
      kind: 'slide',
      n: i + 1,
      title: titleEntry ? titleEntry.title : '',
      blocks,
      notes: notesOf(files, path, rels),
      hidden: !!(sld && sld.attrs.show === '0'),
    });
  });
  return { kind: 'slides', size, units };
}
