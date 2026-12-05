import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computationPolicy, MAX_LOCAL_CATALOG_AGE_MS, MAX_LOCAL_CATALOG_ITEMS } from '../dist/index.js';
const now = 1_000_000;
const snapshot = (overrides = {}) => ({ monitoring: true, optimizationEnabled: true, prediction: { state: 'healthy' }, latestSample: { timestamp: now, reachable: true, browserOnline: true, responseMs: 280 }, forecast: { issuedAt: now, preventiveActionRecommended: true }, ...overrides });
const context = (overrides = {}) => ({ hasQuery: true, catalogLoadedAt: now - 2000, itemCount: 4, online: true, ...overrides });
test('fresh predictive warning shifts read-only computation before observed degradation; OFF keeps server baseline', () => {
  const result = computationPolicy(snapshot(), context(), now);
  assert.equal(result.proposed, 'browser'); assert.equal(result.effective, 'browser'); assert.equal(result.observedEndpointMs, 280);
  const shadow = computationPolicy(snapshot({ optimizationEnabled: false }), context(), now);
  assert.equal(shadow.proposed, 'browser'); assert.equal(shadow.effective, 'server');
});
test('healthy larger catalog, unknown and stale forecast use server; observed degradation uses browser', () => {
  for (const s of [snapshot({forecast:{issuedAt: now, preventiveActionRecommended:false}}), snapshot({latestSample:null}), snapshot({forecast:{issuedAt:now-10001,preventiveActionRecommended:true}}), snapshot({monitoring:false}), snapshot({latestSample:{...snapshot().latestSample,timestamp:now+1}})]) assert.equal(computationPolicy(s,context({itemCount:101}),now).effective,'server');
  assert.equal(computationPolicy(snapshot({prediction:{state:'degrading'},forecast:{issuedAt:now,preventiveActionRecommended:false}}),context(),now).effective,'browser');
});
test('offline and unreachable endpoint allow recent bounded local computation only', () => {
  assert.equal(computationPolicy(snapshot(),context({online:false}),now).effective,'browser');
  assert.equal(computationPolicy(snapshot({latestSample:{timestamp:now,reachable:false,browserOnline:true,responseMs:null}}),context(),now).effective,'browser');
  for(const c of [context({catalogLoadedAt:null}),context({catalogLoadedAt:now-MAX_LOCAL_CATALOG_AGE_MS-1}),context({catalogLoadedAt:now+1}),context({itemCount:MAX_LOCAL_CATALOG_ITEMS+1}),context({itemCount:-1})]) {
    const decision=computationPolicy(snapshot(),{...c,online:false},now);assert.equal(decision.localEligible,false);assert.equal(decision.effective,'server');
  }
  assert.equal(computationPolicy(snapshot(),context({itemCount:0}),now).localEligible,true);
});
test('empty criteria do not request a local intervention; cost guard rejects unfavorable shift', () => {
  assert.equal(computationPolicy(snapshot(),context({hasQuery:false}),now).proposed,'server');
  const s=snapshot({latestSample:{...snapshot().latestSample,responseMs:2}});
  const result=computationPolicy(s,context({itemCount:500}),now);
  assert.equal(result.estimatedLocalMs,11);assert.equal(result.effective,'server');
});

test('healthy small catalog uses local cost guard, while OFF and unverified state keep server',()=>{
  const healthy=snapshot({forecast:{issuedAt:now,preventiveActionRecommended:false}});
  assert.equal(computationPolicy(healthy,context(),now).effective,'browser');
  assert.equal(computationPolicy({...healthy,optimizationEnabled:false},context(),now).effective,'server');
  assert.equal(computationPolicy(healthy,context({itemCount:101}),now).effective,'server');
  assert.equal(computationPolicy({...healthy,latestSample:{...healthy.latestSample,responseMs:2}},context(),now).effective,'server');
  assert.equal(computationPolicy({...healthy,latestSample:null},context(),now).effective,'server');
  assert.equal(computationPolicy(healthy,context({catalogLoadedAt:null}),now).effective,'server');
});
