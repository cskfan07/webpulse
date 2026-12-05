import type { ResourceObservation } from '../types/network.js';

// Restrict observation to public catalog/media on the configured application origin.
export function observeResource(entry: PerformanceResourceTiming, applicationOrigin: string, timeOrigin: number): ResourceObservation | null {
  let url: URL;
  try { url = new URL(entry.name); } catch { return null; }
  if (url.origin !== applicationOrigin || !(/^\/api\/(products|categories)(\/|$)/.test(url.pathname) || url.pathname.startsWith('/media/'))) return null;
  const timestamp = timeOrigin + entry.responseEnd;
  if (!Number.isFinite(timestamp) || entry.responseEnd <= 0 || !Number.isFinite(entry.duration) || entry.duration < 0) return null;
  const statusValue = (entry as PerformanceResourceTiming & { responseStatus?: number }).responseStatus;
  const status = statusValue && statusValue >= 100 && statusValue <= 599 ? statusValue : null;
  // Zero transfer may mean cache, restricted cross-origin timing, or unavailable metadata.
  const bytes = entry.transferSize > 0 ? entry.transferSize : null;
  const bodyDuration = entry.responseEnd - entry.responseStart;
  const canEstimate = bytes !== null && entry.encodedBodySize >= 1024 && entry.responseStart > 0 && bodyDuration >= 5
    && (status === null || (status >= 200 && status < 300)) && entry.transferSize >= entry.encodedBodySize;
  return {
    timestamp, durationMs: entry.duration, transferredBytes: bytes, status,
    bandwidth: canEstimate ? { timestamp, mbps: entry.encodedBodySize * 8 / bodyDuration / 1000, source: 'passive-resource', bytes: entry.encodedBodySize } : null,
  };
}

export class PassiveResourceMonitor {
  private observer?: PerformanceObserver;
  constructor(private readonly applicationOrigin: string | null) {}

  start(onResources: (resources: ResourceObservation[]) => void): void {
    if (!this.applicationOrigin || this.observer || typeof PerformanceObserver === 'undefined') return;
    const origin = this.applicationOrigin;
    try {
      this.observer = new PerformanceObserver(list => {
        const observations = list.getEntries().map(entry => observeResource(entry as PerformanceResourceTiming, origin, performance.timeOrigin))
          .filter((entry): entry is ResourceObservation => entry !== null);
        if (observations.length) onResources(observations);
      });
      // Observe new requests only, avoiding duplicate buffered entries on restart.
      this.observer.observe({ entryTypes: ['resource'] });
    } catch { this.stop(); }
  }

  stop(): void { this.observer?.disconnect(); this.observer = undefined; }
}
