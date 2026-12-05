import { VideoMetricsPanel } from "../video/ProductVideo";
import { RecoveryPanel } from '../recovery/RecoveryPanel';
import { CachePanel } from '../cache/CachePanel';
import { ComputationPanel } from '../computation/ComputationPanel';
import type { CatalogComputationStatus } from '../computation/useCatalogComputation';
import type { EngineSnapshot, CatalogSyncStatus } from '@webpulse/core';
import { CompressionPanel } from '../compression/CompressionPanel';
import { CatalogSyncPanel } from '../sync/CatalogSyncPanel';
import { ForecastPanel } from './ForecastPanel';
import { RequestSchedulerPanel } from '../requests/RequestSchedulerPanel';
import { PrefetchPanel } from '../resources/PrefetchPanel';
import { NetworkSignalMetrics } from './NetworkSignalMetrics';
import type { MonitorEvent } from './monitorHistory';

export type MonitorSection = 'overview' | 'actions' | 'recovery' | 'lab';
export function EnginePanel({ snapshot, syncStatus, computationStatus, section, history }: { snapshot: EngineSnapshot; syncStatus: CatalogSyncStatus; computationStatus: CatalogComputationStatus; section: MonitorSection; history: MonitorEvent[] }) {
  const { monitoring, sampleCount, latestSample, prediction, proposedStrategy, effectiveStrategy, optimizationEnabled } = snapshot;
  if (section === 'lab') return null;
  return <section className="engine-panel" aria-label="WebPulse engine status">
    {section === 'overview' && <>
      <div className="monitor-overview-heading"><div><span className="eyebrow">Connection status</span><h2>{!monitoring ? 'Starting' : latestSample?.reachable === false ? 'Endpoint unreachable' : prediction.state.replaceAll('-', ' ')}</h2></div><span className="monitor-sample-count">{sampleCount} samples</span></div>
      <div className="monitor-primary-metrics">
        <div><span>Endpoint response</span><strong>{latestSample?.reachable && latestSample.responseMs !== null ? latestSample.responseMs : '—'}<small>{latestSample?.reachable && latestSample.responseMs !== null ? ' ms' : ''}</small></strong></div>
        <div><span>Risk score</span><strong>{prediction.riskScore ?? '—'}<small> / 100</small></strong></div>
      </div>
      <ForecastPanel snapshot={snapshot} />
      <details className="monitor-details"><summary>Network measurements</summary><NetworkSignalMetrics signals={snapshot.signals} /></details>
      <p className="fine-print">Endpoint response includes server and network delay. Risk is a heuristic, not a probability.</p>
    </>}
    {section === 'actions' && <>
      <div className="monitor-overview-heading"><div><span className="eyebrow">Intervention policies</span><h2>{optimizationEnabled ? 'Active mode' : 'Shadow mode'}</h2></div></div>
      <div className="decision"><div><span>Proposed media</span><strong>{proposedStrategy.imageQuality}</strong></div><div><span>Effective media</span><strong>{effectiveStrategy.imageQuality}</strong></div><p>{proposedStrategy.reason} {optimizationEnabled ? 'Intervention enabled.' : 'Intervention bypassed.'}</p></div>
      <section className="monitor-history" aria-label="Session activity"><h3>Recent activity</h3><p>Observed changes and counter increases, newest first. Session only.</p><ol>{[...history].reverse().map(event => <li key={event.id}><time dateTime={new Date(event.at).toISOString()}>{new Date(event.at).toLocaleTimeString()}</time><span>{event.label}</span></li>)}</ol></section>
      <VideoMetricsPanel /><PrefetchPanel /><RequestSchedulerPanel /><CatalogSyncPanel status={syncStatus} /><CompressionPanel /><ComputationPanel status={computationStatus} />
    </>}
    {section === 'recovery' && <>
      <div className="monitor-overview-heading"><div><span className="eyebrow">Continuity</span><h2>Cache &amp; recovery</h2></div></div>
      <CachePanel /><RecoveryPanel />
    </>}
  </section>;
}
