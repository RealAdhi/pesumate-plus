// End-to-end: load dist/ unpacked in Chromium, open the offline course page,
// drive the panel, check the files that get saved.
// Run: npm run e2e   (SHOTS=<dir> to save screenshots, HEADED=1 to watch)
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { unzipSync } from 'fflate';
import { startServer } from './server.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = join(root, 'dist');
const shots = process.env.SHOTS || '';
if (shots) mkdirSync(shots, { recursive: true });

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    const g = execSync('npm root -g').toString().trim();
    return import(pathToFileURL(join(g, 'playwright', 'index.mjs')).href);
  }
}

const results = [];
async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t });
    console.log('  ✓ ' + name + ' (' + (Date.now() - t) + ' ms)');
  } catch (e) {
    results.push({ name, ok: false, err: e });
    console.log('  ✗ ' + name + '\n    ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n    '));
  }
}

export async function setup() {
  const { chromium } = await loadPlaywright();
  const srv = await startServer();
  const profile = mkdtempSync(join(tmpdir(), 'pm-profile-'));
  const downloads = mkdtempSync(join(tmpdir(), 'pm-dl-'));
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: !process.env.HEADED,
    channel: 'chromium',
    deviceScaleFactor: 2,
    viewport: { width: 1280, height: 860 },
    ignoreHTTPSErrors: true,
    acceptDownloads: true,
    downloadsPath: downloads,
    args: [
      `--disable-extensions-except=${dist}`,
      `--load-extension=${dist}`,
      `--host-resolver-rules=MAP www.pesuacademy.com 127.0.0.1:${srv.port},MAP files.pesuacademy.com 127.0.0.1:${srv.port}`,
      '--ignore-certificate-errors',
      '--no-proxy-server',
    ],
  });
  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 10000 });
  return { ctx, srv, sw, downloads, profile };
}

export const COURSE_URL = 'https://www.pesuacademy.com/Academy/s/studentProfilePESU';
export const panel = (page) => page.locator('#pesumate-root .panel');
export const statusText = (page) => page.locator('#pesumate-root .status').innerText();

export async function waitStatus(page, re, timeout = 20000) {
  await page.waitForFunction((src) => {
    const host = document.querySelector('#pesumate-root');
    const s = host && host.shadowRoot && host.shadowRoot.querySelector('.status');
    return s && new RegExp(src).test(s.textContent);
  }, re.source, { timeout });
}

export function summarize() {
  const bad = results.filter((r) => !r.ok);
  console.log(`\n${results.length - bad.length}/${results.length} e2e steps passed`);
  return bad.length === 0;
}

export { step, results, shots, assert, PDFDocument, unzipSync, readFileSync, readdirSync, existsSync, statSync, join };

async function main() {
  const env = await setup();
  const { ctx, srv } = env;
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  const suite = await import('./suite.mjs');
  try {
    await suite.default({ ...env, page, consoleErrors });
  } finally {
    await ctx.close();
    srv.server.close();
  }
  const ok = summarize();
  process.exit(ok ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
