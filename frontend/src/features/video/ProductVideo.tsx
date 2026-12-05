import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { EngineSnapshot } from '@webpulse/core';
import { API_URL } from '../../services/api';
import { videoMetrics } from './videoMetrics';
import { streamVideo } from './streamVideo';
import type { VideoManifest } from './videoPolicy';

export function VideoPlayer({ product, manifest, snapshot, onClose }: { product:string; manifest:VideoManifest; snapshot:EngineSnapshot; onClose:()=>void }) {
  const videoRef=useRef<HTMLVideoElement>(null);
  const snapshotRef=useRef(snapshot); snapshotRef.current=snapshot;
  const wanted=useRef(true);
  const [playing,setPlaying]=useState(true);
  const [muted,setMuted]=useState(true);
  const hasAudio=manifest.high.mime.includes('mp4a.40.2');
  const [generation,setGeneration]=useState(0);
  const stats=useSyncExternalStore(videoMetrics.subscribe,videoMetrics.getSnapshot);
  useEffect(()=>{
    if (!videoRef.current) return;
    wanted.current=true; setPlaying(true);
    return streamVideo(videoRef.current,manifest,product,API_URL,()=>snapshotRef.current,()=>wanted.current,undefined,()=>{wanted.current=false;setPlaying(false);});
  },[manifest,product,generation]);
  function toggle(){
    const video=videoRef.current; if(!video)return;
    wanted.current=!wanted.current; setPlaying(wanted.current);
    if(wanted.current) void video.play().catch((error: unknown)=>{if(error instanceof DOMException && error.name==='NotAllowedError'){wanted.current=false;setPlaying(false);}}); else video.pause();
  }
  const ready=stats.product===product;
  const completed=ready && stats.state==='Completed';
  return <div className="product-video-player">
    <video ref={videoRef} muted={muted} playsInline aria-label="Product demonstration" />
    <div className="video-controls">
      <button type="button" className="secondary-button" onClick={toggle} disabled={completed}>{playing?'Pause':'Play'}</button>
      {hasAudio && <button type="button" className="secondary-button" onClick={()=>setMuted(v=>!v)}>{muted?'Unmute':'Mute'}</button>}
      <progress aria-label="Playback progress" max={manifest.duration} value={ready?stats.position:0}/>
      <span>{ready?Math.floor(stats.position):0}s / {manifest.duration}s</span>
      <button type="button" className="secondary-button" onClick={()=>setGeneration(n=>n+1)}>Restart video</button>
      <button type="button" className="secondary-button" onClick={onClose}>Close video</button>
    </div>
    <p role="status" className="video-status">{ready?stats.state:'Preparing video'}</p>
  </div>;
}
export function VideoMetricsPanel(){
  const s=useSyncExternalStore(videoMetrics.subscribe,videoMetrics.getSnapshot);
  return <section className="video-metrics" aria-label="Video session metrics"><h3>Adaptive video</h3>
    {!s.product?<p>No video session yet. Open a product demonstration to start.</p>:<><p>{s.product} · {s.active?'Current session':'Last session'} · {s.policy}</p>
    <dl><div><dt>Next fragment policy</dt><dd>{s.selectedQuality==='high'?'720p':'360p'}</dd></div><div><dt>Last appended quality</dt><dd>{s.appendedQuality?s.appendedQuality==='high'?'720p':'360p':'—'}</dd></div><div><dt>Playable buffer</dt><dd>{s.bufferedSeconds.toFixed(1)} s</dd></div><div><dt>Fragments appended</dt><dd>{s.fragments}</dd></div><div><dt>Extra predictive fragments</dt><dd>{s.predictiveFragments}</dd></div><div><dt>Quality switches</dt><dd>{s.switches}</dd></div><div><dt>Received video body</dt><dd>{(s.bytes/1024).toFixed(1)} KiB</dd></div><div><dt>Startup time</dt><dd>{s.startupMs===null?'—':`${Math.round(s.startupMs)} ms`}</dd></div><div><dt>Playback stalls</dt><dd>{s.stalls}</dd></div><div><dt>Completed stall duration</dt><dd>{(s.stallMs/1000).toFixed(2)} s</dd></div><div><dt>Failed downloads</dt><dd>{s.failedDownloads}</dd></div><div><dt>Estimated next 720p delivery</dt><dd>{s.estimatedHighMs===null?'—':`${Math.round(s.estimatedHighMs)} ms`}</dd></div><div><dt>Buffer target / peak</dt><dd>{s.targetSeconds}s / {s.peakBufferSeconds.toFixed(1)}s</dd></div><div><dt>Warning buffer peak</dt><dd>{s.peakWarningBufferSeconds.toFixed(1)}s</dd></div><div><dt>Warning-selected fragments</dt><dd>{s.forecastQualityFragments}</dd></div><div><dt>Cancelled transfers</dt><dd>{s.cancelledDownloads}</dd></div><div><dt>Cancelled / failed body</dt><dd>{(s.cancelledBytes/1024).toFixed(1)} / {(s.failedBytes/1024).toFixed(1)} KiB</dd></div><div><dt>Appended body</dt><dd>{(s.appendedBytes/1024).toFixed(1)} KiB</dd></div></dl><p>Session-local measurements. Appended quality is not necessarily the frame currently displayed. Received body excludes HTTP overhead; cancelled requests may have additional wire bytes.</p></>}
  </section>;
}
