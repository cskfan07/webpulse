import type { VideoQuality } from './videoPolicy';
export type VideoMetrics = { active: boolean; product: string; policy: string; selectedQuality: VideoQuality; appendedQuality: VideoQuality | null; fragments: number; predictiveFragments: number; bytes: number; switches: number; failedDownloads: number; cancelledDownloads: number; cancelledBytes: number; failedBytes: number; appendedBytes: number; estimatedHighMs: number | null; targetSeconds: number; peakBufferSeconds: number; peakWarningBufferSeconds: number; forecastQualityFragments: number; startupMs: number | null; stalls: number; stallMs: number; bufferedSeconds: number; position: number; duration: number; state: string };
export const initialVideoMetrics: VideoMetrics = { active:false, product:'', policy:'No video session', selectedQuality:'high', appendedQuality:null, fragments:0, predictiveFragments:0, bytes:0, switches:0, failedDownloads:0, cancelledDownloads:0, cancelledBytes:0, failedBytes:0, appendedBytes:0, estimatedHighMs:null, targetSeconds:0, peakBufferSeconds:0, peakWarningBufferSeconds:0, forecastQualityFragments:0, startupMs:null, stalls:0, stallMs:0, bufferedSeconds:0, position:0, duration:0, state:'Idle' };
let current = initialVideoMetrics;
const listeners = new Set<() => void>();
export const videoMetrics = { getSnapshot: () => current, subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, publish: (value: VideoMetrics) => { current = value; listeners.forEach(fn => fn()); } };

// Current gallery preview decision only; no customer data or persistent state.
let previewReason = 'No product gallery open';
const previewListeners = new Set<() => void>();
export const videoPreviewMetrics = {
  getSnapshot: () => previewReason,
  subscribe: (listener:()=>void) => { previewListeners.add(listener); return ()=>{previewListeners.delete(listener);}; },
  publish: (reason:string) => { if (previewReason!==reason) {previewReason=reason;previewListeners.forEach(listener=>listener());} },
};
