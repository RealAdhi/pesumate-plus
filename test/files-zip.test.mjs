import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unzipSync } from 'fflate';
import { describeFile } from '../src/engine/files.js';
import { buildZip } from '../src/engine/zip.js';

const fx = (n) => new Uint8Array(readFileSync(new URL('./fixtures/files/' + n, import.meta.url)));

test('describeFile names, sniffs and places files', () => {
  const used = new Map();
  const a = describeFile({ title: 'Assignment 1', classIndex: 0, className: 'Intro' }, { bytes: fx('assignment.docx'), contentDisposition: '' }, used);
  assert.equal(a.fileName, 'Assignment 1.docx');
  assert.equal(a.zipPath, '01 - Intro/Assignment 1.docx');
  const b = describeFile({ title: 'Assignment 1', classIndex: 0, className: 'Intro' }, { bytes: fx('assignment.docx'), contentDisposition: '' }, used);
  assert.equal(b.fileName, 'Assignment 1 (1).docx');
  const c = describeFile({ title: 'x', classIndex: 1, className: 'B' }, { bytes: fx('protected.pdf'), contentDisposition: 'attachment; filename="p.pdf"' }, used);
  assert.equal(c.encrypted, true);
});

test('buildZip stores originals in class folders', () => {
  const z = buildZip([{ path: '01 - A/a.pdf', bytes: fx('lecture1.pdf') }, { path: '02 - B/old.ppt', bytes: fx('legacy.ppt') }]);
  const un = unzipSync(z);
  assert.deepEqual(Object.keys(un).sort(), ['01 - A/a.pdf', '02 - B/old.ppt']);
  assert.deepEqual(un['01 - A/a.pdf'], fx('lecture1.pdf'));
});
