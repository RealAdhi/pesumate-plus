import { test } from 'node:test';
import assert from 'node:assert/strict';
import { errMsg } from '../src/core/errors.js';

test('errMsg reads jqXHR-like objects and errors', () => {
  assert.equal(errMsg({ readyState: 4, status: 403, statusText: 'Forbidden' }), 'HTTP 403 Forbidden');
  assert.match(errMsg({ status: 0, statusText: 'error' }), /^Network error/);
  assert.equal(errMsg(new Error('boom')), 'boom');
  assert.equal(errMsg('plain string'), 'plain string');
  assert.equal(errMsg(null), 'Unknown error');
  assert.equal(errMsg(undefined), 'Unknown error');
  assert.equal(errMsg({ statusText: 'timeout' }), 'timeout');
  assert.equal(errMsg(Object.assign(new Error('x'), { name: 'AbortError' })), 'Cancelled');
});
