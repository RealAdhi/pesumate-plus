// Discover the files of a unit: read classes from the page, then scan each
// class's content pane (bounded concurrency, retries, cancel; B14, B24, P2).
import { readClasses, classesForUnit, parseScanHtml, scanParams, activeUnit, detectCourseName } from '../core/scrape.js';
import { fetchWithRetry, runPool } from '../core/net.js';
import { PmError } from '../core/errors.js';
import { sniff } from '../core/sniff.js';

const parse = (html) => new DOMParser().parseFromString(html, 'text/html');

function csrf() {
  const m = document.querySelector('meta[name="csrf-token"]');
  return m ? m.getAttribute('content') || '' : '';
}

// Wait until the class links on the page belong to `unitId` (the site swaps
// them via AJAX after the tab's class changes; B01).
export function waitForUnitClasses(unitId, signal, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const check = () => {
      const { subjectId, classes } = readClasses(document);
      const mine = classesForUnit(classes, unitId);
      return mine.length ? { subjectId, classes: mine, confirmed: true } : null;
    };
    const first = check();
    if (first) return resolve(first);
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      obs.disconnect();
      clearTimeout(t);
      resolve(v);
    };
    const obs = new MutationObserver(() => {
      const r = check();
      if (r) finish(r);
    });
    obs.observe(document.body, { childList: true, subtree: true });
    const t = setTimeout(() => {
      // Could not confirm. Use whatever the page shows, flagged as unconfirmed.
      const { subjectId, classes } = readClasses(document);
      finish({ subjectId, classes, confirmed: false });
    }, timeoutMs);
    if (signal) signal.addEventListener('abort', () => finish(null), { once: true });
  });
}

export function pageContext() {
  const unit = activeUnit(document);
  return { unit };
}

// Returns {subjectId, courseName, unit, classes, items, failed, confirmed}
export async function scanUnit({ unit, types, signal, onProgress, concurrency = 3 }) {
  const found = await waitForUnitClasses(unit && unit.id, signal);
  if (!found) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
  const { subjectId, classes, confirmed } = found;
  if (!subjectId || !classes.length) {
    return { subjectId, unit, classes: [], items: [], failed: [], confirmed, courseName: detectCourseName(document, subjectId) };
  }
  const tasks = [];
  classes.forEach((cls, ci) => types.forEach((type) => tasks.push({ cls, ci, type })));
  let done = 0;
  const token = csrf();
  const results = await runPool(tasks, concurrency, async (t) => {
    const url = '/Academy/s/studentProfilePESUAdmin?' + scanParams(subjectId, t.cls.id, t.type);
    try {
      const res = await fetchWithRetry(url, {
        signal, credentials: 'same-origin', stallMs: 20000, totalMs: 45000, retries: 2,
        headers: { 'X-CSRF-Token': token, 'X-Requested-With': 'XMLHttpRequest' },
      });
      const kind = sniff(res.bytes).kind;
      const html = new TextDecoder().decode(res.bytes);
      if (kind === 'html' && /type=["']?password/i.test(html) && !/onclick/i.test(html)) {
        throw new PmError('login', 'Session expired - please log in to PESU Academy again');
      }
      return html;
    } finally {
      done++;
      if (onProgress) onProgress(done, tasks.length, t.cls.name);
    }
  }, signal);

  // Deterministic order: class order, then type order, then document order.
  const seen = new Set();
  const items = [];
  const failed = [];
  results.forEach((r, i) => {
    const t = tasks[i];
    if (r.error) {
      if (r.error.code === 'login') throw r.error;
      failed.push({ classId: t.cls.id, className: t.cls.name, type: t.type, error: r.error });
      return;
    }
    const got = parseScanHtml(r.value, parse, t.cls, seen);
    for (const it of got) items.push({ ...it, classIndex: t.ci, typeId: t.type });
  });
  return { subjectId, unit, classes, items, failed, confirmed, courseName: detectCourseName(document, subjectId) };
}
