// Merge several .pptx files into one, slides in order. Every extra deck's parts
// are copied under a prefixed name, with its own masters, layouts and themes,
// so each slide keeps its design. The first deck sets the slide size.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { resolvePath, relsPathFor, decodeEntities } from './xml.js';

const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
// Parts there can only be one of.
const SINGLE = /^ppt\/(presentation|presProps|viewProps|tableStyles|commentAuthors|authors)\.xml$|^ppt\/(notesMasters|handoutMasters|revisionInfo|changesInfos)\b|^ppt\/revisionInfo\.xml$/;

const relRe = /<Relationship\b[^>]*?\/>/g;
const attr = (tag, name) => {
  const m = tag.match(new RegExp('\\s' + name + '="([^"]*)"'));
  return m ? decodeEntities(m[1]) : '';
};

const relative = (from, to) => {
  const a = from.split('/').slice(0, -1);
  const b = to.split('/');
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return '../'.repeat(a.length - i) + b.slice(i).join('/');
};

const partOfRels = (path) => path.replace(/_rels\/([^/]+)\.rels$/, '$1');

function contentTypes(xml) {
  const defaults = new Map();
  const overrides = new Map();
  for (const m of xml.matchAll(/<Default\b[^>]*?\/>/g)) defaults.set(attr(m[0], 'Extension').toLowerCase(), attr(m[0], 'ContentType'));
  for (const m of xml.matchAll(/<Override\b[^>]*?\/>/g)) overrides.set(attr(m[0], 'PartName').replace(/^\//, ''), attr(m[0], 'ContentType'));
  return { defaults, overrides };
}

const idList = (xml, tag) => [...xml.matchAll(new RegExp('<p:' + tag + '\\b[^>]*?/>', 'g'))].map((m) => ({ tag: m[0], rid: attr(m[0], 'r:id') }));

export function mergePptx(decks) {
  const open = decks.map((bytes) => unzipSync(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)));
  const out = open[0];
  if (!out['ppt/presentation.xml']) throw new Error('not a PowerPoint file');
  let pres = strFromU8(out['ppt/presentation.xml']);
  let presRels = strFromU8(out['ppt/_rels/presentation.xml.rels']);
  const types = contentTypes(strFromU8(out['[Content_Types].xml']));
  const baseNotesMaster = Object.keys(out).find((p) => /^ppt\/notesMasters\/[^/]+\.xml$/.test(p));

  const masterIds = [];
  const slideIds = [];

  for (let k = 1; k < open.length; k++) {
    const src = open[k];
    const srcTypes = contentTypes(strFromU8(src['[Content_Types].xml']));
    const rename = new Map();
    for (const path of Object.keys(src)) {
      if (!path.startsWith('ppt/') || path.endsWith('/') || /\.rels$/.test(path) || SINGLE.test(path)) continue;
      rename.set(path, path.replace(/([^/]+)$/, 'm' + k + '_$1'));
    }
    for (const [from, to] of rename) {
      out[to] = src[from];
      const type = srcTypes.overrides.get(from);
      if (type) types.overrides.set(to, type);
      const rels = src[relsPathFor(from)];
      if (!rels) continue;
      const xml = strFromU8(rels).replace(relRe, (tag) => {
        if (attr(tag, 'TargetMode') === 'External') return tag;
        const target = resolvePath(from, attr(tag, 'Target'));
        let next = rename.get(target);
        if (!next && /\/notesMaster$/.test(attr(tag, 'Type'))) next = baseNotesMaster;
        // Speaker notes need a notes master; without one in the first deck they go.
        if (/\/notesSlide$/.test(attr(tag, 'Type')) && !baseNotesMaster) return '';
        return next ? tag.replace(/Target="[^"]*"/, 'Target="' + relative(to, next) + '"') : '';
      });
      out[relsPathFor(to)] = strToU8(xml);
    }
    for (const [ext, type] of srcTypes.defaults) if (!types.defaults.has(ext)) types.defaults.set(ext, type);

    // List the copied masters and slides in the presentation, in their order.
    const srcPres = strFromU8(src['ppt/presentation.xml']);
    const targets = new Map([...strFromU8(src['ppt/_rels/presentation.xml.rels']).matchAll(relRe)]
      .map((m) => [attr(m[0], 'Id'), { type: attr(m[0], 'Type'), target: resolvePath('ppt/presentation.xml', attr(m[0], 'Target')) }]));
    const add = (list, tag, into) => {
      for (const [i, item] of idList(srcPres, tag).entries()) {
        const hit = targets.get(item.rid);
        const target = hit && rename.get(hit.target);
        if (!target) continue;
        const rid = 'rIdm' + k + '_' + list + i;
        presRels = presRels.replace('</Relationships>', '<Relationship Id="' + rid + '" Type="' + hit.type + '" Target="' + relative('ppt/presentation.xml', target) + '"/></Relationships>');
        into.push(rid);
      }
    };
    add('master', 'sldMasterId', masterIds);
    add('slide', 'sldId', slideIds);
  }

  // Master and layout ids share one number space across the whole file.
  let layoutSafe = 2147483648;
  const used = [...pres.matchAll(/<p:sldMasterId\b[^>]*?\sid="(\d+)"/g)].map((m) => +m[1]);
  for (const path of Object.keys(out)) {
    if (/^ppt\/slideMasters\/[^/]+\.xml$/.test(path)) for (const m of strFromU8(out[path]).matchAll(/<p:sldLayoutId\b[^>]*?\sid="(\d+)"/g)) used.push(+m[1]);
  }
  layoutSafe = Math.max(layoutSafe, ...used) + 1;
  const masterTags = [];
  for (const rid of masterIds) {
    masterTags.push('<p:sldMasterId id="' + layoutSafe++ + '" r:id="' + rid + '"/>');
    const target = resolvePath('ppt/presentation.xml', attr(presRels.match(new RegExp('<Relationship Id="' + rid + '"[^>]*/>'))[0], 'Target'));
    out[target] = strToU8(strFromU8(out[target]).replace(/(<p:sldLayoutId\b[^>]*?\sid=")\d+(")/g, (_, a, b) => a + layoutSafe++ + b));
  }
  let slideId = Math.max(255, ...[...pres.matchAll(/<p:sldId\b[^>]*?\sid="(\d+)"/g)].map((m) => +m[1]));
  const slideTags = slideIds.map((rid) => '<p:sldId id="' + ++slideId + '" r:id="' + rid + '"/>');

  pres = pres.replace('</p:sldMasterIdLst>', masterTags.join('') + '</p:sldMasterIdLst>');
  if (slideTags.length) {
    if (pres.includes('</p:sldIdLst>')) pres = pres.replace('</p:sldIdLst>', slideTags.join('') + '</p:sldIdLst>');
    else pres = pres.replace('<p:sldSz', '<p:sldIdLst>' + slideTags.join('') + '</p:sldIdLst><p:sldSz');
  }
  // Sections and custom shows name only the first deck's slides.
  pres = pres.replace(/<p:ext\b[^>]*>\s*<p14:sectionLst[\s\S]*?<\/p14:sectionLst>\s*<\/p:ext>/g, '')
    .replace(/<p:extLst>\s*<\/p:extLst>/g, '').replace(/<p:custShowLst>[\s\S]*?<\/p:custShowLst>/g, '');
  if (!pres.includes('xmlns:r="' + REL_NS)) pres = pres.replace('<p:presentation', '<p:presentation xmlns:r="' + REL_NS + '"');

  const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  out['[Content_Types].xml'] = strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
    + [...types.defaults].map(([e, t]) => '<Default Extension="' + esc(e) + '" ContentType="' + esc(t) + '"/>').join('')
    + [...types.overrides].filter(([p]) => out[p]).map(([p, t]) => '<Override PartName="/' + esc(p) + '" ContentType="' + esc(t) + '"/>').join('')
    + '</Types>');
  out['ppt/presentation.xml'] = strToU8(pres);
  out['ppt/_rels/presentation.xml.rels'] = strToU8(presRels);
  return zipSync(out, { level: 6 });
}
