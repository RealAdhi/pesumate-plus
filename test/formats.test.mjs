import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { guessFormat } from '../src/content/probe.js';
import { blocked } from '../src/engine/options.js';
import { mergePptx } from '../src/engine/pptx-merge.js';
import { runExport } from '../src/engine/job.js';

const fx = (n) => new Uint8Array(readFileSync(new URL('./fixtures/files/' + n, import.meta.url)));
const head = (n) => Buffer.from(fx(n)).toString('latin1');
// A 1 x 1 white JPEG, standing in for a slide picture.
const JPEG = new Uint8Array(Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=', 'base64'));

test('file types are told apart from their first bytes', () => {
  assert.equal(guessFormat(head('memory.pptx')), 'pptx');
  assert.equal(guessFormat(head('assignment.docx')), 'docx');
  assert.equal(guessFormat(head('lecture1.pdf')), 'pdf');
  assert.equal(guessFormat(head('legacy.ppt')), 'ppt');
});

test('PowerPoint blocks text formats; merged PPTX needs all PowerPoint', () => {
  for (const o of ['md', 'txt', 'docx']) assert.ok(blocked(o, ['pdf', 'pptx']), o);
  assert.equal(blocked('md', ['pdf', 'docx']), '');
  assert.equal(blocked('pptx', ['pptx', 'pptx']), '');
  assert.ok(blocked('pptx', ['pptx', 'pdf']));
  assert.equal(blocked('pdf', ['pptx']), '');
});

test('merged PPTX holds every slide, in order, with all its parts', () => {
  const zip = unzipSync(mergePptx([fx('memory.pptx'), fx('virtual.pptx')]));
  const count = (b) => (strFromU8(unzipSync(b)['ppt/presentation.xml']).match(/<p:sldId /g) || []).length;
  const total = (strFromU8(zip['ppt/presentation.xml']).match(/<p:sldId /g) || []).length;
  assert.equal(total, count(fx('memory.pptx')) + count(fx('virtual.pptx')));
  const rels = strFromU8(zip['ppt/_rels/presentation.xml.rels']);
  for (const m of rels.matchAll(/Target="([^"]+)"/g)) assert.ok(zip['ppt/' + m[1].replace(/^\/ppt\//, '')], m[1]);
});

test('slides become picture pages; slides and notes are saved apart; Folio stays light', async () => {
  const files = { s: 'memory.pptx', n: 'lecture2.pdf' };
  const saved = new Map();
  const asked = [];
  const io = {
    onItem() {}, onProgress() {},
    fetch: async (item) => ({ bytes: fx(files[item.uuid]), contentDisposition: '', contentType: '' }),
    save: async (bytes, name) => { saved.set(name, bytes); return { name }; },
    renderDeck: async (bytes, o) => {
      asked.push([!!o.light, !!o.dark]);
      return [0, 1, 2].map(() => ({ width: 720, height: 405, light: o.light ? JPEG : undefined, dark: o.dark ? JPEG : undefined }));
    },
  };
  const items = [
    { uuid: 's', url: '/a', title: 'Deck', classIndex: 0, className: 'One', typeId: '2' },
    { uuid: 'n', url: '/b', title: 'Notes', classIndex: 0, className: 'One', typeId: '3' },
  ];
  const sets = [
    { typeId: '2', label: 'Slides', outputs: ['pdf', 'zip', 'folio'], zipAs: 'pdf' },
    { typeId: '3', label: 'Notes', outputs: ['pdf'] },
  ];
  await runExport({ base: 'U', items, sets, flags: ['dark'] }, io);
  assert.deepEqual([...saved.keys()].sort(), ['U - Notes - Merged (dark).pdf', 'U - Slides - Files.zip', 'U - Slides - Merged (dark).pdf', 'U - Slides.folio']);
  assert.deepEqual(asked, [[true, true]]);
  const zipped = Object.keys(unzipSync(saved.get('U - Slides - Files.zip'))).find((p) => p.endsWith('.pdf'));
  assert.ok(zipped, 'the deck is in the ZIP as a PDF');
  assert.equal((await PDFDocument.load(unzipSync(saved.get('U - Slides - Files.zip'))[zipped])).getPageCount(), 3);
});
