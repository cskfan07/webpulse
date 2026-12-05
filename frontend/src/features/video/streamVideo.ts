import { MAX_VIDEO_ASSET_BYTES, needsFragment, validVideoAsset, bufferedVideoPolicy, estimatedDeliveryMs, observeDelivery, shouldReplaceHighTransfer, type VideoDelivery, type VideoAsset, type VideoManifest, type VideoQuality, type VideoSignals } from './videoPolicy.js';
import { initialVideoMetrics, videoMetrics, type VideoMetrics } from './videoMetrics.js';

export async function fetchVideoAsset(origin: string, asset: VideoAsset, signal: AbortSignal, onBytes: (count: number) => void): Promise<ArrayBuffer> {
  if (!validVideoAsset(asset)) throw new Error('Invalid video asset');
  const response = await fetch(new URL(asset.path, new URL(origin || '/', location.href)), { signal, credentials:'omit', cache:'no-store', redirect:'error' });
  if (!response.ok || !response.body) throw new Error(`Video request failed (${response.status})`);
  const reader = response.body.getReader();
  const data = new Uint8Array(asset.bytes); let offset = 0;
  try {
    while (true) {
      const {done,value} = await reader.read(); if (done) break;
      onBytes(value.byteLength);
      if (offset + value.byteLength > asset.bytes || offset + value.byteLength > MAX_VIDEO_ASSET_BYTES) throw new Error('Video asset exceeds its manifest');
      data.set(value,offset); offset += value.byteLength;
    }
    if (offset !== data.byteLength) throw new Error('Incomplete video asset');
    return data.buffer;
  } finally { void reader.cancel().catch(() => {}); reader.releaseLock(); }
}
function append(buffer: SourceBuffer, data: ArrayBuffer, signal: AbortSignal): Promise<void> {
  return new Promise((resolve,reject) => {
    const cleanup = () => { buffer.removeEventListener('updateend', done); buffer.removeEventListener('error', fail); buffer.removeEventListener('abort', fail); signal.removeEventListener('abort', fail); };
    const done = () => { cleanup(); resolve(); };
    const fail = () => { cleanup(); reject(new Error('Video buffer append interrupted')); };
    if (signal.aborted) { fail(); return; }
    buffer.addEventListener('updateend', done, { once:true }); buffer.addEventListener('error', fail, { once:true }); buffer.addEventListener('abort', fail, { once:true }); signal.addEventListener('abort', fail, { once:true });
    try { buffer.appendBuffer(data); } catch (e) { cleanup(); reject(e); }
  });
}
function ahead(video: HTMLVideoElement) {
  for (let i=0;i<video.buffered.length;i++) if (video.buffered.start(i) <= video.currentTime + .05 && video.buffered.end(i) >= video.currentTime) return Math.max(0,video.buffered.end(i)-video.currentTime);
  return 0;
}
export type AppendedFragment = { index: number; quality: VideoQuality; startSeconds: number; endSeconds: number; mediaBytes: number; initBytes: number; predictive: boolean };
/** One admitted clip, one in-flight download, sequential aligned fragments. No persistent cache. */
export function streamVideo(video: HTMLVideoElement, manifest: VideoManifest, product: string, origin: string, signals: () => VideoSignals, wantsPlayback: () => boolean, onAppend?: (fragment: AppendedFragment) => void, onAutoplayBlocked?: () => void) {
  const lifetime = new AbortController(); const signal = lifetime.signal;
  const started = performance.now(); let metrics: VideoMetrics = {...initialVideoMetrics,active:true,product,duration:manifest.duration,state:'Preparing video'};
  let source: MediaSource | null = null; let url: string | null = null; let buffer: SourceBuffer | null = null;
  let next = 0; let current: VideoQuality | null = null; let busy = false; let fatal = false; let retryAt = 0; let stallAt: number | null = null;
  let timer: ReturnType<typeof setInterval> | undefined; let request: AbortController | null = null;
  let warningActive = false; let delivery: VideoDelivery | null = null; let previouslyHeld = false; let replacementIndex = -1;
  let transfer: { quality: VideoQuality; controller: AbortController; received: number; total: number; mediaStarted: number | null; cancelled: boolean; appending: boolean } | null = null;
  const update = (patch: Partial<VideoMetrics> = {}) => { if (!signal.aborted) {
    const bufferedSeconds=ahead(video);
    metrics = {...metrics,...patch,bufferedSeconds,position:video.currentTime,peakBufferSeconds:Math.max(metrics.peakBufferSeconds,bufferedSeconds),peakWarningBufferSeconds:warningActive?Math.max(metrics.peakWarningBufferSeconds,bufferedSeconds):metrics.peakWarningBufferSeconds}; videoMetrics.publish(metrics);
  } };
  const finishStall = () => { if (stallAt !== null) { const elapsed = performance.now()-stallAt; stallAt = null; update({stallMs:metrics.stallMs+elapsed}); } };
  const playing = () => { finishStall(); update({ startupMs:metrics.startupMs ?? performance.now()-started, state:'Playing' }); };
  const waiting = () => { if (wantsPlayback() && !video.ended && metrics.startupMs !== null && stallAt === null) { stallAt=performance.now(); update({stalls:metrics.stalls+1,state:'Waiting for buffered media'}); } };
  const paused = () => { finishStall(); if (!video.ended) update({state:'Paused'}); };
  const ended = () => { finishStall(); update({state:'Completed',active:false}); };
  const error = () => { fatal=true; finishStall(); update({state:'Playback error · restart the demo'}); };
  video.addEventListener('playing',playing); video.addEventListener('waiting',waiting); video.addEventListener('pause',paused); video.addEventListener('ended',ended); video.addEventListener('error',error);
  const open = () => {
    if (signal.aborted || !source) return;
    try { buffer=source.addSourceBuffer(manifest.high.mime); source.duration=manifest.duration; }
    catch { error(); return; }
    void tick(); timer=setInterval(() => void tick(),250);
  };
  async function tick() {
    if (signal.aborted || fatal || !source || !buffer) return;
    const now = Date.now(); const state = signals(); const buffered = ahead(video);
    const highAsset = manifest.high.segments[next];
    const highBytes = highAsset ? highAsset.bytes + (current !== 'high' ? manifest.high.init.bytes : 0) : 0;
    let estimate = estimatedDeliveryMs(highBytes, delivery, now);
    let policy = bufferedVideoPolicy(state, now, navigator.onLine, buffered, manifest.segmentSeconds, current, estimate, replacementIndex === next);
    // An actual recovery can release retry delay; do not repeatedly retry on a healthy tick.
    if (previouslyHeld && !policy.hold) { retryAt=0; delivery=null; estimate=null; policy=bufferedVideoPolicy(state,now,navigator.onLine,buffered,manifest.segmentSeconds,current,estimate,replacementIndex===next); }
    previouslyHeld=policy.hold; warningActive=policy.predictive;
    update({policy:policy.reason, selectedQuality:policy.quality, targetSeconds:policy.targetSeconds, estimatedHighMs:estimate});
    if (busy) {
      const t=transfer;
      if (t && !t.cancelled && !t.appending && !t.controller.signal.aborted && state.optimizationEnabled && !policy.hold && !document.hidden && wantsPlayback() && policy.quality==='low' && t.quality==='high' && t.mediaStarted!==null && replacementIndex!==next) {
        const lowBytes=manifest.low.segments[next].bytes+(current!=='low'?manifest.low.init.bytes:0);
        if (shouldReplaceHighTransfer({received:t.received,total:t.total,elapsedMs:performance.now()-t.mediaStarted},lowBytes,buffered,state.latestSample?.responseMs??null)) {
          replacementIndex=next; t.cancelled=true; t.controller.abort();
        }
      }
      return;
    }
    if (source.readyState !== 'open' || buffer.updating || document.hidden || !wantsPlayback() || performance.now()<retryAt) return;
    if (next >= manifest.high.segments.length) { try { source.endOfStream(); } catch { error(); } return; }
    if (policy.hold || !needsFragment(next,manifest.high.segments.length,manifest.segmentSeconds,video.currentTime,policy.targetSeconds)) return;
    busy=true; const rendition=manifest[policy.quality]; const changed=current!==policy.quality;
    const predictive=policy.predictive && next*manifest.segmentSeconds>=video.currentTime+4;
    const ctrl=new AbortController(); request=ctrl; const abort=()=>ctrl.abort(); signal.addEventListener('abort',abort,{once:true});
    const t={quality:policy.quality,controller:ctrl,received:0,total:rendition.segments[next].bytes,mediaStarted:null as number|null,cancelled:false,appending:false}; transfer=t;
    const timeout=setTimeout(abort,8000); let attemptBytes=0; const attemptStarted=performance.now();
    const count=(bytes:number)=>{attemptBytes+=bytes; metrics={...metrics,bytes:metrics.bytes+bytes}; if(t.mediaStarted!==null)t.received+=bytes;};
    try {
      const init=changed ? await fetchVideoAsset(origin,rendition.init,ctrl.signal,count) : null;
      // Init and media together form one admitted fragment; no new fragment starts while held.
      t.mediaStarted=performance.now();
      const fragment=await fetchVideoAsset(origin,rendition.segments[next],ctrl.signal,count);
      if (signal.aborted) return;
      if (ctrl.signal.aborted) throw new Error('Video transfer interrupted');
      clearTimeout(timeout); t.appending=true;
      delivery=observeDelivery(attemptBytes,performance.now()-attemptStarted,Date.now());
      // A complete aligned fragment remains useful even if quality, availability or OFF changed.
      // Apply the latest policy to the NEXT fragment; never discard a valid completed body for policy drift.
      if (init) await append(buffer,init,signal);
      await append(buffer,fragment,signal);
      onAppend?.({index:next,quality:policy.quality,startSeconds:next*manifest.segmentSeconds,endSeconds:Math.min(manifest.duration,(next+1)*manifest.segmentSeconds),mediaBytes:fragment.byteLength,initBytes:init?.byteLength??0,predictive});
      const switches=metrics.switches+(current!==null && changed ? 1:0); current=policy.quality; next++; replacementIndex=-1;
      update({appendedQuality:current,fragments:next,switches,predictiveFragments:metrics.predictiveFragments+(predictive?1:0),appendedBytes:metrics.appendedBytes+attemptBytes,forecastQualityFragments:metrics.forecastQualityFragments+(policy.predictive?1:0)});
      if (video.paused && wantsPlayback()) void video.play().catch(()=>{if (!signal.aborted && wantsPlayback()) {update({state:'Press play to continue'});onAutoplayBlocked?.();}});
    } catch {
      if (!signal.aborted) {
        if (t.appending) error();
        else if (t.cancelled) { retryAt=0; update({cancelledDownloads:metrics.cancelledDownloads+1,cancelledBytes:metrics.cancelledBytes+attemptBytes,state:'Replacing slow fragment with smaller rendition'}); }
        else { retryAt=performance.now()+2000; delivery=null; update({failedDownloads:metrics.failedDownloads+1,failedBytes:metrics.failedBytes+attemptBytes,state:'Video transfer interrupted · retrying when permitted'}); }
      }
    } finally { clearTimeout(timeout); signal.removeEventListener('abort',abort); request=null; transfer=null; busy=false; update(); }
  }
  update();
  if (typeof MediaSource==='undefined' || !MediaSource.isTypeSupported(manifest.high.mime) || manifest.high.mime!==manifest.low.mime) { fatal=true; update({state:'This browser does not support the demo video codec'}); }
  else { source=new MediaSource(); source.addEventListener('sourceopen',open,{once:true}); url=URL.createObjectURL(source); video.src=url; }
  return () => {
    finishStall(); lifetime.abort(); request?.abort(); clearInterval(timer); source?.removeEventListener('sourceopen',open);
    video.removeEventListener('playing',playing);video.removeEventListener('waiting',waiting);video.removeEventListener('pause',paused);video.removeEventListener('ended',ended);video.removeEventListener('error',error);
    video.pause();video.removeAttribute('src');video.load();if(url) URL.revokeObjectURL(url);
    videoMetrics.publish({...metrics,active:false,state:metrics.state==='Completed'?'Completed':'Session closed'});
  };
}
