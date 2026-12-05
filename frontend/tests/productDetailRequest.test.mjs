import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withDetailDeadline } from '../dist-tests/features/products/productDetailRequest.js';

test('foreground detail succeeds or preserves the original error without retry', async () => {
  const lifetime = new AbortController();
  let calls = 0;
  assert.equal(await withDetailDeadline(async () => { calls++; return 'product'; }, lifetime.signal), 'product');
  const failure = new Error('Request failed (404)');
  await assert.rejects(withDetailDeadline(async () => { calls++; throw failure; }, lifetime.signal), err => err === failure);
  assert.equal(calls, 2);
});

test('a hung detail request terminates at the UI deadline, aborts transport and ignores late success', async () => {
  let signal, complete, calls = 0;
  const result = withDetailDeadline(s => { calls++; signal = s; return new Promise(resolve => { complete = resolve; }); }, new AbortController().signal, 20);
  await assert.rejects(result, /timed out/);
  assert.equal(signal.aborted, true);
  complete('late');
  assert.equal(calls, 1);
});

test('leaving the route cancels its request and an already cancelled route sends nothing', async () => {
  const lifetime = new AbortController();
  let signal, calls = 0;
  const result = withDetailDeadline(s => { signal = s; calls++; return new Promise(() => {}); }, lifetime.signal);
  await Promise.resolve();
  lifetime.abort();
  await assert.rejects(result, /cancelled/);
  assert.equal(signal.aborted, true);
  await assert.rejects(withDetailDeadline(async () => { calls++; }, lifetime.signal), /cancelled/);
  assert.equal(calls, 1);
});
