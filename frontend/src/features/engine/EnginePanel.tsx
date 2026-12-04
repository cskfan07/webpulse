import type { EngineSnapshot } from '@webpulse/core';
export function EnginePanel({ snapshot }: { snapshot: EngineSnapshot }) {
  const { monitoring, sampleCount, latestSample, prediction, proposedStrategy, effectiveStrategy, optimizationEnabled } = snapshot;
  return <section className="engine-panel" aria-label="WebPulse engine status">
    <div className="section-heading"><div><span className="eyebrow">WEBPULSE / LIVE SIGNALS</span><h2>{optimizationEnabled ? 'Active mode' : 'Shadow mode'}</h2></div><span className="live-status">{monitoring ? '● Monitoring active' : 'Monitoring stopped'}</span></div>
    <div className="metrics">
      <div><span>Endpoint response</span><strong>{latestSample?.responseMs == null ? '—' : `${latestSample.responseMs} ms`}</strong></div>
      <div><span>Risk score / 100</span><strong>{prediction.riskScore ?? '—'}</strong></div>
      <div><span>Network state</span><strong>{prediction.state}</strong></div>
      <div><span>Window samples</span><strong>{sampleCount}</strong></div>
    </div>
    <div className="decision"><div><span>Proposed image policy</span><strong>{proposedStrategy.imageQuality}</strong></div><div><span>Effective image policy</span><strong>{effectiveStrategy.imageQuality}</strong></div><p>{prediction.reason} {optimizationEnabled ? 'Intervention enabled.' : 'Intervention bypassed.'}</p></div>
    <p className="fine-print">Measured endpoint response time includes server and network delay. Risk is an initial heuristic, not a calibrated probability.</p>
  </section>;
}
