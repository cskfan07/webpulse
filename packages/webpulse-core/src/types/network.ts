export interface BandwidthSample {
  timestamp: number;
  mbps: number;
  source: 'passive-resource' | 'active-probe';
  bytes: number;
}

/** Only public resource timings, with no URLs or request bodies retained. */
export interface ResourceObservation {
  timestamp: number;
  durationMs: number;
  transferredBytes: number | null;
  status: number | null;
  bandwidth: BandwidthSample | null;
}

export interface NetworkSignals {
  meanResponseMs: number | null;
  responseVariationMs: number | null;
  trendMsPerSecond: number | null;
  probeFailureRate: number | null;
  bandwidth: BandwidthSample | null;
  resourceCount: number;
  resourceStatusCount: number;
  resourceFailureCount: number;
  probeIntervalMs: number;
  latestProbeAgeMs: number | null;
}
