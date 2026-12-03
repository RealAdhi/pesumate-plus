import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseContentDisposition, sanitizeFilename, withExt, uniqueName, outputBase } from '../src/core/names.js';
import { sniff, isEncryptedPdf, looksLikeLoginPage } from '../src/core/sniff.js';

const fx = (n) => new Uint8Array(readFileSync(new URL('./fixtures/files/' + n, import.meta.url)));

test('Content-Disposition (B07, B11)', () => {
  assert.equal(parseContentDisposition('attachment; filename="Prof\'s notes.pdf"'), "Prof's notes.pdf");
  assert.equal(parseContentDisposition("attachment; filename*=UTF-8''Prof%27s%20notes%20%E2%80%93%201.pdf"), "Prof's notes – 1.pdf");
  assert.equal(parseContentDisposition('attachment; filename="a.pdf"; filename*=UTF-8\'\'b%20c.pdf'), 'b c.pdf');
  assert.equal(parseContentDisposition('attachment; filename=plain.pptx'), 'plain.pptx');
  assert.equal(parseContentDisposition('attachment; filename="bad%E0%A4%A.pdf"'), 'bad%E0%A4%A.pdf');
  assert.equal(parseContentDisposition('attachment; filename="q\\"uote.pdf"'), 'q"uote.pdf');
  assert.equal(parseContentDisposition(''), '');
});

test('sanitize keeps Unicode, strips illegal chars (B12)', () => {
  assert.equal(sanitizeFilename('Unit 1: Intro/Basics?'), 'Unit 1_ Intro_Basics_');
  assert.equal(sanitizeFilename('संसाधन notes'), 'संसाधन notes');
  assert.equal(sanitizeFilename('  ..  '), 'file');
  assert.equal(sanitizeFilename('CON'), '_CON');
  assert.ok(sanitizeFilename('x'.repeat(300) + '.pdf').endsWith('.pdf'));
  assert.ok(sanitizeFilename('x'.repeat(300) + '.pdf').length <= 120);
  assert.equal(outputBase('UE24CS252B OS', 'Unit 1'), 'UE24CS252B OS - Unit 1');
});

test('extensions from bytes (B09, B10)', () => {
  assert.equal(withExt('Intro to OS', 'pdf'), 'Intro to OS.pdf');
  assert.equal(withExt('Assignment.pptx', 'docx'), 'Assignment.docx');
  assert.equal(withExt('v1.2 notes', 'pdf'), 'v1.2 notes.pdf');
  assert.equal(withExt('a.PDF', 'pdf'), 'a.PDF');
  const used = new Set();
  assert.equal(uniqueName('a.pdf', used), 'a.pdf');
  assert.equal(uniqueName('A.pdf', used), 'A (1).pdf');
});

test('sniff fixture files', () => {
  assert.equal(sniff(fx('lecture1.pdf')).kind, 'pdf');
  assert.deepEqual([sniff(fx('memory.pptx')).kind, sniff(fx('memory.pptx')).ext], ['pptx', 'pptx']);
  assert.equal(sniff(fx('assignment.docx')).ext, 'docx');
  assert.deepEqual([sniff(fx('legacy.ppt')).kind, sniff(fx('legacy.ppt')).ext], ['ole', 'ppt']);
  assert.equal(sniff(fx('diagram.png')).ext, 'png');
  assert.equal(sniff(new TextEncoder().encode('<!DOCTYPE html><html><form><input type="password">')).kind, 'html');
  assert.equal(sniff(new TextEncoder().encode('hello'), 'readme.txt').ext, 'txt');
  assert.ok(looksLikeLoginPage(new TextEncoder().encode('<form><input type="password" name="j_password">')));
});

test('encrypted PDF detection (B08)', () => {
  assert.equal(isEncryptedPdf(fx('protected.pdf')), true);
  assert.equal(isEncryptedPdf(fx('lecture1.pdf')), false);
});
