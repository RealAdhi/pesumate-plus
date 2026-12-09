import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument, PDFArray, StandardFonts, rgb, decodePDFRawStream } from 'pdf-lib';
import { darkColour, rewriteContent, looksLikePaper, darkenPdf } from '../src/engine/darkpdf.js';

const text = (bytes) => Buffer.from(bytes).toString('latin1');
const rewrite = (s, spaces) => text(rewriteContent(Buffer.from(s, 'latin1'), spaces));
const luma = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;

test('white paper turns dark, black ink turns light, hue is kept', () => {
  assert.ok(luma(darkColour(1, 1, 1)) < 0.12);
  assert.ok(luma(darkColour(0, 0, 0)) > 0.85);
  const [r, g, b] = darkColour(0.1, 0.2, 0.6); // a navy heading stays blue and gets readable
  assert.ok(b > r && b > g && luma([r, g, b]) > 0.35);
  const red = darkColour(0.8, 0, 0);
  assert.ok(red[0] > red[1] * 2);
});

test('content rewrite touches colour operators only', () => {
  const src = '1 1 1 rg 0 0 10 10 re f BT (keep 0 0 0 rg \\) here) Tj ET 0 G q /CS0 cs 0.5 scn Q\n'
    + 'BI /W 1 /H 1 /CS /G /BPC 8 ID \x000 g EI 0 g';
  const out = rewrite(src, { CS0: 'gray' });
  assert.ok(out.includes('(keep 0 0 0 rg \\) here) Tj'), 'strings are untouched');
  assert.ok(out.includes('ID \x000 g EI'), 'inline image data is untouched');
  assert.ok(!out.startsWith('1 1 1 rg'));
  assert.match(out, /\/CS0 cs [\d.]+ scn [\d.]+ scn Q/);
  assert.match(out, /[\d.]+ [\d.]+ [\d.]+ RG/);
});

test('pictures on white are recoloured, photos are not', () => {
  const fill = (v) => Uint8ClampedArray.from({ length: 400 * 4 }, (_, i) => (i % 4 === 3 ? 255 : v(i >> 2, i % 4)));
  assert.equal(looksLikePaper(fill((p) => (p % 10 ? 255 : 0))), true);
  assert.equal(looksLikePaper(fill((p, c) => (p * 7 + c * 60) % 200)), false);
});

test('darkenPdf paints dark paper first and keeps pages and text', async () => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([200, 100]);
  page.drawText('hello', { x: 10, y: 50, font: await doc.embedFont(StandardFonts.Helvetica), color: rgb(0, 0, 0) });
  const out = await PDFDocument.load(await darkenPdf(await doc.save()));
  assert.equal(out.getPageCount(), 1);
  const contents = out.getPage(0).node.Contents();
  const stream = contents instanceof PDFArray ? out.context.lookup(contents.get(0)) : contents;
  const s = text(decodePDFRawStream(stream).decode());
  assert.match(s, /^q [\d.]+ [\d.]+ [\d.]+ rg 0 0 200 100 re f Q/);
  assert.ok(!/(^|\s)0 0 0 rg/.test(s));
  assert.ok(s.includes('Tj'));
});

test('darkenPdf handles the fixture lectures', async () => {
  for (const f of ['lecture1.pdf', 'lecture2.pdf']) {
    const bytes = readFileSync(new URL('./fixtures/files/' + f, import.meta.url));
    const before = (await PDFDocument.load(bytes)).getPageCount();
    assert.equal((await PDFDocument.load(await darkenPdf(bytes))).getPageCount(), before);
  }
});
