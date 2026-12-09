import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseXml, first } from '../src/engine/xml.js';
import { mathText } from '../src/engine/omml.js';
import { buildDeckPdf, makeSanitizer } from '../src/engine/pdfbuild.js';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const r = (t) => `<m:r><m:t>${t}</m:t></m:r>`;
const math = (xml) => mathText(first(parseXml(`<m:oMath>${xml}</m:oMath>`), 'm:oMath'));

test('equations become readable text', () => {
  assert.equal(math(`<m:f><m:num>${r('a+b')}</m:num><m:den>${r('2')}</m:den></m:f>`), '(a+b)/2');
  assert.equal(math(`<m:sSubSup><m:e>${r('x')}</m:e><m:sub>${r('i')}</m:sub><m:sup>${r('2')}</m:sup></m:sSubSup>`), 'x_i^2');
  assert.equal(math(`<m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr><m:sub>${r('i=1')}</m:sub><m:sup>${r('n')}</m:sup><m:e>${r('w')}</m:e></m:nary>`), '∑_(i=1)^n w');
  assert.equal(math(`<m:rad><m:deg/><m:e>${r('x')}</m:e></m:rad>`), '√(x)');
  assert.equal(math(`<m:d><m:e>${r('w')}</m:e><m:e>${r('b')}</m:e></m:d>`), '(w|b)');
});

test('maths letters survive the PDF font', async () => {
  const doc = await PDFDocument.create();
  const clean = makeSanitizer(await doc.embedFont(StandardFonts.Helvetica));
  assert.equal(clean('\u{1D465} + \u{1D703} ≥ η'), 'x + theta >= eta');
});

test('a converted deck has the same bytes every time', async () => {
  const file = { title: 'T', fileName: 't.docx', type: { kind: 'docx', ext: 'docx' }, model: { kind: 'document', units: [{ kind: 'section', n: 1, title: '', notes: '', blocks: [{ t: 'p', text: 'hi', level: 0 }] }] } };
  const a = await buildDeckPdf(file);
  await new Promise((done) => setTimeout(done, 1100));
  assert.deepEqual(await buildDeckPdf(file), a);
});
