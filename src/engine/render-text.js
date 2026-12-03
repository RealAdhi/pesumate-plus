// Markdown and plain-text renderers over the export model:
// {title, subtitle, groups:[{index, name, files:[{title, fileName, type, note, model}]}]}
import { pad2 } from '../core/names.js';

const KIND_LABEL = { pdf: 'PDF', pptx: 'PowerPoint', docx: 'Word', xlsx: 'Excel', ole: 'legacy Office', image: 'image', video: 'video', zip: 'ZIP', other: 'file', html: 'web page' };
export const kindLabel = (t) => (t.kind === 'ole' ? 'legacy ' + t.ext.toUpperCase() : KIND_LABEL[t.kind] || t.ext.toUpperCase());

export function unitLabel(model, u) {
  const word = u.kind === 'slide' ? 'Slide' : u.kind === 'page' ? 'Page' : 'Section';
  return model.units.length > 1 || u.kind !== 'section' ? word + ' ' + u.n + (u.title ? ': ' + u.title : '') : u.title;
}

export function fileMeta(f) {
  const parts = [f.fileName, kindLabel(f.type)];
  const n = f.model ? f.model.units.length : 0;
  if (n && f.model.kind !== 'document') parts.push(n + ' ' + (f.model.kind === 'slides' ? 'slide' : 'page') + (n === 1 ? '' : 's'));
  return parts.join(' · ');
}

const mdEsc = (s) => String(s).replace(/([\\`*_[\]<])/g, '\\$1').replace(/^([#>+]|\d+\.\s)/gm, '\\$1');
const mdCell = (s) => String(s).replace(/\|/g, '\\|').replace(/\n/g, ' ');
const anchor = (s) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-');

// opts: {notes: bool, images: 'link'|'placeholder', imagePath(file, unit, block, i) -> path}
export function renderMarkdown(exp, opts = {}) {
  const out = [];
  out.push('# ' + mdEsc(exp.title), '');
  if (exp.subtitle) out.push('_' + mdEsc(exp.subtitle) + '_', '');
  out.push('## Contents', '');
  for (const g of exp.groups) {
    const gt = pad2(g.index + 1) + ' · ' + g.name;
    out.push('- [' + mdEsc(gt) + '](#' + anchor(gt) + ')');
    for (const f of g.files) out.push('  - ' + mdEsc(f.title) + ' (' + kindLabel(f.type) + ')');
  }
  out.push('');
  for (const g of exp.groups) {
    out.push('## ' + mdEsc(pad2(g.index + 1) + ' · ' + g.name), '');
    for (const f of g.files) {
      out.push('### ' + mdEsc(f.title), '', '*' + mdEsc(fileMeta(f)) + '*', '');
      if (f.note) out.push('> ' + mdEsc(f.note), '');
      if (!f.model) continue;
      for (const u of f.model.units) {
        const lab = unitLabel(f.model, u);
        if (lab) out.push('#### ' + mdEsc(lab), '');
        let inList = false;
        let imgN = 0;
        for (const b of u.blocks) {
          if (b.t === 'p' && b.bullet) {
            out.push('  '.repeat(b.level) + '- ' + mdEsc(b.text).replace(/\n/g, ' '));
            inList = true;
            continue;
          }
          if (inList) { out.push(''); inList = false; }
          if (b.t === 'p') out.push(mdEsc(b.text).replace(/\n/g, '  \n'), '');
          else if (b.t === 'h') out.push('#####' + ' ' + mdEsc(b.text), '');
          else if (b.t === 'table') {
            const w = Math.max(...b.rows.map((r) => r.length));
            const row = (r) => '| ' + Array.from({ length: w }, (_, i) => mdCell(r[i] || '')).join(' | ') + ' |';
            out.push(row(b.rows[0]), '|' + ' --- |'.repeat(w));
            for (const r of b.rows.slice(1)) out.push(row(r));
            out.push('');
          } else if (b.t === 'img') {
            imgN++;
            const alt = (b.alt && !/^(picture|image|grafik)\s*\d*$/i.test(b.alt) ? b.alt : 'Image ' + imgN) + (u.kind === 'slide' ? ' (slide ' + u.n + ')' : '');
            if (opts.images === 'link' && opts.imagePath) out.push('![' + mdEsc(alt) + '](' + encodeURI(opts.imagePath(f, u, b, imgN)) + ')', '');
            else out.push('*[' + mdEsc(alt) + ': ' + mdEsc(b.name || 'image') + ']*', '');
          }
        }
        if (inList) out.push('');
        if (opts.notes !== false && u.notes) {
          out.push('> **Speaker notes:** ' + mdEsc(u.notes).split('\n').join('  \n> '), '');
        }
      }
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

export function renderText(exp, opts = {}) {
  const out = [];
  const rule = (s, ch) => [s, ch.repeat(Math.min(78, Math.max(3, [...s].length)))];
  out.push(...rule(exp.title, '='));
  if (exp.subtitle) out.push(exp.subtitle);
  out.push('');
  for (const g of exp.groups) {
    out.push(...rule(pad2(g.index + 1) + ' - ' + g.name, '='), '');
    for (const f of g.files) {
      out.push(...rule(f.title, '-'), '(' + fileMeta(f) + ')', '');
      if (f.note) out.push('Note: ' + f.note, '');
      if (!f.model) continue;
      for (const u of f.model.units) {
        const lab = unitLabel(f.model, u);
        if (lab) out.push('[' + lab + ']');
        let imgN = 0;
        for (const b of u.blocks) {
          if (b.t === 'p') out.push((b.bullet ? '  '.repeat(b.level) + '- ' : '') + b.text);
          else if (b.t === 'h') out.push(b.text.toUpperCase());
          else if (b.t === 'table') for (const r of b.rows) out.push(r.join(' | '));
          else if (b.t === 'img') out.push('[Image ' + ++imgN + ': ' + (b.alt || b.name || 'image') + ']');
        }
        if (opts.notes !== false && u.notes) out.push('Speaker notes: ' + u.notes.replace(/\n/g, ' / '));
        out.push('');
      }
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}
