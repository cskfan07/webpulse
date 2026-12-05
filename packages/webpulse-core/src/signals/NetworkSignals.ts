import type { NetworkSample } from '../types/engine.js';
import type { BandwidthSample, NetworkSignals, ResourceObservation } from '../types/network.js';

export const SIGNAL_WINDOW_MS = 60_000;
export const BANDWIDTH_FRESHNESS_MS = 60_000;
const average = (values: readonly number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Least-squares slope in ms/second, using actual sample times (not probe count). */
export function responseTrend(samples: readonly NetworkSample[]): number | null {
  const valid = samples.filter(s => s.reachable && s.responseMs !== null);
  if (valid.length < 3) return null;
  const first = valid[0]!.timestamp;
  const points = valid.map(s => ({ x: (s.timestamp - first) / 1000, y: s.responseMs! }));
  const meanX = average(points.map(p => p.x));
  const meanY = average(points.map(p => p.y));
  const variance = points.reduce((sum, p) => sum + (p.x - meanX) ** 2, 0);
  if (variance === 0) return null;
  return points.reduce((sum, p) => sum + (p.x - meanX) * (p.y - meanY), 0) / variance;
}

export function summarizeSignals(
  samples: readonly NetworkSample[], resources: readonly ResourceObservation[], bandwidth: readonly BandwidthSample[],
  intervalMs: number, now: number,
): NetworkSignals {
  const recent = samples.filter(s => s.timestamp <= now && now - s.timestamp <= SIGNAL_WINDOW_MS);
  const responses = recent.filter(s => s.reachable && s.responseMs !== null);
  const values = responses.map(s => s.responseMs!);
  const mean = values.length ? average(values) : null;
  const recentResources = resources.filter(s => s.timestamp <= now && now - s.timestamp <= SIGNAL_WINDOW_MS);
  const knownStatus = recentResources.filter(r => r.status !== null);
  const latest = samples.at(-1);
  const freshBandwidth = bandwidth.filter(s => s.timestamp <= now && now - s.timestamp <= BANDWIDTH_FRESHNESS_MS);
  const latestBandwidth = freshBandwidth.reduce<BandwidthSample | null>((best, sample) => !best || sample.timestamp >= best.timestamp ? sample : best, null);
  return {
    meanResponseMs: mean,
    responseVariationMs: values.length >= 2 && mean !== null ? Math.sqrt(average(values.map(v => (v - mean) ** 2))) : null,
    trendMsPerSecond: responseTrend(responses),
    probeFailureRate: recent.length ? recent.filter(s => !s.reachable).length / recent.length : null,
    bandwidth: latest?.reachable === false ? null : latestBandwidth,
    resourceCount: recentResources.length,
    resourceStatusCount: knownStatus.length,
    resourceFailureCount: knownStatus.filter(r => r.status! >= 400).length,
    probeIntervalMs: intervalMs,
    latestProbeAgeMs: latest ? Math.max(0, now - latest.timestamp) : null,
  };
}
