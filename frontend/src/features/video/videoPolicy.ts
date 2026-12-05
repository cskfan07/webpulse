export type VideoQuality = 'high' | 'low';
export type VideoAsset = { path: string; bytes: number };
export type VideoRendition = { height: number; mime: string; init: VideoAsset; segments: VideoAsset[] };
export type VideoManifest = { duration: number; segmentSeconds: number; illustration: boolean; high: VideoRendition; low: VideoRendition };
export type VideoSignals = { optimizationEnabled: boolean; monitoring: boolean; latestSample: { reachable: boolean; browserOnline: boolean; timestamp: number; responseMs?: number | null } | null; forecast: { preventiveActionRecommended: boolean; issuedAt: number | null }; prediction: { state: string } };
export function videoPolicy(s: VideoSignals, now: number, online: boolean) {
  if (!s.optimizationEnabled) return { quality: 'high' as const, targetSeconds: 4, hold: false, predictive: false, reason: 'Shadow mode · standard buffering' };
  if (!online || s.latestSample?.reachable === false || s.prediction.state === 'offline') return { quality: 'low' as const, targetSeconds: 0, hold: true, predictive: false, reason: 'Endpoint unavailable · play buffered video' };
  const issued = s.forecast.issuedAt;
  const warning = s.monitoring && s.latestSample?.reachable === true && s.latestSample.browserOnline && now >= s.latestSample.timestamp && now - s.latestSample.timestamp <= 15000 && s.forecast.preventiveActionRecommended && issued !== null && now >= issued && now - issued <= 15000;
  if (warning) return { quality: 'low' as const, targetSeconds: 8, hold: false, predictive: true, reason: 'Forecast warning · buffer upcoming low-quality fragments' };
  if (s.prediction.state === 'degrading') return { quality: 'low' as const, targetSeconds: 4, hold: false, predictive: false, reason: 'Observed degradation · reduce next fragment quality' };
  return { quality: 'high' as const, targetSeconds: 4, hold: false, predictive: false, reason: 'Standard buffering' };
}
export function needsFragment(next: number, total: number, segmentSeconds: number, position: number, targetSeconds: number) {
  return next < total && next * segmentSeconds < position + targetSeconds;
}
export const MAX_VIDEO_ASSET_BYTES = 1024 * 1024;
export function validVideoAsset(asset: VideoAsset): boolean {
  return typeof asset.path === 'string' && /^\/media\/video\/(laptop|headphones|monitor|keyboard|upload-[0-9a-f]{32})\/(high|low)\/(init\.mp4|seg-\d{2}\.m4s)$/.test(asset.path) && Number.isInteger(asset.bytes) && asset.bytes > 0 && asset.bytes <= MAX_VIDEO_ASSET_BYTES;
}

/** Observed end-to-end body delivery, not a link bandwidth estimate. */
export type VideoDelivery = { bytesPerMs: number; measuredAt: number };
export const DELIVERY_MAX_AGE_MS = 15000;
export function observeDelivery(bytes: number, elapsedMs: number, now: number): VideoDelivery | null {
  if (!Number.isFinite(bytes) || bytes <= 0 || !Number.isFinite(elapsedMs) || elapsedMs <= 0 || !Number.isFinite(now)) return null;
  return { bytesPerMs: bytes / elapsedMs, measuredAt: now };
}
export function estimatedDeliveryMs(bytes: number, delivery: VideoDelivery | null, now: number): number | null {
  if (!delivery || !Number.isFinite(delivery.bytesPerMs) || delivery.bytesPerMs <= 0 || now < delivery.measuredAt || now - delivery.measuredAt > DELIVERY_MAX_AGE_MS || !Number.isFinite(bytes) || bytes <= 0) return null;
  return bytes / delivery.bytesPerMs;
}
/** Cost-aware downgrade in both active modes; upgrade needs headroom and a healthy probe. */
export function bufferedVideoPolicy(s: VideoSignals, now: number, online: boolean, bufferSeconds: number, segmentSeconds: number, lastQuality: VideoQuality | null, highEstimateMs: number | null, forceLow = false) {
  const base = videoPolicy(s, now, online);
  if (!s.optimizationEnabled || base.hold || base.quality === 'low') return base;
  if (forceLow) return { ...base, quality: 'low' as const, reason: 'Finish smaller replacement fragment' };
  const healthy = s.monitoring && s.prediction.state === 'healthy' && s.latestSample?.reachable === true && s.latestSample.browserOnline && now >= s.latestSample.timestamp && now - s.latestSample.timestamp <= 15000;
  if (lastQuality === 'low' && (!healthy || highEstimateMs === null || highEstimateMs > segmentSeconds * 700 || bufferSeconds < segmentSeconds)) {
    return { ...base, quality: 'low' as const, reason: 'Keep lower quality until delivery and buffer recover' };
  }
  if (highEstimateMs !== null && (highEstimateMs > segmentSeconds * 900 || (bufferSeconds < segmentSeconds && highEstimateMs > Math.max(250, bufferSeconds * 1000)))) {
    return { ...base, quality: 'low' as const, reason: 'Measured fragment delivery risks buffer exhaustion' };
  }
  return base;
}
/** Replace only a materially slower unfinished high rendition. Never cancel a complete body. */
export function shouldReplaceHighTransfer(progress: {received: number; total: number; elapsedMs: number}, replacementBytes: number, bufferSeconds: number, responseMs: number | null) {
  const { received, total, elapsedMs } = progress;
  if (![received,total,elapsedMs,replacementBytes,bufferSeconds].every(Number.isFinite) || received < 2048 || elapsedMs < 250 || total <= received || replacementBytes <= 0 || bufferSeconds < 0) return false;
  const rate = received / elapsedMs;
  const remainingMs = (total - received) / rate;
  // A replacement includes a new initialization request and media request. Charge both RTTs.
  const rtt = responseMs !== null && Number.isFinite(responseMs) && responseMs >= 0 ? responseMs : 500;
  const replacementMs = replacementBytes / rate + 2 * rtt;
  return remainingMs > Math.max(250, bufferSeconds * 1000 - 250) && remainingMs > replacementMs + 500;
}

/** Validate dynamic manifests before they can schedule any media requests. */
export function validUploadedVideo(value: unknown): value is VideoManifest {
  if (!value || typeof value !== 'object') return false;
  const v = value as VideoManifest;
  if (!Number.isInteger(v.duration) || v.duration < 2 || v.duration > 60 || v.duration % 2 !== 0 || v.segmentSeconds !== 2 || v.illustration !== false) return false;
  const prefix = typeof v.high?.init?.path === 'string' ? v.high.init.path.match(/^\/media\/video\/(upload-[0-9a-f]{32})\/high\/init\.mp4$/)?.[1] : undefined;
  if (!prefix) return false;
  for (const quality of ['high', 'low'] as const) {
    const r = v[quality];
    const base = `/media/video/${prefix}/${quality}/`;
    if (!r || r.height !== (quality === 'high' ? 720 : 360) || !['video/mp4; codecs="avc1.42c01f"','video/mp4; codecs="avc1.42c01f, mp4a.40.2"'].includes(r.mime) || r.mime !== v.high.mime || !r.init || !validVideoAsset(r.init) || r.init.path !== base+'init.mp4' || !Array.isArray(r.segments) || r.segments.length !== v.duration/2) return false;
    if (!r.segments.every((a,i)=>a && validVideoAsset(a) && a.path === base+`seg-${String(i+1).padStart(2,'0')}.m4s`)) return false;
  }
  return true;
}

/** Autoplay is an optional intervention, not evidence of bandwidth or a guarantee of playback.
 * Require two fresh healthy probes, no forecast warning and sufficient measured delivery headroom.
 */
export function autoplayDecision(s: VideoSignals & {
  recentSamples: readonly { timestamp:number; reachable:boolean; browserOnline:boolean; responseMs:number|null }[];
  signals: { bandwidth: {timestamp:number; mbps:number} | null };
}, manifest: VideoManifest, now: number, context: {online:boolean; visible:boolean; reducedMotion:boolean; saveData:boolean}) {
  if (!s.optimizationEnabled) return { allowed:false, reason:'Manual playback · optimization off' };
  if (context.reducedMotion || context.saveData) return { allowed:false, reason:'Manual playback preferred' };
  if (!context.online || s.latestSample?.reachable === false || s.prediction.state === 'offline') return { allowed:false, reason:'Connection unavailable · play when online' };
  if (!s.monitoring || s.prediction.state !== 'healthy' || s.forecast.preventiveActionRecommended) return { allowed:false, reason:'Autoplay held until connection is stable' };
  const last = s.recentSamples.slice(-2);
  if (last.length !== 2 || last[0].timestamp >= last[1].timestamp || last[1].timestamp !== s.latestSample?.timestamp || now-last[1].timestamp>20000 || last.some(p=>!p.reachable || !p.browserOnline || p.timestamp>now || now-p.timestamp>35000 || p.responseMs===null || !Number.isFinite(p.responseMs) || p.responseMs<0 || p.responseMs>300)) return { allowed:false, reason:'Waiting for stable measurements' };
  const bandwidth = s.signals.bandwidth;
  if (!bandwidth || !Number.isFinite(bandwidth.mbps) || bandwidth.mbps<=0 || now-bandwidth.timestamp>60000 || bandwidth.timestamp>now) return { allowed:false, reason:'Waiting for measured download capacity' };
  const worstBytes = Math.max(...manifest.high.segments.map(a=>a.bytes)) + manifest.high.init.bytes;
  const estimateMs = worstBytes * 8 / (bandwidth.mbps * 1000) + 2 * Math.max(...last.map(p=>p.responseMs!));
  if (!Number.isFinite(estimateMs) || estimateMs > manifest.segmentSeconds * 750) return { allowed:false, reason:'Manual playback · limited download capacity' };
  if (!context.visible) return { allowed:false, reason:'Preview held · gallery not visible' };
  return { allowed:true, reason:'Stable connection · muted autoplay' };
}

/** Gallery affordance follows admission, not a fixed page-entry deadline.
 * Explicit close/pause keeps manual controls available for the selected clip.
 */
export function previewControl(hasClip: boolean, eligible: boolean, pending: boolean, selectedClip: boolean): 'preparing' | 'manual' | 'none' {
  if (!hasClip) return 'none';
  if (eligible && pending) return 'preparing';
  return selectedClip || !eligible ? 'manual' : 'none';
}
