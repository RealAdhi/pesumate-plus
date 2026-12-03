import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchWithRetry, runPool } from '../src/core/net.js';

function resp(status, body = 'ok', headers = {}) {
  return new Response(status === 204 ? null : body, { status, headers });
}

test('retries 5xx with backoff, then succeeds', async () => {
  let n = 0;
  const fetchImpl = async () => (++n < 3 ? resp(503) : resp(200, 'hello', { 'Content-Disposition': 'attachment; filename=x.pdf' }));
  const retries = [];
  const r = await fetchWithRetry('http://x', { fetchImpl, baseDelay: 5, onRetry: (a) => retries.push(a) });
  assert.equal(new TextDecoder().decode(r.bytes), 'hello');
  assert.equal(r.contentDisposition, 'attachment; filename=x.pdf');
  assert.deepEqual(retries, [1, 2]);
});

test('does not retry 403', async () => {
  let n = 0;
  await assert.rejects(fetchWithRetry('http://x', { fetchImpl: async () => { n++; return resp(403); }, baseDelay: 1 }), /HTTP 403/);
  assert.equal(n, 1);
});

test('stall timeout aborts and retries', async () => {
  let n = 0;
  const fetchImpl = (url, { signal }) => {
    n++;
    if (n === 1) return new Promise((_, rej) => signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
    return Promise.resolve(resp(200, 'late'));
  };
  const r = await fetchWithRetry('http://x', { fetchImpl, stallMs: 30, baseDelay: 1 });
  assert.equal(new TextDecoder().decode(r.bytes), 'late');
  assert.equal(n, 2);
});

test('user cancel is not retried', async () => {
  const ctrl = new AbortController();
  const fetchImpl = (url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
  const p = fetchWithRetry('http://x', { fetchImpl, signal: ctrl.signal, baseDelay: 1 });
  setTimeout(() => ctrl.abort(), 10);
  await assert.rejects(p, (e) => e.name === 'AbortError');
});

test('runPool bounds concurrency and keeps order', async () => {
  let inFlight = 0;
  let max = 0;
  const res = await runPool([5, 1, 4, 2, 3, 0], 3, async (x) => {
    inFlight++;
    max = Math.max(max, inFlight);
    await new Promise((r) => setTimeout(r, x * 3));
    inFlight--;
    if (x === 4) throw new Error('four');
    return x * 10;
  });
  assert.equal(max, 3);
  assert.deepEqual(res.map((r) => r.value ?? r.error.message), [50, 10, 'four', 20, 30, 0]);
});
