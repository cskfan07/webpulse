import assert from 'node:assert/strict';
import { test } from 'node:test';
import { streamVideo } from '../dist-tests/features/video/streamVideo.js';
import { videoMetrics } from '../dist-tests/features/video/videoMetrics.js';

// Exercise the real streaming loop with controlled fetch bodies and minimal MSE event doubles.
// This verifies transfer decisions, not codec decoding or browser buffering performance.
const flush=async()=>{for(let i=0;i<5;i++) await new Promise(resolve=>setImmediate(resolve));};
async function fixture(t, run) {
  let clock=0, tick, source, wanted=true;
  const wall=100000;
  let signals={optimizationEnabled:true,monitoring:true,latestSample:{reachable:true,browserOnline:true,timestamp:wall,responseMs:400},forecast:{preventiveActionRecommended:false,issuedAt:wall},prediction:{state:'healthy'}};
  const restore=[];
  function replace(key,value){const descriptor=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{value,configurable:true,writable:true});restore.push(()=>descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key]);}
  class FakeSource extends EventTarget {
    static isTypeSupported(){return true;}
    constructor(){super();source=this;this.readyState='open';}
    addSourceBuffer(){const buffer=new EventTarget();buffer.updating=false;buffer.appendBuffer=()=>queueMicrotask(()=>buffer.dispatchEvent(new Event('updateend')));return buffer;}
    endOfStream(){this.readyState='ended';}
  }
  const video=new EventTarget();Object.assign(video,{currentTime:0,buffered:{length:0},paused:true,ended:false,play(){this.paused=false;this.dispatchEvent(new Event('playing'));return Promise.resolve();},pause(){this.paused=true;},removeAttribute(){},load(){}});
  const requests=[];
  const manifest={duration:4,segmentSeconds:2,illustration:true};
  for(const quality of ['high','low'])manifest[quality]={height:quality==='high'?720:360,mime:'video/mp4',init:{path:`/media/video/laptop/${quality}/init.mp4`,bytes:812},segments:[0,1].map(i=>({path:`/media/video/laptop/${quality}/seg-0${i}.m4s`,bytes:quality==='high'?40000:7000}))};
  replace('MediaSource',FakeSource);replace('navigator',{onLine:true});replace('document',{hidden:false});replace('location',{href:'http://localhost/'});replace('performance',{now:()=>clock});
  t.mock.method(Date,'now',()=>wall+clock);t.mock.method(URL,'createObjectURL',()=> 'blob:http://localhost/test');t.mock.method(URL,'revokeObjectURL',()=>{});
  t.mock.method(globalThis,'setInterval',fn=>{tick=fn;return 1;});t.mock.method(globalThis,'clearInterval',()=>{});
  t.mock.method(globalThis,'fetch',async(url,{signal})=>{
    const path=url.pathname, init=path.endsWith('init.mp4');
    if(init)return new Response(new Uint8Array(812));
    let controller;
    const body=new ReadableStream({start(c){controller=c;signal.addEventListener('abort',()=>{try{c.error(new Error('aborted'));}catch{}},{once:true});}});
    requests.push({path,signal,write:n=>controller.enqueue(new Uint8Array(n)),finish:()=>controller.close()});
    return new Response(body);
  });
  const appended=[];
  let stop;
  try{
    stop=streamVideo(video,manifest,'laptop','http://localhost',()=>signals,()=>wanted,f=>appended.push(f));
    source.dispatchEvent(new Event('sourceopen'));await flush();
    await run({requests,appended,video,advance:async(ms,patch={})=>{clock+=ms;signals={...signals,...patch};tick();await flush();},pause:()=>{wanted=false;video.pause();}});
  }finally{stop?.();await flush();for(const fn of restore.reverse())fn();}
}
test('completed high fragment is appended even when policy becomes unreachable',async t=>fixture(t,async f=>{
  assert.equal(f.requests.length,1);assert.match(f.requests[0].path,/high/);
  await f.advance(1000,{latestSample:{reachable:false,browserOnline:true,timestamp:101000}});
  f.requests[0].write(40000);f.requests[0].finish();await flush();
  assert.equal(f.appended.length,1);assert.equal(f.appended[0].quality,'high');
  await f.advance(500);assert.equal(f.requests.length,1);
  const m=videoMetrics.getSnapshot();assert.equal(m.bytes,40812);assert.equal(m.appendedBytes,40812);assert.equal(m.failedDownloads,0);
}));
test('only useful unfinished high replacement is cancelled and accounted separately',async t=>fixture(t,async f=>{
  f.requests[0].write(4096);await flush();
  await f.advance(500,{forecast:{preventiveActionRecommended:true,issuedAt:100500}});
  assert.equal(f.requests[0].signal.aborted,true);assert.equal(videoMetrics.getSnapshot().cancelledDownloads,1);assert.equal(videoMetrics.getSnapshot().cancelledBytes,4908);
  await f.advance(250);assert.equal(f.requests.length,2);assert.match(f.requests[1].path,/low/);
  f.requests[1].write(7000);f.requests[1].finish();await flush();
  const m=videoMetrics.getSnapshot();assert.equal(f.appended.length,1);assert.equal(m.appendedQuality,'low');assert.equal(m.failedDownloads,0);assert.equal(m.bytes,m.appendedBytes+m.cancelledBytes);assert.equal(m.forecastQualityFragments,1);
}));
test('near-complete fragment is retained; OFF then uses high for the next admission',async t=>fixture(t,async f=>{
  f.requests[0].write(39000);await flush();
  await f.advance(500,{forecast:{preventiveActionRecommended:true,issuedAt:100500}});
  assert.equal(f.requests[0].signal.aborted,false);
  f.requests[0].write(1000);f.requests[0].finish();await flush();
  assert.equal(f.appended[0].quality,'high');
  await f.advance(250,{optimizationEnabled:false});assert.match(f.requests[1].path,/high/);
  f.pause();f.requests[1].write(40000);f.requests[1].finish();await flush();
  assert.equal(f.appended.length,2);assert.equal(f.video.paused,true);assert.equal(videoMetrics.getSnapshot().cancelledDownloads,0);
}));
