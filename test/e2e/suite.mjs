import { execFileSync } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { step, shots, assert, PDFDocument, unzipSync, readFileSync, join, COURSE_URL, waitStatus } from './run.mjs';

const UNIT1_FILES = 8;
const BASE = 'UE24CS252B Operating Systems - Unit 1';
const $ = (page, sel) => page.locator('#pesumate-root ' + sel);

// Playwright renames downloads to GUIDs; record the names the extension asked for.
async function hookDownloads(sw) {
  await sw.evaluate(() => {
    if (self.__pmHooked) return;
    self.__pmHooked = true;
    self.__pmReq = [];
    const orig = chrome.downloads.download.bind(chrome.downloads);
    chrome.downloads.download = async (o) => {
      const id = await orig(o);
      self.__pmReq.push({ id, filename: o.filename });
      return id;
    };
  });
}
async function takeDownloads(sw, n, timeout = 40000) {
  const t = Date.now();
  for (;;) {
    const got = await sw.evaluate(async () => {
      const out = [];
      for (const r of self.__pmReq) {
        const [d] = await chrome.downloads.search({ id: r.id });
        out.push({ requested: r.filename, path: d && d.filename, state: d && d.state });
      }
      return out;
    });
    if (got.length >= n && got.every((d) => d.state === 'complete')) {
      await sw.evaluate(() => { self.__pmReq = []; });
      return got;
    }
    if (Date.now() - t > timeout) throw new Error('downloads: ' + JSON.stringify(got));
    await new Promise((r) => setTimeout(r, 150));
  }
}
const bytes = (d) => new Uint8Array(readFileSync(d.path));

async function check(page, label, on) {
  const cb = page.getByRole('checkbox', { name: label, exact: true });
  if ((await cb.isChecked()) !== on) await cb.click();
}

export default async function suite({ page, srv, sw, consoleErrors }) {
  await hookDownloads(sw);
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

  await step('non-course page: no tab, no offscreen document, no heavy code', async () => {
    await page.goto('https://www.pesuacademy.com/Academy/s/dashboard');
    await page.waitForTimeout(800);
    assert.equal(await page.locator('#pesu-dl-tab-btn').count(), 0);
    assert.equal(await sw.evaluate(() => chrome.offscreen.hasDocument()), false);
  });

  await step('course page: tab injected, panel lists Unit 1 in page order', async () => {
    await page.goto(COURSE_URL);
    await page.locator('#pesu-dl-tab-btn a').click();
    await waitStatus(page, /^Ready/);
    assert.equal(await $(page, '.item').count(), UNIT1_FILES);
    const titles = await $(page, '.item .t').allInnerTexts();
    assert.deepEqual(titles.slice(0, 3), ['Scheduling slides', 'Assignment 1', 'Memory management deck']);
    assert.equal(await $(page, 'input[aria-label="Output name"]').inputValue(), BASE);
    assert.equal(await $(page, 'fieldset').nth(1).locator('input').count(), 7, '5 outputs + 2 options');
    const scans = srv.log.filter((l) => l.path === '/Academy/s/studentProfilePESUAdmin');
    assert.equal(scans.length, 3);
    assert.ok(scans.every((l) => l.csrf === 'fixture-csrf-token' && l.hasSession));
    assert.equal(await sw.evaluate(() => chrome.offscreen.hasDocument()), false, 'nothing heavy before an export');
  });

  let outs = null;
  await step('export all formats: PDF, ZIP, MD, TXT, DOCX via chrome.downloads', async () => {
    for (const l of ['Merged PDF', 'ZIP of originals', 'Markdown', 'Text', 'Word (DOCX)']) await check(page, l, true);
    if (shots) await page.screenshot({ path: join(shots, 'p1-panel.png') });
    const t0 = Date.now();
    await $(page, '.primary').click();
    await waitStatus(page, /^Done/, 60000);
    console.log('    export took ' + (Date.now() - t0) + ' ms');
    outs = await takeDownloads(sw, 5);
    const names = outs.map((d) => d.requested).sort();
    assert.deepEqual(names, [
      `PESUmate/${BASE}/${BASE} - Files.zip`,
      `PESUmate/${BASE}/${BASE} - Merged.pdf`,
      `PESUmate/${BASE}/${BASE}.docx`,
      `PESUmate/${BASE}/${BASE}.md`,
      `PESUmate/${BASE}/${BASE}.txt`,
    ]);
    assert.ok(srv.flakyHits.get('aa11aa11-0000-4000-8000-000000000005') >= 2, 'flaky file retried');
    const dl = srv.log.filter((l) => /referenceMeterials/.test(l.path));
    assert.ok(dl.every((l) => l.hasSession && l.site === 'none'), 'files fetched by the extension with the session cookie');
    assert.equal(await $(page, '.primary').isDisabled(), false, 'button re-enabled');
    const states = await $(page, '.item .s').allInnerTexts();
    assert.equal(states[0], '3 pg merged');
    assert.match(states[2], /PPTX · 5 slides · simplified/);
    assert.match(states[6], /in ZIP only/);
    if (shots) await page.screenshot({ path: join(shots, 'p1-done.png') });
  });

  const out = (suffix) => outs.find((d) => d.requested.endsWith(suffix));

  await step('merged PDF: contents page, bookmarks, simplified slides', async () => {
    const b = bytes(out(' - Merged.pdf'));
    const pdf = await PDFDocument.load(b);
    assert.ok(pdf.getPageCount() >= 17);
    const task = pdfjs.getDocument({ data: b.slice(), verbosity: 0 });
    const doc = await task.promise;
    const outline = await doc.getOutline();
    assert.equal(outline.length, 4);
    assert.equal(outline[1].items.length, 3);
    const p1 = (await (await doc.getPage(1)).getTextContent()).items.map((i) => i.str).join(' ');
    assert.match(p1, /Contents/);
    await task.destroy();
    if (shots) {
      const dir = mkdtempSync(join(tmpdir(), 'pm-pdf-'));
      const f = join(dir, 'm.pdf');
      writeFileSync(f, b);
      try {
        execFileSync('python3', ['-c', `
import pypdfium2 as p, sys
from PIL import Image
d=p.PdfDocument(sys.argv[1]); idx=[0,6,7,8,10,15]
ims=[d[i].render(scale=1.4).to_pil() for i in idx if i < len(d)]
h=max(i.height for i in ims); w=sum(i.width for i in ims[:3])+40
out=Image.new('RGB',(w,h*2+20),'white'); x=0;y=0
for n,i in enumerate(ims):
    if n==3: x=0;y=h+20
    out.paste(i,(x,y)); x+=i.width+20
out.save(sys.argv[2])`, f, join(shots, 'p1-merged-pdf.png')]);
      } catch (e) { console.log('    (pdf render skipped: ' + e.message.split('\n')[0] + ')'); }
    }
  });

  await step('ZIP / Markdown / text / DOCX contents', async () => {
    const zip = unzipSync(bytes(out(' - Files.zip')));
    assert.equal(Object.keys(zip).length, 9);
    assert.ok(zip["01 - Process Scheduling/Memory Management – Prof's deck.pptx"]);
    const md = new TextDecoder().decode(bytes(out('.md')));
    assert.match(md, /^#### Slide 2: Paging$/m);
    assert.match(md, /^ {2}- Page size is a power of 2$/m);
    assert.match(md, /^> \*\*Speaker notes:\*\*/m);
    const txt = new TextDecoder().decode(bytes(out('.txt')));
    assert.match(txt, /\[Slide 4: Comparison: Paging vs Segmentation\]\nAspect \| Paging \| Segmentation/);
    const docxPath = out('.docx').path;
    const r = execFileSync('python3', ['-c', 'import docx,sys; d=docx.Document(sys.argv[1]); print(sum(1 for p in d.paragraphs if p.style.name.startswith("Heading"))); print(len(d.tables)); print(len(d.inline_shapes))', docxPath]).toString().trim().split('\n').map(Number);
    assert.ok(r[0] >= 20, 'headings: ' + r[0]);
    assert.ok(r[1] >= 2, 'tables');
    assert.ok(r[2] >= 2, 'images');
    if (shots) writeFileSync(join(shots, 'p1-sample.md'), md);
  });

  await step('unit switch with panel open shows the new unit (B01)', async () => {
    await page.locator('#courselistunit a', { hasText: 'Unit 2' }).click();
    await waitStatus(page, /^Ready/);
    assert.equal(await $(page, '.item').count(), 1);
    assert.equal(await $(page, '.item .t').innerText(), 'FS slides');
  });

  await step('cancel a running export (slow file)', async () => {
    await $(page, '.primary').click();
    await page.waitForTimeout(900);
    await $(page, '.secondary').click();
    await waitStatus(page, /^Cancelled/, 10000);
    assert.equal(await $(page, '.primary').isDisabled(), false);
    await sw.evaluate(() => { self.__pmReq = []; });
  });

  await step('back to Unit 1 uses the cache; single-file download (B10)', async () => {
    await page.locator('#courselistunit a', { hasText: 'Unit 1' }).click();
    await waitStatus(page, /cached/);
    await $(page, '.item').nth(1).locator('.dl').click();
    const [d] = await takeDownloads(sw, 1);
    assert.equal(d.requested, 'PESUmate/Assignment 1.docx');
    assert.equal(bytes(d)[0], 0x50);
  });

  await step('fallback: site refuses extension requests -> page relay', async () => {
    srv.options.rejectExtension = true;
    for (const l of ['ZIP of originals', 'Markdown', 'Text', 'Word (DOCX)']) await check(page, l, false);
    await $(page, '.primary').click();
    await waitStatus(page, /^Done/, 60000);
    const [d] = await takeDownloads(sw, 1);
    const pdf = await PDFDocument.load(bytes(d));
    assert.ok(pdf.getPageCount() >= 17);
    assert.match(await $(page, '.summary').innerText(), /fetched through the page/);
    srv.options.rejectExtension = false;
  });

  await step('session expired: clear message, no output', async () => {
    srv.options.loggedOut = true;
    await $(page, '.primary').click();
    await waitStatus(page, /^Export failed/, 60000);
    assert.match(await $(page, '.status').innerText(), /web page instead of the file|log in/i);
    srv.options.loggedOut = false;
  });

  await step('no console errors from the extension', async () => {
    assert.deepEqual(consoleErrors.filter((e) => /pesumate/i.test(e)), []);
  });
}
