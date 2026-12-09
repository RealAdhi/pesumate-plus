// Conversion + merge pipeline on fixture files (no browser).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument, PDFName, PDFArray, decodePDFRawStream } from 'pdf-lib';
import { unzipSync, strFromU8 } from 'fflate';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parsePptx } from '../src/engine/pptx.js';
import { parseDocx } from '../src/engine/docx-read.js';
import { extractPdf } from '../src/engine/pdftext.js';
import { runExport } from '../src/engine/job.js';
import { parseXml, textOf, find } from '../src/engine/xml.js';
import { imageSize } from '../src/engine/imgsize.js';
import { UNITS } from './fixtures/site.mjs';

const fx = (n) => new Uint8Array(readFileSync(new URL('./fixtures/files/' + n, import.meta.url)));

test('xml reader: entities, CDATA, self-closing, nesting', () => {
  const d = parseXml('<?xml version="1.0"?><a:p x="1 &amp; 2"><a:r><a:t>Tom &amp; Jerry &#8594; &#x3b1;</a:t></a:r><a:br/><![CDATA[<raw>]]></a:p>');
  const p = find(d, 'a:p')[0];
  assert.equal(p.attrs.x, '1 & 2');
  assert.equal(textOf(p), 'Tom & Jerry → α<raw>');
});

test('PPTX: titles, bullet levels, image, table, notes, groups', () => {
  const m = parsePptx(fx('memory.pptx'));
  assert.equal(m.kind, 'slides');
  assert.equal(m.units.length, 5);
  const [s1, s2, s3, s4, s5] = m.units;
  assert.equal(s1.title, 'Memory Management');
  assert.deepEqual(s1.blocks.map((b) => [b.text, b.bullet]), [['Unit 3 - Operating Systems', false]]);
  assert.equal(s1.notes, 'Welcome slide. Mention the syllabus.');
  assert.equal(s2.title, 'Paging');
  assert.deepEqual(s2.blocks.map((b) => [b.level, b.text]), [
    [0, 'Physical memory is split into frames'], [0, 'Logical memory into pages'], [1, 'Page size is a power of 2'],
    [2, 'Typical: 4 KB'], [0, 'Page table maps pages to frames'], [1, 'Stored in main memory']]);
  assert.ok(s2.blocks.every((b) => b.bullet));
  assert.match(s2.notes, /address translation/);
  assert.equal(s3.title, 'Address Translation Diagram');
  const img = s3.blocks.find((b) => b.t === 'img');
  assert.equal(img.ext, 'png');
  assert.deepEqual(imageSize(img.bytes), { w: 200, h: 120 });
  assert.equal(s3.blocks[s3.blocks.length - 1].text, 'CPU -> MMU -> RAM', 'reading order left-to-right');
  const tbl = s4.blocks.find((b) => b.t === 'table');
  assert.deepEqual(tbl.rows[0], ['Aspect', 'Paging', 'Segmentation']);
  assert.equal(s5.title, '');
  assert.deepEqual(s5.blocks.map((b) => b.text), ['Key takeaway: use the TLB', 'Hit ratio matters: α = 0.98 → fast']);
});

test('DOCX: headings, list levels, table, image', () => {
  const m = parseDocx(fx('assignment.docx'));
  const b = m.units[0].blocks;
  assert.deepEqual(b[0], { t: 'h', text: 'Assignment 1: Scheduling', level: 1 });
  assert.equal(b.find((x) => x.text === 'Repeat for SJF.').level, 1);
  assert.ok(b.find((x) => x.text === 'Compute average waiting time for FCFS.').bullet);
  assert.deepEqual(b.find((x) => x.t === 'table').rows, [['Process', 'Burst'], ['P1', '24']]);
  assert.ok(b.find((x) => x.t === 'img'));
});

test('PDF text: page titles from font size, body lines', async () => {
  const m = await extractPdf(fx('lecture1.pdf'), pdfjs);
  assert.equal(m.units.length, 3);
  assert.equal(m.units[0].title, 'Process Scheduling');
  assert.match(m.units[1].blocks.map((b) => b.text).join(' '), /Shortest Job First/);
  const enc = await extractPdf(fx('protected.pdf'), pdfjs);
  assert.equal(enc.units[1].title, "Banker's Algorithm", 'owner-password PDFs are readable by pdf.js');
});

// Full pipeline with fake I/O over unit 1 of the fixture site.
async function exportUnit1(outputs, flags = ['notes'], extra = {}) {
  const files = UNITS[0].classes.flatMap((c, ci) => c.files.map((f) => ({ ...f, classIndex: ci, className: c.name, classId: c.id })));
  const items = files.map((f) => ({ uuid: f.uuid, url: '/x/' + f.uuid, title: f.text || f.cls, className: f.className, classIndex: f.classIndex }));
  const saved = {};
  const states = {};
  const io = {
    fetch: async (item) => {
      const f = files.find((x) => x.uuid === item.uuid);
      return { bytes: fx(f.src), contentDisposition: f.cd || '' };
    },
    save: async (bytes, name) => { saved[name] = bytes; return { name }; },
    onItem: (uuid, cls, text) => { states[uuid] = [cls, text]; },
    onProgress: () => {},
    loadPdfjs: async () => pdfjs,
    handoff: extra.handoff,
  };
  const r = await runExport({ base: 'OS - Unit 1', items, outputs, flags, openFolio: !!extra.handoff }, io);
  return { r, saved, states };
}

test('pipeline: merged PDF with contents, bookmarks, simplified PPTX/DOCX pages', async () => {
  const { r, saved, states } = await exportUnit1(['pdf']);
  const bytes = saved['OS - Unit 1 - Merged.pdf'];
  assert.ok(bytes);
  const pdf = await PDFDocument.load(bytes);
  // contents(1) + lecture1(3) + docx(>=1) + pptx(5) + lecture2(2) + protected(2 text pages) + virtual(1) + ppt placeholder(1) + png(1)
  assert.ok(pdf.getPageCount() >= 17, 'pages: ' + pdf.getPageCount());
  const outlines = pdf.catalog.lookup(PDFName.of('Outlines'));
  assert.ok(outlines, 'has /Outlines');
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, verbosity: 0 });
  const doc = await task.promise;
  const outline = await doc.getOutline();
  assert.deepEqual(outline.map((o) => o.title), ['Contents', '01 · Process Scheduling', '02 · Deadlocks', '03 · Extras – संसाधन']);
  const deck = outline[1].items.find((o) => /Memory/.test(o.title));
  assert.deepEqual(deck.items.map((o) => o.title), ['Memory Management', 'Paging', 'Address Translation Diagram', 'Comparison: Paging vs Segmentation', 'Slide 5']);
  const p1 = await doc.getPage(1);
  const txt = (await p1.getTextContent()).items.map((i) => i.str).join(' ');
  assert.match(txt, /Contents/);
  assert.match(txt, /Scheduling slides/);
  // Contents page number of the first file = 2 (right after the contents page)
  const annots = await p1.getAnnotations();
  assert.ok(annots.filter((a) => a.subtype === 'Link').length >= 8, 'clickable contents entries');
  // Simplified slide keeps structure + notes
  let slideText = '';
  for (let i = 1; i <= doc.numPages; i++) {
    const t = (await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' ');
    if (/Paging/.test(t) && /Typical: 4 KB/.test(t)) { slideText = t; break; }
  }
  assert.match(slideText, /Speaker notes/);
  assert.match(slideText, /simplified from PowerPoint/);
  await task.destroy();
  assert.equal(states['aa11aa11-0000-4000-8000-000000000006'][0], 'warn', 'legacy ppt flagged');
  assert.ok(r.problems.some((p) => /Legacy/.test(p.reason)));
});

test('pipeline: Markdown, text and DOCX keep the structure', async () => {
  const { saved } = await exportUnit1(['md', 'txt', 'docx', 'zip']);
  const md = strFromU8(saved['OS - Unit 1.md']);
  assert.match(md, /^# OS - Unit 1/m);
  assert.match(md, /^## 01 · Process Scheduling$/m);
  assert.match(md, /^### Memory management deck$/m);
  assert.match(md, /^#### Slide 2: Paging$/m);
  assert.match(md, /^- Logical memory into pages\n {2}- Page size is a power of 2\n {4}- Typical: 4 KB$/m);
  assert.match(md, /^\| Aspect \| Paging \| Segmentation \|$/m);
  assert.match(md, /^> \*\*Speaker notes:\*\* Draw the address translation/m);
  assert.match(md, /\*\[Image 1 \(slide 3\): image1\.png\]\*|\*\[.* \(slide 3\): .*\]\*/);
  assert.match(md, /#### Page 2: FCFS and SJF/);
  assert.match(md, /Hit ratio matters: α = 0\.98 → fast/, 'Unicode kept in Markdown');
  const txt = strFromU8(saved['OS - Unit 1.txt']);
  assert.match(txt, /\[Slide 2: Paging\]\n- Physical memory is split into frames\n- Logical memory into pages\n {2}- Page size is a power of 2/);
  const docx = unzipSync(saved['OS - Unit 1.docx']);
  const docXml = strFromU8(docx['word/document.xml']);
  assert.match(docXml, /<w:pStyle w:val="Heading3"\/><\/w:pPr><w:r><w:t xml:space="preserve">Slide 2: Paging/);
  assert.match(docXml, /<w:ilvl w:val="2"\/><w:numId w:val="1"\/><\/w:numPr><\/w:pPr><w:r><w:t xml:space="preserve">Typical: 4 KB/);
  assert.ok(Object.keys(docx).some((k) => k.startsWith('word/media/')));
  const zip = unzipSync(saved['OS - Unit 1 - Files.zip']);
  assert.ok(zip['INDEX.txt']);
  assert.equal(Object.keys(zip).length, 9);
});

test('pipeline: Markdown with images is a ZIP with assets', async () => {
  const { saved } = await exportUnit1(['md'], ['notes', 'mdImages']);
  const z = unzipSync(saved['OS - Unit 1 - Markdown.zip']);
  const md = strFromU8(z['OS - Unit 1.md']);
  const links = [...md.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((m) => decodeURI(m[1]));
  assert.ok(links.length >= 2);
  for (const l of links) assert.ok(z[l], 'asset present: ' + l);
});

test('pipeline: cancel stops the job', async () => {
  const ctrl = new AbortController();
  const io = {
    fetch: (item, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(Object.assign(new Error('Cancelled'), { name: 'AbortError' })))),
    save: async () => {}, onItem: () => {}, onProgress: () => {}, signal: ctrl.signal,
  };
  setTimeout(() => ctrl.abort(), 20);
  await assert.rejects(runExport({ base: 'x', items: [{ uuid: 'a', title: 'a', classIndex: 0 }], outputs: ['pdf'] }, io), (e) => e.name === 'AbortError' || e.code === 'cancelled');
});

test('pipeline: Folio bundle holds every readable file as a deck; dark mode renames the merged PDF', async () => {
  const { r, saved } = await exportUnit1(['folio', 'pdf'], ['notes', 'dark']);
  assert.ok(saved['OS - Unit 1 - Merged (dark).pdf']);
  const bytes = saved['OS - Unit 1.folio'];
  const view = Buffer.from(bytes);
  const manifest = JSON.parse(view.subarray(4, 4 + view.readUInt32BE(0)).toString('utf8'));
  assert.ok(manifest.files.length >= 6, 'decks: ' + manifest.files.length);
  assert.ok(r.problems.some((p) => /Folio reads PDF only/.test(p.reason)), 'legacy .ppt is reported');
  for (const deck of Object.values(manifest.state.collections).filter((c) => c.deckTab)) assert.match(deck.title, /^\d\d - /);
});
test('pipeline: dark mode flips every merged page exactly once, and the ZIP PDFs too', async () => {
  const { saved } = await exportUnit1(['pdf', 'zip'], ['notes', 'dark']);
  const check = async (bytes, label) => {
    const doc = await PDFDocument.load(bytes);
    for (const [i, page] of doc.getPages().entries()) {
      const contents = page.node.Contents();
      const parts = contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
      const s = parts.map((p) => Buffer.from(decodePDFRawStream(p).decode()).toString('latin1')).join('\n');
      const fills = s.match(/^q [\d.]+ [\d.]+ [\d.]+ rg [\d.-]+ [\d.-]+ [\d.]+ [\d.]+ re f Q$/gm) || [];
      assert.equal(fills.length, 1, label + ' page ' + (i + 1));
      assert.ok(Number(fills[0].split(' ')[1]) < 0.2, label + ' page ' + (i + 1) + ' paper is dark');
    }
  };
  await check(saved['OS - Unit 1 - Merged (dark).pdf'], 'merged');
  const zip = unzipSync(saved['OS - Unit 1 - Files.zip']);
  const pdfs = Object.keys(zip).filter((n) => n.endsWith('.pdf') && !/protected/i.test(n));
  assert.ok(pdfs.length >= 2);
  for (const n of pdfs) await check(zip[n], n);
});

test('pipeline: Open in Folio saves the .folio only when Folio does not collect it', async () => {
  const sent = await exportUnit1(['folio'], ['notes'], { handoff: async () => {} });
  assert.equal(sent.r.opened, true);
  assert.equal(sent.saved['OS - Unit 1.folio'], undefined);
  const missed = await exportUnit1(['folio'], ['notes'], { handoff: async () => { throw new Error('no answer'); } });
  assert.equal(missed.r.opened, false);
  assert.match(missed.r.note, /Import backup/);
  assert.ok(missed.saved['OS - Unit 1.folio']);
});
