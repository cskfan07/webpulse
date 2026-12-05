import type { NetworkSignals } from '@webpulse/core';

const rounded = (value: number | null, suffix: string) => value === null ? '—' : `${Math.round(value)}${suffix}`;

export function NetworkSignalMetrics({ signals }: { signals: NetworkSignals }) {
  const bandwidth = signals.bandwidth;
  return <>
    <div className="metrics signal-metrics">
      <div><span>Path throughput</span><strong>{bandwidth ? `${bandwidth.mbps.toFixed(2)} Mbps` : '—'}</strong><small>{bandwidth ? bandwidth.source === 'active-probe' ? '4 KiB compact probe' : 'Resource transfer' : 'Awaiting valid measurement'}</small></div>
      <div><span>Mean response</span><strong>{rounded(signals.meanResponseMs, ' ms')}</strong></div>
      <div><span>Response variation</span><strong>{rounded(signals.responseVariationMs, ' ms')}</strong></div>
      <div><span>Response trend</span><strong>{signals.trendMsPerSecond === null ? '—' : `${signals.trendMsPerSecond > 0 ? '+' : ''}${signals.trendMsPerSecond.toFixed(1)} ms/s`}</strong></div>
      <div><span>Unreachable samples</span><strong>{signals.probeFailureRate === null ? '—' : `${Math.round(signals.probeFailureRate * 100)}%`}</strong></div>
      <div><span>Next probe delay</span><strong>{signals.probeIntervalMs / 1000} s</strong></div>
      <div><span>Observed resources</span><strong>{signals.resourceCount}</strong></div>
      <div><span>HTTP errors observed</span><strong>{signals.resourceStatusCount ? `${signals.resourceFailureCount}/${signals.resourceStatusCount}` : '—'}</strong><small>Known statuses only</small></div>
    </div>
    <p className="fine-print signal-note">Rolling 60-second window, bounded history. Throughput estimates the application path, not ISP speed. Missing or stale measurements are shown as —.</p>
  </>;
}
