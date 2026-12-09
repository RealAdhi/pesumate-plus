// Runner: hands jobs to the extension (service worker -> offscreen document)
// and shows their progress. The page only does what needs the page: reading
// the DOM and, as a fallback, fetching files with the site's own origin.
import { fetchWithRetry } from '../core/net.js';
import { OUTPUTS, FLAGS, KINDS } from '../engine/options.js';

const jobs = new Map(); // jobId -> {resolve, reject, onItem, onProgress}

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function bytesToB64(u8) {
  let s = '';
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

// Relay fallback: fetch in the page origin (cookies + DNR CORS rule) and stream
// the bytes to the offscreen document in 1 MB base64 chunks.
async function relay(reqId, url) {
  const send = (m) => chrome.runtime.sendMessage({ type: 'pm:relay-chunk', reqId, ...m }).catch(() => {});
  try {
    if (!/^\/Academy\//.test(url)) throw new Error('bad url');
    const r = await fetchWithRetry(location.origin + url, { credentials: 'same-origin' });
    const meta = { cd: r.contentDisposition, ct: r.contentType };
    const CH = 1024 * 1024;
    if (!r.bytes.length) return send({ meta, done: true });
    for (let i = 0; i < r.bytes.length; i += CH) {
      await send({ data: bytesToB64(r.bytes.subarray(i, i + CH)), meta: i === 0 ? meta : undefined, done: i + CH >= r.bytes.length });
    }
  } catch (e) {
    send({ error: (e && e.message) || String(e), code: e && e.code });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg) return false;
  if (msg.type === 'pm:relay-fetch') {
    sendResponse({ ok: true });
    relay(msg.reqId, msg.url);
    return false;
  }
  if (msg.type !== 'pm:event') return false;
  const j = jobs.get(msg.jobId);
  if (!j) return false;
  const ev = msg.event;
  if (ev.type === 'item' && j.onItem) j.onItem(ev.uuid, ev.cls, ev.text);
  else if (ev.type === 'progress' && j.onProgress) j.onProgress(ev.pct, ev.text);
  else if (ev.type === 'done') { jobs.delete(msg.jobId); j.resolve(ev.result); }
  else if (ev.type === 'error') {
    jobs.delete(msg.jobId);
    j.reject(Object.assign(new Error(ev.error), { code: ev.code, name: ev.code === 'AbortError' ? 'AbortError' : 'Error' }));
  }
  return false;
});

async function start(message, handlers) {
  const jobId = newId();
  const p = new Promise((resolve, reject) => jobs.set(jobId, { resolve, reject, ...handlers }));
  let r;
  try {
    r = await chrome.runtime.sendMessage({ ...message, jobId });
  } catch (e) {
    r = { ok: false, error: e && e.message };
  }
  if (!r || !r.ok) {
    jobs.delete(jobId);
    throw new Error('Could not start: ' + ((r && r.error) || 'extension not responding - reload the page'));
  }
  return { jobId, promise: p };
}

const pick = (it) => ({ uuid: it.uuid, url: it.url, title: it.title, className: it.className, classIndex: it.classIndex, kind: it.kind, typeId: it.typeId });

export const runner = {
  outputs: OUTPUTS,
  flags: FLAGS,
  kinds: KINDS,
  async downloadOne(item, dark) {
    const { promise } = await start({ type: 'pm:download-one', item: pick(item), dark }, {});
    return promise;
  },
  async exportUnit(job) {
    const { jobId, promise } = await start(
      {
        type: 'pm:export',
        job: { base: job.base, courseName: job.courseName, unitName: job.unitName, items: job.items.map(pick), outputs: job.outputs, sets: job.sets, flags: job.flags, openFolio: job.openFolio },
      },
      { onItem: job.onItem, onProgress: job.onProgress },
    );
    const onAbort = () => chrome.runtime.sendMessage({ type: 'pm:cancel', jobId }).catch(() => {});
    job.signal.addEventListener('abort', onAbort, { once: true });
    try {
      return await promise;
    } finally {
      job.signal.removeEventListener('abort', onAbort);
    }
  },
};
