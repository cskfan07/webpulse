import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdaptiveRequestScheduler, DeferredRequestError } from '../dist/index.js';
import { forecastConnectivity } from '../dist/prediction/ConnectivityForecaster.js';
import { predictNetwork } from '../dist/prediction/PredictionEngine.js';
const now = 100_000;
const samples = [40,100,160,220,280].map((responseMs,i)=>({timestamp:now-8000+i*2000,responseMs,reachable:true,browserOnline:true}));
const warning = {monitoring:true,optimizationEnabled:true,prediction:predictNetwork(samples),forecast:forecastConnectivity(samples,now)};
const healthy = {...warning,prediction:{state:'healthy'},forecast:{preventiveActionRecommended:false}};
const tick = () => new Promise(resolve=>setImmediate(resolve));
function gate() { let resolve; const promise = new Promise(r=>{resolve=r;}); return {promise,resolve}; }

test('predictive warning holds optional API before current degradation; foreground proceeds',async()=>{
  assert.equal(warning.prediction.state,'healthy'); assert.equal(warning.forecast.preventiveActionRecommended,true);
  const scheduler = new AdaptiveRequestScheduler(); scheduler.update(warning);
  const calls=[]; const bg=scheduler.request('catalog','background',async()=>{calls.push('background');return 1;});
  assert.equal(scheduler.getSnapshot().queued,1); assert.equal(scheduler.getSnapshot().deferred,1);
  assert.equal(await scheduler.request('detail','foreground',async()=>{calls.push('foreground');return 2;}),2);
  assert.deepEqual(calls,['foreground']); scheduler.update(healthy);
  assert.equal(await bg,1); assert.deepEqual(calls,['foreground','background']); scheduler.stop();
});
test('shadow mode proposes deferral but bypasses it and does not coalesce',async()=>{
  const scheduler = new AdaptiveRequestScheduler(); scheduler.update({...warning,optimizationEnabled:false});
  let calls=0;const task=async()=>++calls;
  assert.deepEqual(await Promise.all([scheduler.request('catalog','background',task),scheduler.request('catalog','background',task)]),[1,2]);
  assert.equal(scheduler.getSnapshot().proposedDeferral,true);assert.equal(scheduler.getSnapshot().coalesced,0);assert.equal(scheduler.getSnapshot().queued,0);scheduler.stop();
});
test('switch OFF releases queued work without resetting counters',async()=>{
  const scheduler = new AdaptiveRequestScheduler();scheduler.update(warning);
  const bg=scheduler.request('catalog','background',async()=>7);scheduler.update({...warning,optimizationEnabled:false});
  assert.equal(await bg,7);assert.equal(scheduler.getSnapshot().deferred,1);assert.equal(scheduler.getSnapshot().completed,1);scheduler.stop();
});
test('coalesces equal public reads and promotes a queued background request',async()=>{
  const scheduler = new AdaptiveRequestScheduler();scheduler.update(warning);let calls=0;
  const bg=scheduler.request('catalog','background',async()=>{calls++;return {products:4};});
  const fg=scheduler.request('catalog','foreground',async()=>{throw Error('duplicate');});
  assert.deepEqual(await Promise.all([bg,fg]),[{products:4},{products:4}]);assert.equal(calls,1);assert.equal(scheduler.getSnapshot().coalesced,1);scheduler.stop();
});
test('one subscriber cancellation does not abort the shared fetch; last subscriber does',async()=>{
  const scheduler = new AdaptiveRequestScheduler();scheduler.update(healthy);const first=new AbortController(),second=new AbortController();let underlying;
  const task=signal=>{underlying=signal;return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));};
  const a=scheduler.request('catalog','foreground',task,first.signal);const b=scheduler.request('catalog','foreground',task,second.signal);await tick();
  const aRejected=assert.rejects(a,{name:'AbortError'});first.abort();await aRejected;assert.equal(underlying.aborted,false);
  const bRejected=assert.rejects(b,{name:'AbortError'});second.abort();await bRejected;assert.equal(underlying.aborted,true);assert.equal(scheduler.getSnapshot().cancelled,1);scheduler.stop();
});
test('bounded active concurrency and recovery drain foreground first and one background at a time',async()=>{
  const scheduler = new AdaptiveRequestScheduler({maxConcurrent:2});scheduler.update(warning);const calls=[];const g=gate();
  const b1=scheduler.request('b1','background',async()=>{calls.push('b1');return g.promise;});
  const b2=scheduler.request('b2','background',async()=>{calls.push('b2');return 2;});
  const f1=scheduler.request('f1','foreground',async()=>{calls.push('f1');return g.promise;});
  const f2=scheduler.request('f2','foreground',async()=>{calls.push('f2');return g.promise;});
  const f3=scheduler.request('f3','foreground',async()=>{calls.push('f3');return 3;});
  scheduler.update(healthy);await tick();assert.deepEqual(calls,['f1','f2']);assert.equal(scheduler.getSnapshot().running,2);
  g.resolve(1);await Promise.all([b1,b2,f1,f2,f3]);assert.deepEqual(calls,['f1','f2','f3','b1','b2']);scheduler.stop();
});
test('queue is bounded, optional requests expire instead of forcing network work',async()=>{
  const scheduler = new AdaptiveRequestScheduler({maxQueued:1,maxWaitMs:15});scheduler.update(warning);let calls=0;
  const pending=scheduler.request('a','background',async()=>++calls);
  const expired=assert.rejects(pending,DeferredRequestError);await assert.rejects(scheduler.request('b','background',async()=>++calls),DeferredRequestError);
  await expired;assert.equal(calls,0);assert.equal(scheduler.getSnapshot().expired,1);assert.equal(scheduler.getSnapshot().queued,0);scheduler.stop();
});
test('blocked background and queued cancellation; failures never auto-retry',async()=>{
  const scheduler=new AdaptiveRequestScheduler();scheduler.update(healthy,true);const controller=new AbortController();let calls=0;
  const pending=scheduler.request('catalog','background',async()=>++calls,controller.signal);const rejection=assert.rejects(pending,{name:'AbortError'});controller.abort();await rejection;
  scheduler.update(healthy);await assert.rejects(scheduler.request('detail','foreground',async()=>{calls++;throw Error('offline');}),/offline/);
  await tick();assert.equal(calls,1);assert.equal(scheduler.getSnapshot().failed,1);scheduler.stop();
});
test('stop cancels queued and in-flight requests without dispatching more',async()=>{
  const scheduler=new AdaptiveRequestScheduler();scheduler.update(warning);let calls=0;const g=gate();
  const a=scheduler.request('detail','foreground',async()=>{calls++;return g.promise;});const b=scheduler.request('catalog','background',async()=>{calls++;return 2;});await tick();
  const ar=assert.rejects(a,{name:'AbortError'}),br=assert.rejects(b,{name:'AbortError'});scheduler.stop();g.resolve(1);await Promise.all([ar,br]);await tick();assert.equal(calls,1);assert.equal(scheduler.getSnapshot().running,0);assert.equal(scheduler.getSnapshot().queued,0);
});
test('foreground may displace optional work when the queue is full',async()=>{
 const scheduler=new AdaptiveRequestScheduler({maxConcurrent:2,maxQueued:1});scheduler.update(warning);const g=gate();
 const f1=scheduler.request('f1','foreground',()=>g.promise);const f2=scheduler.request('f2','foreground',()=>g.promise);
 const bg=scheduler.request('catalog','background',async()=>{throw Error('must not dispatch');});const rejected=assert.rejects(bg,DeferredRequestError);
 const f3=scheduler.request('f3','foreground',async()=>3);await rejected;assert.equal(scheduler.getSnapshot().queued,1);
 g.resolve(1);assert.deepEqual(await Promise.all([f1,f2,f3]),[1,1,3]);scheduler.stop();
});
