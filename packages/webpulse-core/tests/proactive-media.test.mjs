import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ProactiveMediaManager } from '../dist/index.js';
import { planPrefetch, MAX_CACHE_BYTES, CACHE_TTL_MS } from '../dist/resources/ResourceBudget.js';
import { MediaPrefetchCache } from '../dist/resources/MediaPrefetchCache.js';
import { forecastConnectivity } from '../dist/prediction/ConnectivityForecaster.js';
import { predictNetwork } from '../dist/prediction/PredictionEngine.js';
const now = 100_000;
const candidate = {path:'/media/laptop-detail-low.webp',bytes:16,priority:80};
const other = {path:'/media/keyboard-detail-low.webp',bytes:16,priority:90};
const samples = [40,100,160,220,280].map((responseMs,i)=>({timestamp:now-8000+i*2000,responseMs,reachable:true,browserOnline:true}));
const snapshot = (enabled = false) => ({monitoring:true,optimizationEnabled:enabled,latestSample:samples.at(-1),prediction:predictNetwork(samples),forecast:forecastConnectivity(samples,now),signals:{bandwidth:null}});
const response = (size=16,type='image/webp') => new Response(new Uint8Array(size),{headers:{'Content-Type':type,'Content-Length':String(size)}});
async function settle(manager) { for(let i=0;i<100;i++){if(!manager.getSnapshot().running)return;await new Promise(r=>setTimeout(r,2));}throw new Error('executor did not settle'); }

test('planner ranks context, rejects private or oversized resources and budgets conservatively',()=>{
 const items=[candidate,other,{path:'/api/account/me',bytes:1,priority:999},{...candidate,path:'/media/a-low.webp',bytes:9000,priority:999}];
 const result=planPrefetch(snapshot(),items,now,now,false);
 assert.equal(result.candidate.path,other.path);assert.equal(result.budgetBytes,8192);assert.equal(result.timeoutMs,4000);
 assert.equal(planPrefetch(snapshot(),items,now,now,true).candidate,null);
 assert.equal(planPrefetch(snapshot(),items,now+9000,now,false).candidate,null);
 const narrow=snapshot(); narrow.signals.bandwidth={mbps:.00001,timestamp:now};
 assert.equal(planPrefetch(narrow,items,now,now,false).candidate,null);
});
test('shadow mode proposes without fetching; active mode caches and foreground reuses exact bytes',async()=>{
 const calls=[];const manager=new ProactiveMediaManager({origin:'https://example.test',now:()=>now,fetcher:async(url,options)=>{calls.push([url,options]);return response();}});
 manager.setContext('gallery',[candidate]);manager.update(snapshot());
 assert.equal(manager.getSnapshot().plan.candidate.path,candidate.path);assert.equal(calls.length,0);
 manager.update(snapshot(true));await settle(manager);
 assert.equal(calls.length,1);assert.equal(calls[0][0],'https://example.test'+candidate.path);assert.equal(calls[0][1].credentials,'omit');assert.equal(calls[0][1].redirect,'error');
 assert.equal(manager.getSnapshot().completed,1);assert.equal(manager.getSnapshot().bodyBytes,16);
 assert.equal(manager.acquire(candidate.path,true).size,16);assert.equal(manager.getSnapshot().cacheHits,1);
 manager.update(snapshot(false));assert.equal(manager.acquire(candidate.path,true),undefined);assert.equal(manager.getSnapshot().cacheBytes,16);
 manager.stop();
});
test('switch OFF aborts an in-flight speculative fetch without clearing history',async()=>{
 let signal;const manager=new ProactiveMediaManager({origin:'https://example.test',now:()=>now,fetcher:async(_url,opts)=>{signal=opts.signal;return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new Error('abort')),{once:true}));}});
 manager.setContext('gallery',[candidate]);manager.update(snapshot(true));assert.equal(signal.aborted,false);
 manager.update(snapshot(false));assert.equal(signal.aborted,true);await settle(manager);assert.equal(manager.getSnapshot().cancelled,1);assert.equal(manager.getSnapshot().completed,0);
 manager.update(snapshot(true));assert.equal(manager.getSnapshot().running,false);manager.stop();
});
test('foreground demand cancels duplicate speculative work',async()=>{
 let signal;const manager=new ProactiveMediaManager({origin:'https://example.test',now:()=>now,fetcher:async(_url,opts)=>{signal=opts.signal;return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new Error('abort')),{once:true}));}});
 manager.setContext('gallery',[candidate]);manager.update(snapshot(true));assert.equal(manager.acquire(candidate.path,true),undefined);assert.equal(signal.aborted,true);await settle(manager);manager.refresh();assert.equal(manager.getSnapshot().running,false);manager.stop();
});
test('invalid type, manifest mismatch and oversize are rejected; no blob is retained',async()=>{
 for(const r of [response(16,'text/html'),response(10),response(32),new Response(new Uint8Array(32),{headers:{'Content-Type':'image/webp'}})]){
  const manager=new ProactiveMediaManager({origin:'https://example.test',now:()=>now,fetcher:async()=>r});manager.setContext('gallery',[candidate]);manager.update(snapshot(true));await settle(manager);assert.equal(manager.getSnapshot().failed,1);assert.equal(manager.getSnapshot().cacheBytes,0);manager.stop();
 }
});
test('speculative attempts are bounded across contexts',async()=>{
 let calls=0;const manager=new ProactiveMediaManager({origin:'https://example.test',now:()=>now,fetcher:async()=>{calls++;return response();}});
 for(const c of [candidate,other,{...candidate,path:'/media/monitor-detail-low.webp'}]){manager.setContext('gallery',[c]);manager.update(snapshot(true));await settle(manager);}
 assert.equal(calls,2);manager.stop();
});
test('cache respects byte limit, recency and expiry',()=>{
 const cache=new MediaPrefetchCache();const blob=new Blob([new Uint8Array(MAX_CACHE_BYTES/2)]);
 cache.put('a',blob,now);cache.put('b',blob,now);assert.equal(cache.get('a',now),blob);cache.put('c',blob,now);assert.equal(cache.get('b',now),undefined);assert.equal(cache.bytes,MAX_CACHE_BYTES);assert.equal(cache.get('a',now+CACHE_TTL_MS),undefined);assert.equal(cache.bytes,0);
});
test('a context or visibility change cancels unneeded downloads',async()=>{
 let signal,blocked=false;const manager=new ProactiveMediaManager({origin:'https://example.test',now:()=>now,blocked:()=>blocked,fetcher:async(_url,opts)=>{signal=opts.signal;return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new Error('abort')),{once:true}));}});
 manager.setContext('gallery',[candidate]);manager.update(snapshot(true));blocked=true;manager.refresh();assert.equal(signal.aborted,true);await settle(manager);assert.equal(manager.getSnapshot().cancelled,1);manager.stop();
});
test('only verified completed prefetches notify optional persistence adapter',async()=>{
 const stored=[];
 const manager=new ProactiveMediaManager({origin:'https://example.test',now:()=>now,fetcher:async()=>response(),onCached:(path,blob)=>stored.push({path,size:blob.size})});
 manager.setContext('gallery',[candidate]);manager.update(snapshot());assert.equal(stored.length,0);
 manager.update(snapshot(true));await settle(manager);assert.deepEqual(stored,[{path:candidate.path,size:16}]);manager.stop();
 const invalid=new ProactiveMediaManager({origin:'https://example.test',now:()=>now,fetcher:async()=>response(10),onCached:()=>stored.push('invalid')});
 invalid.setContext('gallery',[candidate]);invalid.update(snapshot(true));await settle(invalid);assert.equal(stored.length,1);invalid.stop();
});
