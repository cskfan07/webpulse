// Separate local-only build; not imported by the storefront entrypoint.
import { WebPulse } from '@webpulse/core';
import { streamVideo, type AppendedFragment } from './streamVideo';
import { videoMetrics } from './videoMetrics';
import { productVideos } from './videoManifest';

type Mode = 'standard' | 'reactive' | 'predictive';
const video = document.querySelector<HTMLVideoElement>('#clip')!;
const status = document.querySelector<HTMLPreElement>('#status')!;
let engine: WebPulse | null = null;
let stopVideo: (()=>void) | null = null;
let unsubscribe: (()=>void) | null = null;
let mode: Mode = 'standard', product = '', preparedAt = 0, startedAt: number | null = null;
let openStall: number | null = null;
let lastSample = 0;
let endedAt: number | null = null;
const fragments: (AppendedFragment & {elapsedMs:number})[] = [];
const probes: {elapsedMs:number; reachable:boolean; responseMs:number|null; state:string; warning:boolean}[] = [];
const events: {elapsedMs:number; event:string; position:number}[] = [];
const elapsed = () => performance.now() - preparedAt;
for (const event of ['playing','waiting','ended','error','pause'] as const) video.addEventListener(event,()=>{
  if(startedAt===null) return;
  const at=elapsed();
  events.push({elapsedMs:at,event,position:video.currentTime});
  if(event==='waiting' && videoMetrics.getSnapshot().startupMs!==null && openStall===null && !video.ended) openStall=at;
  if(event==='playing'||event==='ended'||event==='error'||event==='pause') openStall=null;
  if(event==='ended') endedAt=at;
});
function prepare(nextMode:Mode,nextProduct:string) {
  if(engine || !['standard','reactive','predictive'].includes(nextMode) || !Object.hasOwn(productVideos,nextProduct)) throw new Error('Invalid or repeated benchmark preparation');
  const manifest=productVideos[nextProduct];
  if(typeof MediaSource==='undefined'||!MediaSource.isTypeSupported(manifest.high.mime)) throw new Error('Browser lacks H.264 MediaSource support');
  mode=nextMode; product=nextProduct; preparedAt=performance.now();
  engine=new WebPulse({probeUrl:location.origin+'/api/network/ping',bandwidthProbeUrl:location.origin+'/api/network/bandwidth'});
  engine.setOptimizationEnabled(mode!=='standard');
  unsubscribe=engine.subscribe(()=>{
    const s=engine!.getSnapshot(), p=s.latestSample;
    if(p&&p.timestamp!==lastSample){lastSample=p.timestamp;probes.push({elapsedMs:elapsed(),reachable:p.reachable,responseMs:p.responseMs,state:s.prediction.state,warning:s.forecast.preventiveActionRecommended});}
  });
  engine.start();
  status.textContent=`${mode} · ${product} · monitoring active`;
}
function start(){
  if(!engine||startedAt!==null) throw new Error('Prepare a new browser context first');
  startedAt=elapsed();
  stopVideo=streamVideo(video,productVideos[product],product,location.origin,()=>{
    const s=engine!.getSnapshot();
    return mode==='reactive'?{...s,forecast:{...s.forecast,preventiveActionRecommended:false}}:s;
  },()=>true,fragment=>fragments.push({...fragment,elapsedMs:elapsed()}));
}
function snapshot(){
  const at=elapsed(), metrics=videoMetrics.getSnapshot();
  return {mode,product,elapsedMs:at,startedAt,endedAt,ended:video.ended,position:video.currentTime,mediaError:video.error?.code??null,metrics,
    openStallMs:openStall===null?0:at-openStall,frames:video.getVideoPlaybackQuality?.().totalVideoFrames??null,droppedFrames:video.getVideoPlaybackQuality?.().droppedVideoFrames??null,
    fragments:[...fragments],probes:[...probes],events:[...events],forecastEvaluation:engine?.getSnapshot().forecastEvaluation??null};
}
function finish(){
  const final=snapshot();
  stopVideo?.();stopVideo=null;unsubscribe?.();unsubscribe=null;engine?.stop();engine=null;
  // Preserve pre-teardown playback position and open stall. Cleanup resets the element.
  return final;
}
Object.assign(window,{__webpulseVideoBenchmark:{prepare,start,snapshot,finish}});
