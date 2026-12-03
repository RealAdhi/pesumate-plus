// Phase 0 runner: downloads in the content script (same origin as the site),
// heavy libraries injected on demand by the service worker (P1).
import { fetchWithRetry, runPool } from '../core/net.js';
import { describeFile } from '../engine/files.js';
import { PmError, errMsg } from '../core/errors.js';
import { sanitizeFilename } from '../core/names.js';

function absolute(url) {
  return url.startsWith('/') ? location.origin + url : url;
}

async function ensureEngine() {
  if (globalThis.PESUmateEngine) return globalThis.PESUmateEngine;
  const r = await chrome.runtime.sendMessage({ type: 'pm:load-engine' });
  if (!r || !r.ok || !globalThis.PESUmateEngine) throw new Error('Could not load the PDF/ZIP engine' + (r && r.error ? ': ' + r.error : ''));
  return globalThis.PESUmateEngine;
}

function save(bytes, name, mime) {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function download(item, signal, onProgress) {
  return fetchWithRetry(absolute(item.url), { signal, credentials: 'same-origin', onProgress });
}

export const runner = {
  outputs: [
    { id: 'pdf', label: 'Merged PDF', default: true },
    { id: 'zip', label: 'ZIP of originals', default: true },
  ],
  async downloadOne(item) {
    const res = await download(item);
    const f = describeFile({ ...item, classIndex: item.classIndex || 0 }, res, new Map());
    if (f.type.kind === 'html') throw new PmError('login', 'Got a web page instead of a file - log in again?');
    save(f.bytes, f.fileName, f.type.mime);
    return { name: f.fileName };
  },
  async exportUnit(job) {
    const { items, signal, onItem, onProgress } = job;
    const engine = ensureEngine();
    const used = new Map();
    let done = 0;
    const results = await runPool(items, 3, async (item) => {
      onItem(item.uuid, 'busy', 'downloading…');
      try {
        const res = await download(item, signal, (got) => onItem(item.uuid, 'busy', Math.round(got / 1024) + ' KB'));
        const f = describeFile(item, res, used);
        if (f.type.kind === 'html') throw new PmError('login', 'got a web page, not a file (session expired?)');
        onItem(item.uuid, 'busy', f.type.ext.toUpperCase() + ' · ready');
        return f;
      } catch (e) {
        onItem(item.uuid, 'bad', errMsg(e));
        throw e;
      } finally {
        done++;
        onProgress((done / items.length) * 80, 'Downloaded ' + done + '/' + items.length);
      }
    }, signal);
    const files = results.filter((r) => r.value).map((r) => r.value);
    const problems = results.filter((r) => r.error).map((r) => r.error);
    if (!files.length) throw new Error('No file could be downloaded' + (problems[0] ? ' (' + errMsg(problems[0]) + ')' : ''));
    onProgress(85, 'Building outputs…');
    const eng = await engine;
    const out = await eng.build(files, { pdf: job.outputs.includes('pdf'), zip: job.outputs.includes('zip') });
    if (signal.aborted) throw new PmError('cancelled', 'Cancelled');
    const merged = new Map(out.report.map((r) => [r.file.uuid, r]));
    for (const f of files) {
      const r = merged.get(f.uuid);
      if (r && r.status === 'merged') onItem(f.uuid, 'ok', r.pages + ' pg merged');
      else if (r) { onItem(f.uuid, 'warn', r.reason); problems.push(r); }
      else onItem(f.uuid, job.outputs.includes('zip') ? 'ok' : 'warn', job.outputs.includes('zip') ? f.type.ext.toUpperCase() + ' in ZIP' : f.type.ext.toUpperCase() + ' not merged');
    }
    const saved = [];
    const base = sanitizeFilename(job.base, 'PESUmate export', 100);
    if (out.pdf) { save(out.pdf.bytes, base + ' - Merged.pdf', 'application/pdf'); saved.push({ name: base + ' - Merged.pdf', size: out.pdf.bytes.byteLength }); }
    if (out.zip) { save(out.zip.bytes, base + ' - Files.zip', 'application/zip'); saved.push({ name: base + ' - Files.zip', size: out.zip.bytes.byteLength }); }
    onProgress(100, 'Saved');
    return { saved, problems };
  },
};
