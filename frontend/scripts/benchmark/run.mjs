import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createLab } from '../network-lab.mjs';
import { scenarios } from '../network-profiles.mjs';
import { WebPulse, AdaptiveRequestScheduler, AdaptiveCatalogSync, ProactiveMediaManager, compressionPolicy, computationPolicy } from '../../../packages/webpulse-core/dist/index.js';
import { planResources } from '../../../packages/webpulse-core/dist/planning/ResourcePlanner.js';
import { filterProducts } from '../../dist-tests/benchmark/catalogFilters.js';
import { summarize, summarizeByKind, workload, observedTransitions } from './metrics.mjs';

const DEADLINE=8000;
const timedFetch=(url,signal)=>fetch(url,{cache:'no-store',credentials:'omit',redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(DEADLINE),...(signal?[signal]:[])])});
const requireOk=response=>{if(!response.ok)throw new Error(`HTTP ${response.status}`);return response;};
const ids=products=>products.map(p=>p.id);
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function runBenchmark({mode,scenario,upstreamPort=8000,duration=scenarios[scenario].duration,arrivals=workload(duration)}) {
  const lab=createLab({upstreamPort}); lab.listen(0,'127.0.0.1');await once(lab,'listening');
  const origin=`http://127.0.0.1:${lab.address().port}`;
  const control=async path=>requireOk(await timedFetchControl(origin,path)).json();
  const status=async()=>requireOk(await timedFetch(origin+'/__webpulse_lab/status')).json();
  const active=mode==='reactive'||mode==='predictive';
  const monitored=mode!=='native'&&mode!=='local-baseline';
  const engine=new WebPulse({probeUrl:origin+'/api/network/ping',bandwidthProbeUrl:origin+'/api/network/bandwidth',isOnline:()=>true,isHidden:()=>false});
  const scheduler=new AdaptiveRequestScheduler(); const sync=new AdaptiveCatalogSync();
  const manager=new ProactiveMediaManager({origin});
  let catalog=[], loadedAt=null, snapshot=engine.getSnapshot(), started=0, unsubscribe=()=>{};
  let warmup=null; const observations=[], tasks=[], pending=[];
  const publish=()=>{
    const raw=engine.getSnapshot();
    const forecast=mode==='reactive'?{...raw.forecast,preventiveActionRecommended:false,estimatedLeadSeconds:null}:raw.forecast;
    const proposed=planResources(raw.prediction,forecast);
    snapshot={...raw,forecast,proposedStrategy:proposed,effectiveStrategy:active?proposed:raw.effectiveStrategy};
    scheduler.update(snapshot); manager.update(snapshot); sync.update(snapshot,{visible:true,tabVisible:true,online:true});
    const s=raw.latestSample;
    if(s&&observations.at(-1)?.timestamp!==s.timestamp) observations.push({...s,elapsedMs:Math.round(performance.now()-started),state:raw.prediction.state,warning:forecast.preventiveActionRecommended,estimatedLeadSeconds:forecast.estimatedLeadSeconds,quality:snapshot.effectiveStrategy.imageQuality});
  };
  const readJson=(path,priority='foreground',signal)=>scheduler.request(path,priority,async requestSignal=>{
    const encoding=compressionPolicy(snapshot).effective;
    const url=origin+path+(encoding==='gzip'?(path.includes('?')?'&':'?')+'wp_encoding=gzip':'');
    const response=requireOk(await timedFetch(url,requestSignal));return response.json();
  },signal);
  try {
    // Identical, untimed setup. No browser persistence or pre-existing cached images.
    catalog=await requireOk(await timedFetch(origin+'/api/products')).json();
    if(!Array.isArray(catalog)||!catalog.length)throw new Error('Seeded product catalog required');
    const reference=catalog;
    const detail=await requireOk(await timedFetch(origin+'/api/products/'+encodeURIComponent(reference[0].id))).json();
    if(!Array.isArray(detail.media)||!detail.media.length)throw new Error('Product media manifest missing');
    const views=detail.media;
    loadedAt=Date.now();
    // Capture identical setup separately, independent of timed proxy counters.
    warmup={catalogItems:reference.length,mediaViews:views.length,referenceHash:createHash('sha256').update(JSON.stringify([reference,detail])).digest('hex')};
    await control('start?scenario='+scenario); started=performance.now();
    engine.setOptimizationEnabled(active);
    unsubscribe=engine.subscribe(publish);
    publish(); if(monitored)engine.start();
    sync.start(async(priority,signal)=>{const result=await readJson('/api/products',priority,signal);if(!signal.aborted){catalog=result;loadedAt=Date.now();}});
    manager.setContext('benchmark',views.map(v=>({path:v.low.path,bytes:v.low.bytes,priority:100})));
    const execute=async job=>{
      const begin=performance.now(), row={...job,startedMs:Math.round(begin-started),ok:false};
      const controller=new AbortController(); const timer=setTimeout(()=>controller.abort(),DEADLINE);
      try {
        if(job.kind==='search'){
          const category=reference[job.index%reference.length].category;
          const expected=ids(filterProducts(reference,'',category,'price-low'));
          const useLocal=mode==='local-baseline'||computationPolicy(snapshot,{hasQuery:true,catalogLoadedAt:loadedAt,itemCount:catalog.length,online:true}).effective==='browser';
          row.location=useLocal?'browser':'server';
          const result=useLocal?filterProducts(catalog,'',category,'price-low'):await readJson('/api/products?'+new URLSearchParams({category,sort:'price-low'}),'foreground',controller.signal);
          if(!Array.isArray(result)||!equal(ids(result),expected))throw new Error('Result differs from initial reference catalog');
        } else {
          const view=views[job.index%views.length];row.quality=active?snapshot.effectiveStrategy.imageQuality:'high';
          const variant=view[row.quality];
          const cached=manager.acquire(variant.path,active);
          const bytes=cached?cached.size:(await requireOk(await timedFetch(origin+variant.path,controller.signal)).arrayBuffer()).byteLength;
          if(bytes!==variant.bytes)throw new Error('Media length does not match manifest');
          row.prefetchHit=Boolean(cached);
        }
        row.ok=true;
      } catch(error){row.error=error.name==='AbortError'||error.name==='TimeoutError'?'Deadline/cancelled':String(error.message).slice(0,150);}
      finally{clearTimeout(timer);row.durationMs=Math.round((performance.now()-begin)*1000)/1000;tasks.push(row);}
    };
    for(const job of arrivals){await sleep(Math.max(0,started+job.at*1000-performance.now()));pending.push(execute(job));}
    await sleep(Math.max(0,started+duration*1000-performance.now()));
    unsubscribe();sync.stop();scheduler.stop();manager.stop();engine.stop();
    await Promise.allSettled(pending);await sleep(30);
    const proxy=(await status()).counts;
    await control('stop');
    return {mode,scenario,durationSeconds:duration,warmup:warmup,proxy,metrics:summarize(tasks),byKind:summarizeByKind(tasks),tasks:tasks.sort((a,b)=>a.at-b.at),observations,
      observedTransitions:observedTransitions(observations),
      engineStateTransitions:observedTransitions(observations,600,'engine-state'),
      forecastEvaluation:mode==='predictive'||mode==='shadow'?engine.getSnapshot().forecastEvaluation:null,
      scheduler:scheduler.getSnapshot(),sync:sync.getSnapshot(),prefetch:manager.getSnapshot()};
  } finally {
    unsubscribe();sync.stop();scheduler.stop();manager.stop();engine.stop();lab.closeAllConnections();await new Promise(resolve=>lab.close(resolve));
  }
}
async function timedFetchControl(origin,path){return fetch(origin+'/__webpulse_lab/'+path,{method:'POST',headers:{origin,'x-webpulse-lab':'control'},signal:AbortSignal.timeout(DEADLINE)});}
