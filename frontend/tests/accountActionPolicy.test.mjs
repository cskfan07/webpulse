import test from 'node:test';
import assert from 'node:assert/strict';
import { canQueueAccountAction, canReplayAccountAction } from '../dist-tests/features/account/accountActionPolicy.js';
test('offline account edits only admitted with optimization ON; verification required for replay', () => {
  assert.equal(canQueueAccountAction({ verified:false, enabled:false, automatic:false }), false);
  assert.equal(canQueueAccountAction({ verified:false, enabled:true, automatic:false }), true);
  assert.equal(canReplayAccountAction({ verified:false, enabled:true, automatic:true }, true), false);
  assert.equal(canReplayAccountAction({ verified:true, enabled:false, automatic:true }, false), false);
  assert.equal(canReplayAccountAction({ verified:true, enabled:true, automatic:false }, false), false);
  assert.equal(canReplayAccountAction({ verified:true, enabled:true, automatic:true }, false), true);
});
