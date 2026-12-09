// DOCX -> structured model (headings, list levels, tables, images).
import { parseXml, kid, kids, find, first, textOf, readRels } from './xml.js';
import { unzipOffice, IMAGE_MIME } from './pptx.js';
import { mathText } from './omml.js';

const dec = new TextDecoder();
const decode = (u8) => dec.decode(u8);

// Text and equations of a paragraph, in document order.
function runText(p) {
  let s = '';
  const walk = (el) => {
    for (const c of el.children) {
      if (c.name === 'w:t') s += textOf(c);
      else if (c.name === 'w:tab') s += '\t';
      else if (c.name === 'w:br' || c.name === 'w:cr') s += '\n';
      else if (c.name === 'm:oMath') s += ' ' + mathText(c).trim() + ' ';
      else if (!['w:pPr', 'w:rPr', 'w:del', 'w:instrText', 'mc:Fallback'].includes(c.name)) walk(c);
    }
  };
  walk(p);
  return s.replace(/[ \u00a0]+/g, ' ').trim();
}

function headingLevel(styleId, styles) {
  if (!styleId) return 0;
  const name = (styles[styleId] || styleId).toLowerCase().replace(/\s+/g, '');
  if (name === 'title') return 1;
  const m = name.match(/^heading(\d)$/);
  return m ? Math.min(6, +m[1]) : 0;
}

export function parseDocx(bytes) {
  const files = unzipOffice(bytes);
  const part = 'word/document.xml';
  if (!files[part]) throw new Error('not a Word file (no word/document.xml)');
  const doc = parseXml(decode(files[part]));
  const rels = readRels(files, part, decode);
  const styles = {};
  if (files['word/styles.xml']) {
    for (const s of find(parseXml(decode(files['word/styles.xml'])), 'w:style')) {
      const n = kid(s, 'w:name');
      if (s.attrs['w:styleId'] && n) styles[s.attrs['w:styleId']] = n.attrs['w:val'] || '';
    }
  }
  const body = first(doc, 'w:body');
  const blocks = [];
  const images = (p) => {
    for (const blip of find(p, 'a:blip')) {
      const rel = rels[blip.attrs['r:embed']];
      if (rel && rel.target && files[rel.target]) {
        const ext = rel.target.split('.').pop().toLowerCase();
        const extent = first(p, 'wp:extent');
        blocks.push({ t: 'img', bytes: files[rel.target], mime: IMAGE_MIME[ext] || 'application/octet-stream', ext, name: rel.target.split('/').pop(), alt: '', w: extent ? +extent.attrs.cx : 0, h: extent ? +extent.attrs.cy : 0 });
      }
    }
  };
  for (const el of body ? body.children : []) {
    if (el.name === 'w:p') {
      const pPr = kid(el, 'w:pPr');
      const style = pPr && kid(pPr, 'w:pStyle') ? kid(pPr, 'w:pStyle').attrs['w:val'] : '';
      const numPr = pPr && kid(pPr, 'w:numPr');
      const text = runText(el);
      const hl = headingLevel(style, styles);
      const styleName = (styles[style] || style || '').toLowerCase();
      if (text) {
        if (hl) blocks.push({ t: 'h', text, level: hl });
        else if (numPr || /list/.test(styleName)) {
          const ilvl = numPr && kid(numPr, 'w:ilvl') ? +kid(numPr, 'w:ilvl').attrs['w:val'] || 0 : (+(styleName.match(/(\d)$/) || [0, 1])[1] - 1);
          blocks.push({ t: 'p', text, level: Math.max(0, ilvl), bullet: true });
        } else blocks.push({ t: 'p', text, level: 0, bullet: false });
      }
      images(el);
    } else if (el.name === 'w:tbl') {
      const rows = kids(el, 'w:tr').map((tr) => kids(tr, 'w:tc').map((tc) => kids(tc, 'w:p').map(runText).filter(Boolean).join(' ')));
      if (rows.length) blocks.push({ t: 'table', rows });
    }
  }
  // Split into sections at top-level headings so the PDF/outline has structure.
  return { kind: 'document', units: [{ kind: 'section', n: 1, title: '', blocks, notes: '' }] };
}
