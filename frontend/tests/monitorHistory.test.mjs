import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HISTORY_LIMIT, recordChanges } from '../dist-tests/features/engine/monitorHistory.js';
const baseline = {monitoring:true,enabled:false,state:'healthy',reachable:true,warning:false,quality:'high',prefetches:0,cacheHits:0,deferred:0,localQueries:0};
test('session history records only changed observed values and counter increases', () => {
  const initial = recordChanges(null, baseline, [], 100);
  assert.equal(recordChanges(baseline, {...baseline}, initial, 101), initial);
  const next = {...baseline, enabled:true, warning:true, quality:'low', prefetches:2, cacheHits:1};
  const events = recordChanges(baseline,next,initial,102);
  assert.deepEqual(events.slice(1).map(e=>e.label), ['Optimization enabled','Forecast warning raised','Effective media policy: low','Prefetch completed ×2','Prefetched resource reused ×1']);
  assert.ok(events.slice(1).every(e=>e.at===102));
});
test('counter reset is not reported as completed work; unreachable is explicit', () => {
  const events = recordChanges({...baseline, cacheHits:5}, {...baseline, reachable:false}, [], 10);
  assert.deepEqual(events.map(e=>e.label), ['Endpoint unreachable']);
});
test('history remains bounded and identifiers stay unique', () => {
  let history=[];
  for(let i=0;i<100;i++) history=recordChanges({...baseline,localQueries:i},{...baseline,localQueries:i+1},history,i);
  assert.equal(history.length,HISTORY_LIMIT);
  assert.equal(new Set(history.map(e=>e.id)).size,HISTORY_LIMIT);
  assert.equal(history.at(-1).id,100);
});
