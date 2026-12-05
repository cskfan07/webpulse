import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compressionPolicy, PublicCompressionTracker, readCompressionMeasurement } from '../dist/index.js';
const snapshot = (now = Date.now(), overrides = {}) => ({ monitoring:true, optimizationEnabled:true, prediction:{state:'healthy'}, latestSample:{timestamp:now, reachable:true, browserOnline:true}, forecast:{issuedAt:now, preventiveActionRecommended:true}, ...overrides });
const headers = (raw = 1000, encoded = 250, gzip = true) => new Headers({'X-WebPulse-Raw-Bytes':String(raw),'X-WebPulse-Encoded-Bytes':String(encoded),'Content-Length':String(encoded),'X-WebPulse-Compression-Ms':'0.025',...(gzip?{'Content-Encoding':'gzip'}:{})});
test('forecast triggers compression before current state degrades; shadow preserves proposal',()=>{
  const now=100000, current=snapshot(now); assert.equal(compressionPolicy(current,now).effective,'gzip');
  const shadow=compressionPolicy({...current,optimizationEnabled:false},now);assert.equal(shadow.proposed,'gzip');assert.equal(shadow.effective,'standard');
});
test('reactive degradation requests gzip; healthy and warm-up use standard without a warning',()=>{
  const now=100000; const current=snapshot(now,{forecast:{issuedAt:now,preventiveActionRecommended:false}});
  assert.equal(compressionPolicy(current,now).effective,'standard');assert.equal(compressionPolicy({...current,prediction:{state:'degrading'}},now).effective,'gzip');assert.equal(compressionPolicy({...current,prediction:{state:'warming-up'}},now).effective,'standard');
});
test('stale, future, disconnected or stopped observations never activate compression',()=>{
  const now=100000;for(const current of [null,snapshot(now-10001),snapshot(now+1),snapshot(now,{monitoring:false}),snapshot(now,{latestSample:{timestamp:now,reachable:false,browserOnline:true}}),snapshot(now,{forecast:{issuedAt:now-10001,preventiveActionRecommended:true}})]) assert.equal(compressionPolicy(current,now).effective,'standard');
});
test('measurement only accepts consistent encoded response headers',()=>{
  assert.deepEqual(readCompressionMeasurement(headers()),{rawBytes:1000,encodedBytes:250,compressionMs:.025,encoding:'gzip'});
  assert.equal(readCompressionMeasurement(headers(1000,1000,false)).encoding,'standard');
  assert.equal(readCompressionMeasurement(headers(1000,250,false)),null);
  assert.equal(readCompressionMeasurement(headers(10,100,true)),null);
  const invalid=headers();invalid.set('Content-Length','123');assert.equal(readCompressionMeasurement(invalid),null);
  invalid.delete('Content-Length');assert.equal(readCompressionMeasurement(invalid),null);
  assert.equal(readCompressionMeasurement(new Headers()),null);
});
test('dispatch-time policy follows switch and keeps measured counters, including rejected metadata',()=>{
  const tracker=new PublicCompressionTracker();const current=snapshot();tracker.update(current);assert.equal(tracker.begin(),'gzip');tracker.record(headers());tracker.update({...current,optimizationEnabled:false});assert.equal(tracker.begin(),'standard');tracker.record(headers(1000,1000,false));tracker.record(new Headers());const status=tracker.getSnapshot();assert.equal(status.requested,1);assert.equal(status.gzipResponses,1);assert.equal(status.measured,2);assert.equal(status.unknown,1);assert.equal(status.rawBytes,2000);assert.equal(status.encodedBytes,1250);assert.equal(status.savedBytes,750);assert.equal(status.compressionMs,.05);assert.equal(status.proposed,'gzip');assert.equal(status.effective,'standard');
});
