import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildFolio } from '../src/engine/folio.js';

const fixture = (n) => new URL((n.endsWith('.folio') ? './fixtures/' : './fixtures/files/') + n, import.meta.url);
const decks = () => ['lecture1.pdf', 'lecture2.pdf'].map((f, i) => ({ name: '0' + (i + 1) + ' - ' + f.slice(0, -4), bytes: readFileSync(fixture(f)) }));

function parse(bytes) {
  const length = Buffer.from(bytes.subarray(0, 4)).readUInt32BE(0);
  const manifest = JSON.parse(Buffer.from(bytes.subarray(4, 4 + length)).toString('utf8'));
  let at = 4 + length;
  for (const f of manifest.files) {
    assert.equal(createHash('sha256').update(bytes.subarray(at, at + f.size)).digest('hex'), f.id);
    at += f.size;
  }
  assert.equal(at, bytes.length, 'no trailing data');
  return manifest;
}

test('.folio: one folder collection, decks in order, hashes match', async () => {
  const { bytes, count, path } = await buildFolio('Operating Systems - Unit 1', decks());
  const m = parse(bytes);
  assert.equal(count, 2);
  assert.equal(m.format, 'folio-web-library');
  assert.equal(m.version, 1);
  assert.equal(Object.keys(m.state.docs).length, m.files.length);
  const unit = m.state.collections[path];
  assert.equal(unit.kind, 'folder');
  assert.deepEqual(unit.entries.map((e) => e.filename), ['01 - lecture1.pdf', '02 - lecture2.pdf']);
  for (const e of unit.entries) assert.equal(m.state.collections[e.path].deckTab, true);
});

// The shared sample: keep test/fixtures/sample.folio identical in Folio's tests.
test('.folio: output matches the committed sample', async () => {
  const { bytes } = await buildFolio('Operating Systems - Unit 1', decks());
  const sample = fixture('sample.folio');
  if (process.env.UPDATE_SAMPLE || !existsSync(sample)) writeFileSync(sample, bytes);
  assert.ok(Buffer.from(bytes).equals(readFileSync(sample)));
});

test('.folio: duplicates are dropped, a single deck is a file, empty input fails', async () => {
  const [one] = decks();
  const { bytes, path } = await buildFolio('Solo', [one, { ...one, name: 'again' }]);
  const m = parse(bytes);
  assert.equal(m.files.length, 1);
  assert.equal(m.state.collections[path].kind, 'file');
  await assert.rejects(buildFolio('Nothing', []), /PDF/);
});
