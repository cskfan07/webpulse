import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AdaptiveCatalogSync, catalogSyncPolicy, AdaptiveRequestScheduler } from '../dist/index.js';
const healthy = { monitoring:true, optimizationEnabled:true, prediction:{state:'healthy'}, forecast:{preventiveActionRecommended:false}, latestSample:{reachable:true} };
const warning = {...healthy,forecast:{preventiveActionRecommended:true}};
const degraded = {...healthy,prediction:{state:'degrading'}};
const outage = {...degraded,latestSample:{reachable:false}};
const shown = {visible:true,tabVisible:true,online:true};
const shadow = state=>({...state,optimizationEnabled:false});
const flush = ()=>new Promise(resolve=>setImmediate(resolve));
function clock() {
  let now=100_000, id=0; const timers=new Map();
  return { now:()=>now, schedule:(fn,delay)=>{const key=++id;timers.set(key,{fn,at:now+delay});return ()=>timers.delete(key);},
    advance:async ms=>{const end=now+ms;while(true){const next=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];if(!next||next[1].at>end)break;now=next[1].at;timers.delete(next[0]);next[1].fn();await flush();}now=end;await flush();}, pending:()=>timers.size};
}
async function setup(state=healthy, task) {
  const c=clock(), sync=new AdaptiveCatalogSync(c), calls=[];
  sync.start(async(priority,signal)=>{calls.push({priority,at:c.now(),signal});await task?.(priority,signal);});
  sync.update(state,shown);await flush();return {c,sync,calls};
}
test('proposed cadence responds to forecast, degradation, outage and visibility; shadow keeps baseline',()=>{
  assert.equal(catalogSyncPolicy(healthy,shown).effective.intervalMs,30_000);
  assert.equal(catalogSyncPolicy(warning,shown).effective.intervalMs,60_000);
  assert.equal(catalogSyncPolicy(degraded,shown).effective.intervalMs,90_000);
  assert.equal(catalogSyncPolicy(outage,shown).effective.intervalMs,null);
  assert.equal(catalogSyncPolicy({...healthy,prediction:{state:'warming-up'}},shown).effective.intervalMs,60_000);
  assert.equal(catalogSyncPolicy(warning,{...shown,online:false}).effective.intervalMs,null);
  assert.equal(catalogSyncPolicy(shadow(warning),shown).proposed.intervalMs,60_000);
  assert.equal(catalogSyncPolicy(shadow(warning),shown).effective.intervalMs,30_000);
  assert.equal(catalogSyncPolicy(shadow(healthy),{...shown,tabVisible:false}).effective.intervalMs,null);
});
test('forecast warning extends existing deadline before degradation; repeated updates cannot postpone it',async()=>{
  const {sync,c,calls}=await setup();await c.advance(20_000);sync.update(warning,shown);
  assert.equal(sync.getSnapshot().nextAttemptAt,160_000);
  for(let i=0;i<3;i++){await c.advance(10_000);sync.update(warning,shown);assert.equal(sync.getSnapshot().nextAttemptAt,160_000);}
  assert.equal(calls.length,1);assert.equal(sync.getSnapshot().stale,true);await c.advance(10_000);
  assert.equal(calls.length,2);assert.equal(calls[1].priority,'background');assert.equal(sync.getSnapshot().lastSuccessAt,160_000);sync.stop();
});
test('active outage pauses optional refresh, recovery refreshes once and returns to normal cadence',async()=>{
  const {sync,c,calls}=await setup();await c.advance(10_000);sync.update(outage,{...shown,online:false});
  assert.equal(sync.getSnapshot().nextAttemptAt,null);await c.advance(80_000);sync.update(outage,{...shown,online:false});assert.equal(calls.length,1);assert.equal(sync.getSnapshot().stale,true);
  sync.update(healthy,shown);await flush();assert.equal(calls.length,2);assert.equal(sync.getSnapshot().recoveryAttempts,1);
  sync.update(healthy,shown);await c.advance(29_999);assert.equal(calls.length,2);await c.advance(1);assert.equal(calls.length,3);sync.stop();
});
test('recovery after short outage observes minimum spacing',async()=>{
  const {sync,c,calls}=await setup();await c.advance(1_000);sync.update(outage,shown);sync.update(healthy,shown);
  assert.equal(sync.getSnapshot().nextAttemptAt,105_000);await c.advance(3_999);assert.equal(calls.length,1);await c.advance(1);assert.equal(calls.length,2);sync.stop();
});
test('switch OFF restores baseline without resetting data, counters or issuing a recovery burst',async()=>{
  const {sync,c,calls}=await setup(warning);await c.advance(10_000);sync.update(shadow(warning),shown);
  assert.equal(sync.getSnapshot().nextAttemptAt,130_000);assert.equal(sync.getSnapshot().lastSuccessAt,100_000);
  await c.advance(20_000);assert.equal(calls.length,2);assert.equal(sync.getSnapshot().recoveryAttempts,0);assert.equal(sync.getSnapshot().completed,2);sync.stop();
});
test('single-flight loop anchors next attempt to completion rather than overlapping intervals',async()=>{
  let resolve;const {sync,c,calls}=await setup(healthy,()=>new Promise(r=>{resolve=r;}));await c.advance(120_000);assert.equal(calls.length,1);assert.equal(sync.getSnapshot().running,true);
  resolve();await flush();assert.equal(sync.getSnapshot().nextAttemptAt,250_000);await c.advance(30_000);assert.equal(calls.length,2);sync.stop();assert.equal(calls[1].signal.aborted,true);resolve();await flush();assert.equal(sync.getSnapshot().completed,1);assert.equal(c.pending(),0);
});
test('manual refresh promotes optional work and ignores cancelled completion',async()=>{
  let resolveBackground;const {sync,c,calls}=await setup(healthy,priority=>priority==='background'?new Promise(r=>{resolveBackground=r;}):Promise.resolve());
  await c.advance(30_000);assert.equal(sync.getSnapshot().running,true);sync.refreshNow();await flush();assert.equal(calls[1].signal.aborted,true);assert.equal(calls[2].priority,'foreground');assert.equal(sync.getSnapshot().cancelled,1);assert.equal(sync.getSnapshot().completed,2);resolveBackground();await flush();assert.equal(sync.getSnapshot().completed,2);sync.stop();
});
test('failure retains last successful timestamp; no immediate retry or lost catalog freshness',async()=>{
  const {sync,c,calls}=await setup(healthy,priority=>priority==='background'?Promise.reject(Error('network')):Promise.resolve());await c.advance(30_000);
  assert.equal(sync.getSnapshot().failed,1);assert.equal(sync.getSnapshot().lastSuccessAt,100_000);assert.equal(sync.getSnapshot().nextAttemptAt,160_000);
  await c.advance(15_000);sync.update(healthy,shown);assert.equal(sync.getSnapshot().stale,true);assert.equal(calls.length,2);sync.refreshNow();await flush();assert.equal(sync.getSnapshot().stale,false);sync.stop();
});
test('hidden route cancels outstanding work; first visible catalog request remains foreground',async()=>{
  const c=clock(),sync=new AdaptiveCatalogSync(c),calls=[];sync.start(async(priority,signal)=>{calls.push({priority,signal});await new Promise(()=>{});});
  sync.update(healthy,{...shown,visible:false});await flush();assert.equal(calls.length,0);sync.update(healthy,shown);await flush();assert.equal(calls.length,1);
  sync.update(healthy,{...shown,visible:false});assert.equal(calls[0].signal.aborted,true);sync.update(healthy,shown);await flush();assert.equal(calls.length,2);assert.equal(calls[1].priority,'foreground');sync.stop();
});
test('sync cooperates with existing scheduler: optional attempt can remain deferred until healthy, explicit retry bypasses',async()=>{
  const scheduler=new AdaptiveRequestScheduler();scheduler.update(warning);const executed=[];
  const {sync,c}=await setup(warning,(priority,signal)=>scheduler.request('catalog',priority,async()=>{executed.push(priority);},signal));
  await c.advance(60_000);assert.deepEqual(executed,['foreground']);assert.equal(scheduler.getSnapshot().queued,1);sync.refreshNow();await flush();assert.deepEqual(executed,['foreground','foreground']);assert.equal(scheduler.getSnapshot().queued,0);sync.stop();scheduler.stop();
});
