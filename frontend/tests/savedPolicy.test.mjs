import test from 'node:test';
import assert from 'node:assert/strict';
import { editSaved, expired, previewSaved, SAVED_MAX_AGE } from '../dist-tests/features/saved/savedPolicy.js';
const base = { version: 0, product_ids: ['monitor'], names: { monitor: 'Monitor' } };
const first = () => editSaved(null, 1, 0, { product_id: 'laptop', saved: true }, 'operation-1', 1000);
test('durable saved edits are absolute and coalesced without private snapshots', () => {
  const draft = first();
  const next = editSaved(draft, 1, 0, { product_id: 'laptop', saved: false }, 'operation-2', 1100);
  assert.equal(next.operation_id, draft.operation_id);
  assert.equal(next.revision, 2);
  assert.deepEqual(previewSaved(base, next), ['monitor']);
  assert.deepEqual(Object.keys(next).sort(), ['createdAt','customer_id','edits','operation_id','phase','revision','version']);
  assert.deepEqual(previewSaved(base, draft), ['laptop','monitor']);
});
test('reject stale, cross-account and frozen edits', () => {
  const draft = first();
  for (const [d,id,v,now] of [[draft,2,0,1100],[draft,1,1,1100],[{...draft,phase:'frozen'},1,0,1100],[draft,1,0,1000+SAVED_MAX_AGE]]) {
    assert.throws(() => editSaved(d,id,v,{product_id:'monitor',saved:false},'unused',now));
  }
  assert.deepEqual(previewSaved({...base, version:1},draft), ['monitor']);
  assert.equal(expired(draft,999),true);
});
