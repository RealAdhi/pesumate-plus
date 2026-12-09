// Scraper tests against fixture markup (rule 9 in CLAUDE.md: keep these in sync with src/core/scrape.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DOMParser } from 'linkedom';
import {
  CLASS_RE, SLIDE_RE, readUnitTabs, activeUnit, readClasses, classesForUnit, parseScanHtml, scanParams, detectCourseName,
} from '../src/core/scrape.js';
import { renderCoursePage, renderScanPane, UNITS, SUBJECT, COURSE_TITLE } from './fixtures/site.mjs';

const parse = (html) => new DOMParser().parseFromString(`<!DOCTYPE html><html><body>${html}</body></html>`, 'text/html');
const parsePage = (html) => new DOMParser().parseFromString(html, 'text/html');

test('real onclick strings: subject id is the 2nd arg, unit id the 3rd', () => {
  const m = "handleclasscoursecontentunit('3f0ce449-ec4d-449a-a113-f9233218bbb5','22902','69624','1',10,event)".match(CLASS_RE);
  assert.equal(m[1], '3f0ce449-ec4d-449a-a113-f9233218bbb5');
  assert.equal(m[2], '22902');
  assert.equal(m[3], '69624');
  assert.equal(m[4], '1');
});

test('slide onclick: #view fragment is stripped by the parser', () => {
  const oc = "loadIframe('/Academy/a/referenceMeterials/downloadslidecoursedoc/3ed71b6a-5ca5-424d-a549-570b1f08fe97#view=FitH&toolbar=0','3ed71b6a-5ca5-424d-a549-570b1f08fe97')";
  assert.ok(SLIDE_RE.test(oc));
  const items = parseScanHtml(`<a onclick="${oc}">Deck</a>`, parse, { id: 'c', name: 'C' });
  assert.equal(items[0].url, '/Academy/a/referenceMeterials/downloadslidecoursedoc/3ed71b6a-5ca5-424d-a549-570b1f08fe97');
  assert.equal(items[0].uuid, '3ed71b6a-5ca5-424d-a549-570b1f08fe97');
});

test('course page: tabs, active unit, classes deduped and tagged with unit', () => {
  const doc = parsePage(renderCoursePage('69624'));
  const tabs = readUnitTabs(doc);
  assert.deepEqual(tabs.map((t) => [t.id, t.name, t.active]), [['69624', 'Unit 1', true], ['69625', 'Unit 2', false]]);
  assert.deepEqual(activeUnit(doc), { id: '69624', name: 'Unit 1' });
  const { subjectId, classes } = readClasses(doc);
  assert.equal(subjectId, SUBJECT);
  assert.equal(classes.length, 3, '4 links per class collapse to one');
  assert.equal(classes[0].name, 'Process Scheduling');
  assert.ok(classes.every((c) => c.unitId === '69624'));
  assert.equal(detectCourseName(doc, subjectId), COURSE_TITLE);
});

test('B01: stale class list (previous unit) is not accepted for the new unit', () => {
  // Tab already switched to Unit 2, class list still shows Unit 1.
  const html = renderCoursePage('69624').replace('<li class="active">', '<li class="">').replace(
    `<li class=""><a href="javascript:void(0)" onclick="handleclassUnit('69625')">`,
    `<li class="active"><a href="javascript:void(0)" onclick="handleclassUnit('69625')">`);
  const doc = parsePage(html);
  assert.equal(activeUnit(doc).id, '69625');
  assert.equal(classesForUnit(readClasses(doc).classes, '69625').length, 0);
});

test('our own tab is ignored when reading the active unit', () => {
  const doc = parsePage(renderCoursePage('69624').replace('</ul>', '<li id="pesu-dl-tab-btn" class="active pm-open"><a>PESUmate</a></li></ul>'));
  assert.equal(readUnitTabs(doc).length, 2);
  assert.equal(activeUnit(doc).name, 'Unit 1');
});

test('scan pane: document order (B17), dedup across link forms (B16), title fallback', () => {
  const c1 = UNITS[0].classes[0];
  const items = parseScanHtml(renderScanPane(c1.id), parse, { id: c1.id, name: c1.name });
  assert.deepEqual(items.map((i) => i.uuid), c1.files.map((f) => f.uuid));
  assert.deepEqual(items.map((i) => i.kind), ['slide', 'doc', 'doc']);
  assert.equal(items[1].url, '/Academy/s/referenceMeterials/downloadcoursedoc/' + c1.files[1].uuid);
  const c2 = UNITS[0].classes[1];
  const items2 = parseScanHtml(renderScanPane(c2.id), parse, { id: c2.id, name: c2.name });
  assert.equal(items2[2].title, 'Deadlocks (3)', 'empty link text falls back to class name + index');
});

test('dedup is shared across classes via the seen set', () => {
  const seen = new Set();
  const c1 = UNITS[0].classes[0];
  const a = parseScanHtml(renderScanPane(c1.id), parse, c1, seen);
  const b = parseScanHtml(renderScanPane(c1.id), parse, c1, seen);
  assert.equal(a.length, 3);
  assert.equal(b.length, 0);
});

test('B23: scan HTML is parsed inertly (no handlers run)', () => {
  globalThis.__pwned = 0;
  parseScanHtml(renderScanPane(UNITS[0].classes[0].id), parse, null);
  assert.equal(globalThis.__pwned, 0);
});

test('scan params use the class UUID as unitid and the given type id', () => {
  const q = new URLSearchParams(scanParams('22902', 'abc', '3'));
  assert.equal(q.get('controllerMode'), '6403');
  assert.equal(q.get('actionType'), '60');
  assert.equal(q.get('selectedData'), '22902');
  assert.equal(q.get('id'), '3');
  assert.equal(q.get('unitid'), 'abc');
});

test('no admin endpoints in shipped code', () => {
  for (const f of ['src/core/scrape.js', 'src/content/scan.js']) {
    const code = readFileSync(new URL('../' + f, import.meta.url), 'utf8').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    assert.ok(!code.includes('/Academy/a/i/'), f + ' must not call /Academy/a/i/* (admin, 403 for students)');
  }
});

test('live row markup: class name is the first cell, course name comes from the breadcrumb', async () => {
  const { parseHTML } = await import('linkedom');
  const { readClasses, detectCourseName } = await import('../src/core/scrape.js');
  const { outputBase } = await import('../src/core/names.js');
  const call = "handleclasscoursecontentunit('u-1','22902','69624','1',2,event)";
  const { document } = parseHTML(`<html><body><div class="cmc_breadcrum"><a>My Courses</a> UE24CS341A : Software Engineering</div>
    <div id="CourseContentId"><table><tbody><tr onclick="${call}"><td onclick="${call}"><div>Introduction</div></td><td>35</td><td>2</td></tr></tbody></table></div></body></html>`);
  assert.equal(readClasses(document).classes[0].name, 'Introduction');
  const course = detectCourseName(document, '22902');
  assert.equal(course, 'UE24CS341A : Software Engineering');
  assert.equal(outputBase(course, 'Unit 1: Introduction to Software Engineering'), 'Software Engineering - Unit 1');
});
