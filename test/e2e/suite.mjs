import { step, shots, assert, PDFDocument, unzipSync, join, COURSE_URL, panel, waitStatus, statusText } from './run.mjs';

const UNIT1_FILES = 8;

export default async function suite({ page, srv, consoleErrors }) {
  const downloads = [];
  page.on('download', (d) => downloads.push(d));
  const waitDownloads = async (n, timeout = 30000) => {
    const t = Date.now();
    while (downloads.length < n) {
      if (Date.now() - t > timeout) throw new Error('expected ' + n + ' downloads, got ' + downloads.length);
      await page.waitForTimeout(100);
    }
  };
  const bytesOf = async (d) => {
    const p = await d.path();
    const { readFileSync } = await import('node:fs');
    return new Uint8Array(readFileSync(p));
  };

  await step('non-course page: no tab, no errors', async () => {
    await page.goto('https://www.pesuacademy.com/Academy/s/dashboard');
    await page.waitForTimeout(800);
    assert.equal(await page.locator('#pesu-dl-tab-btn').count(), 0);
  });

  await step('course page: tab injected, panel lists Unit 1 files', async () => {
    await page.goto(COURSE_URL);
    await page.locator('#pesu-dl-tab-btn a').click();
    await waitStatus(page, /^Ready/);
    assert.equal(await page.locator('#pesumate-root .item').count(), UNIT1_FILES);
    const titles = await page.locator('#pesumate-root .item .t').allInnerTexts();
    assert.equal(titles[0], 'Scheduling slides');
    assert.equal(titles[5], 'Deadlocks (3)');
    assert.equal(await page.locator('#pesumate-root input[aria-label="Output name"]').inputValue(), 'UE24CS252B Operating Systems - Unit 1');
    const scans = srv.log.filter((l) => l.path === '/Academy/s/studentProfilePESUAdmin');
    assert.equal(scans.length, 3, 'one scan per class');
    assert.ok(scans.every((l) => l.csrf === 'fixture-csrf-token' && l.hasSession));
    if (shots) await page.screenshot({ path: join(shots, 'p0-panel.png') });
  });

  await step('export: merged PDF + ZIP saved, every file accounted for', async () => {
    downloads.length = 0;
    await page.locator('#pesumate-root .primary').click();
    await waitStatus(page, /^Done/, 40000);
    await waitDownloads(2);
    const names = downloads.map((d) => d.suggestedFilename()).sort();
    assert.deepEqual(names, ['UE24CS252B Operating Systems - Unit 1 - Files.zip', 'UE24CS252B Operating Systems - Unit 1 - Merged.pdf']);
    const pdf = await PDFDocument.load(await bytesOf(downloads.find((d) => d.suggestedFilename().endsWith('.pdf'))));
    assert.equal(pdf.getPageCount(), 5, 'lecture1 (3) + lecture2 (2); encrypted one skipped');
    const zip = unzipSync(await bytesOf(downloads.find((d) => d.suggestedFilename().endsWith('.zip'))));
    const paths = Object.keys(zip).sort();
    assert.deepEqual(paths, [
      '01 - Process Scheduling/Assignment 1.docx',
      '01 - Process Scheduling/Lecture 1 - Scheduling.pdf',
      "01 - Process Scheduling/Memory Management – Prof's deck.pptx",
      '02 - Deadlocks/Deadlocks (3).pptx',
      '02 - Deadlocks/Deadlocks.pdf',
      '02 - Deadlocks/protected.pdf',
      '03 - Extras – संसाधन/Diagram.png',
      '03 - Extras – संसाधन/old deck.ppt',
    ]);
    assert.ok(srv.flakyHits.get('aa11aa11-0000-4000-8000-000000000005') >= 2, 'flaky file was retried');
    assert.equal(await page.locator('#pesumate-root .primary').isDisabled(), false, 'button re-enabled (B06)');
    if (shots) await page.screenshot({ path: join(shots, 'p0-done.png') });
  });

  await step('unit switch with panel open shows the new unit (B01)', async () => {
    await page.locator('#courselistunit a', { hasText: 'Unit 2' }).click();
    await waitStatus(page, /^Ready/);
    assert.equal(await page.locator('#pesumate-root .item').count(), 1);
    assert.equal(await page.locator('#pesumate-root .item .t').innerText(), 'FS slides');
    assert.match(await page.locator('#pesumate-root .title').innerText(), /Unit 2/);
  });

  await step('cancel a running export', async () => {
    await page.locator('#pesumate-root .primary').click();
    await page.waitForTimeout(700);
    await page.locator('#pesumate-root .secondary').click();
    await waitStatus(page, /^Cancelled/);
    assert.equal(await page.locator('#pesumate-root .primary').isDisabled(), false);
  });

  await step('back to Unit 1 uses the cache', async () => {
    await page.locator('#courselistunit a', { hasText: 'Unit 1' }).click();
    await waitStatus(page, /cached/);
    assert.equal(await page.locator('#pesumate-root .item').count(), UNIT1_FILES);
  });

  await step('single-file download gets the right extension (B10)', async () => {
    downloads.length = 0;
    await page.locator('#pesumate-root .item').nth(1).locator('.dl').click();
    await waitDownloads(1);
    assert.equal(downloads[0].suggestedFilename(), 'Assignment 1.docx');
  });

  await step('no console errors from the extension', async () => {
    const mine = consoleErrors.filter((e) => /pesumate/i.test(e));
    assert.deepEqual(mine, []);
  });
  void statusText; void panel;
}
