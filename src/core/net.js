// Polite networking: bounded concurrency, stall/total timeouts, retry with
// backoff, cancellation (B21, P2, P3).
import { PmError } from './errors.js';

export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(abortError());
    const t = setTimeout(done, ms);
    function done() {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }
    function onAbort() {
      clearTimeout(t);
      reject(abortError());
    }
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function abortError() {
  const e = new Error('Cancelled');
  e.name = 'AbortError';
  return e;
}

// Run `fn(item, index)` over `items` with at most `limit` in flight.
// Results keep input order; a rejected item yields {error}.
export async function runPool(items, limit, fn, signal) {
  const results = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      if (signal && signal.aborted) return;
      const i = next++;
      try {
        results[i] = { value: await fn(items[i], i) };
      } catch (error) {
        results[i] = { error };
      }
    }
  }
  const n = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: n }, worker));
  if (signal && signal.aborted) throw abortError();
  return results;
}

function retryable(err) {
  if (!err) return false;
  if (err.name === 'AbortError' && !err.timeout) return false;
  if (err.code === 'timeout' || err.code === 'network') return true;
  if (err.code === 'http') return err.status >= 500 || err.status === 429 || err.status === 408;
  return false;
}

// One GET with a stall timeout (no bytes for `stallMs`) and a total timeout.
async function fetchOnce(url, opts) {
  const { fetchImpl = fetch, signal, stallMs = 30000, totalMs = 300000, onProgress, credentials = 'include', headers } = opts;
  const ctrl = new AbortController();
  let reason = null;
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) throw abortError();
    signal.addEventListener('abort', onAbort, { once: true });
  }
  let stallTimer = null;
  const armStall = () => {
    clearTimeout(stallTimer);
    stallTimer = setTimeout(() => { reason = 'stalled'; ctrl.abort(); }, stallMs);
  };
  const totalTimer = setTimeout(() => { reason = 'too slow'; ctrl.abort(); }, totalMs);
  armStall();
  try {
    let resp;
    try {
      resp = await fetchImpl(url, { credentials, signal: ctrl.signal, headers, redirect: 'follow', cache: 'no-store' });
    } catch (e) {
      if (signal && signal.aborted) throw abortError();
      if (reason) throw new PmError('timeout', 'Timed out (' + reason + ')');
      throw new PmError('network', 'Network error: ' + (e && e.message ? e.message : e));
    }
    if (!resp.ok) throw new PmError('http', 'HTTP ' + resp.status + (resp.statusText ? ' ' + resp.statusText : ''), { status: resp.status });
    const total = Number(resp.headers.get('Content-Length')) || 0;
    const chunks = [];
    let got = 0;
    if (resp.body && resp.body.getReader) {
      const reader = resp.body.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          got += value.byteLength;
          armStall();
          if (onProgress) onProgress(got, total);
        }
      } catch (e) {
        if (signal && signal.aborted) throw abortError();
        if (reason) throw new PmError('timeout', 'Timed out (' + reason + ')');
        throw new PmError('network', 'Network error while reading: ' + (e && e.message ? e.message : e));
      }
    } else {
      const buf = new Uint8Array(await resp.arrayBuffer());
      chunks.push(buf);
      got = buf.byteLength;
      if (onProgress) onProgress(got, total);
    }
    const bytes = new Uint8Array(got);
    let off = 0;
    for (const c of chunks) { bytes.set(c, off); off += c.byteLength; }
    return {
      bytes,
      contentDisposition: resp.headers.get('Content-Disposition') || '',
      contentType: resp.headers.get('Content-Type') || '',
      finalUrl: resp.url || url,
    };
  } finally {
    clearTimeout(stallTimer);
    clearTimeout(totalTimer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export async function fetchWithRetry(url, opts = {}) {
  const { retries = 2, baseDelay = 800, signal, onRetry } = opts;
  let attempt = 0;
  for (;;) {
    try {
      return await fetchOnce(url, opts);
    } catch (e) {
      if (attempt >= retries || !retryable(e) || (signal && signal.aborted)) throw e;
      attempt++;
      const delay = baseDelay * 2 ** (attempt - 1) + Math.floor(Math.random() * 250);
      if (onRetry) onRetry(attempt, e);
      await sleep(delay, signal);
    }
  }
}
