// Minimal DOCX writer (WordprocessingML) for the export model: headings,
// nested bullets, tables, images, speaker notes. No dependencies besides fflate.
import { zipSync, strToU8 } from 'fflate';
import { pad2 } from '../core/names.js';
import { imageSize } from './imgsize.js';
import { unitLabel, fileMeta } from './render-text.js';

const x = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '');

const W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';

function runs(text, rPr = '') {
  return String(text).split('\n').map((line, i) => (i ? '<w:r><w:br/></w:r>' : '') + '<w:r>' + (rPr ? '<w:rPr>' + rPr + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + x(line) + '</w:t></w:r>').join('');
}
const para = (text, style, rPr) => '<w:p>' + (style ? '<w:pPr><w:pStyle w:val="' + style + '"/></w:pPr>' : '') + runs(text, rPr) + '</w:p>';
const bullet = (text, level) => '<w:p><w:pPr><w:pStyle w:val="ListParagraph"/><w:numPr><w:ilvl w:val="' + Math.min(8, level) + '"/><w:numId w:val="1"/></w:numPr></w:pPr>' + runs(text) + '</w:p>';

function table(rows) {
  const w = Math.max(...rows.map((r) => r.length));
  const cell = (t, head) => '<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>' + para(t || '', null, head ? '<w:b/>' : '') + '</w:tc>';
  const b = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => '<w:' + s + ' w:val="single" w:sz="4" w:space="0" w:color="A0A8B0"/>').join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>' + b + '</w:tblBorders></w:tblPr><w:tblGrid>' + '<w:gridCol/>'.repeat(w) + '</w:tblGrid>' +
    rows.map((r, i) => '<w:tr>' + Array.from({ length: w }, (_, c) => cell(r[c], i === 0)).join('') + '</w:tr>').join('') + '</w:tbl>' + para('');
}

const EMU_PER_PX = 9525;
const MAX_W = 5943600; // 6.5 in
const MAX_H = 4572000; // 5 in

function image(rid, id, name, cx, cy) {
  return '<w:p><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:docPr id="' + id + '" name="' + x(name) + '"/>' +
    '<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="' + id + '" name="' + x(name) + '"/><pic:cNvPicPr/></pic:nvPicPr>' +
    '<pic:blipFill><a:blip r:embed="' + rid + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:lang w:val="en-IN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="60"/></w:pPr><w:rPr><w:b/><w:color w:val="1D3756"/><w:sz w:val="44"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:qFormat/><w:rPr><w:color w:val="5B6B7B"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:pageBreakBefore/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="0091CD"/><w:sz w:val="36"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="60"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="1D3756"/><w:sz w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="60"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading4"><w:name w:val="heading 4"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="3"/></w:pPr><w:rPr><w:b/><w:i/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr><w:spacing w:after="40"/><w:contextualSpacing/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Meta"><w:name w:val="Meta"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="7A8896"/><w:sz w:val="18"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Notes"><w:name w:val="Speaker Notes"/><w:basedOn w:val="Normal"/><w:pPr><w:pBdr><w:left w:val="single" w:sz="12" w:space="6" w:color="0091CD"/></w:pBdr><w:ind w:left="200"/></w:pPr><w:rPr><w:i/><w:color w:val="44505C"/><w:sz w:val="20"/></w:rPr></w:style>
</w:styles>`;

function numbering() {
  const chars = ['•', '–', '◦', '•', '–', '◦', '•', '–', '◦'];
  const lvls = chars.map((c, i) => '<w:lvl w:ilvl="' + i + '"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="' + c + '"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="' + (360 * (i + 1) + 360) + '" w:hanging="360"/></w:pPr></w:lvl>').join('');
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>' + lvls + '</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>';
}

const DOCX_IMG = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', bmp: 'bmp' };

export function buildDocx(exp, opts = {}) {
  const body = [];
  const media = {};
  const rels = [];
  let imgId = 0;
  body.push(para(exp.title, 'Title'));
  if (exp.subtitle) body.push(para(exp.subtitle, 'Subtitle'));
  // Contents list (Word can also build a TOC field from the headings).
  for (const g of exp.groups) {
    body.push(bullet(pad2(g.index + 1) + ' · ' + g.name, 0));
    for (const f of g.files) body.push(bullet(f.title, 1));
  }
  for (const g of exp.groups) {
    body.push(para(pad2(g.index + 1) + ' · ' + g.name, 'Heading1'));
    for (const f of g.files) {
      body.push(para(f.title, 'Heading2'), para(fileMeta(f), 'Meta'));
      if (f.note) body.push(para(f.note, 'Notes'));
      if (!f.model) continue;
      for (const u of f.model.units) {
        const lab = unitLabel(f.model, u);
        if (lab) body.push(para(lab, 'Heading3'));
        for (const b of u.blocks) {
          if (b.t === 'p') body.push(b.bullet ? bullet(b.text, b.level) : para(b.text));
          else if (b.t === 'h') body.push(para(b.text, 'Heading4'));
          else if (b.t === 'table') body.push(table(b.rows));
          else if (b.t === 'img') {
            const ext = DOCX_IMG[b.ext];
            const bytes = ext ? b.bytes : b.png; // offscreen may provide a PNG conversion
            const size = bytes && imageSize(bytes);
            if (!opts.images || !bytes || !size || !size.w) { body.push(para('[Image: ' + (b.name || 'image') + ']', 'Meta')); continue; }
            imgId++;
            const name = 'image' + imgId + '.' + (ext || 'png');
            media['word/media/' + name] = bytes;
            const rid = 'rIdImg' + imgId;
            rels.push('<Relationship Id="' + rid + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/' + name + '"/>');
            let cx = b.w || size.w * EMU_PER_PX;
            let cy = b.h || size.h * EMU_PER_PX;
            if (!b.w || !b.h) { cx = size.w * EMU_PER_PX; cy = size.h * EMU_PER_PX; }
            const s = Math.min(1, MAX_W / cx, MAX_H / cy);
            body.push(image(rid, imgId, b.name || name, Math.round(cx * s), Math.round(cy * s)));
          }
        }
        if (opts.notes !== false && u.notes) body.push(para('Speaker notes: ' + u.notes, 'Notes'));
      }
    }
  }
  const doc = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ' + W_NS + '><w:body>' + body.join('') +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>';
  const files = {
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/><Default Extension="gif" ContentType="image/gif"/><Default Extension="bmp" ContentType="image/bmp"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>'),
    'docProps/core.xml': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>' + x(exp.title) + '</dc:title><dc:creator>PESUmate+</dc:creator></cp:coreProperties>'),
    'word/_rels/document.xml.rels': strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdNum" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' + rels.join('') + '</Relationships>'),
    'word/document.xml': strToU8(doc),
    'word/styles.xml': strToU8(STYLES),
    'word/numbering.xml': strToU8(numbering()),
  };
  const tree = {};
  for (const [k, v] of Object.entries(files)) tree[k] = v;
  for (const [k, v] of Object.entries(media)) tree[k] = [v, { level: 0 }];
  return zipSync(tree, { level: 6 });
}
