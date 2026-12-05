import { useSyncExternalStore } from 'react';
import { publicMediaManager } from '../resources/publicMediaManager';
import { publicRequestScheduler } from '../requests/publicRequestScheduler';
import { publicCompression } from '../compression/publicCompression';
import { videoMetrics, videoPreviewMetrics } from '../video/videoMetrics';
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
  const media = useSyncExternalStore(publicMediaManager.subscribe, publicMediaManager.getSnapshot);
  const requests = useSyncExternalStore(publicRequestScheduler.subscribe, publicRequestScheduler.getSnapshot);
  const compression = useSyncExternalStore(publicCompression.subscribe, publicCompression.getSnapshot);
  const video = useSyncExternalStore(videoMetrics.subscribe, videoMetrics.getSnapshot);
  const preview = useSyncExternalStore(videoPreviewMetrics.subscribe,videoPreviewMetrics.getSnapshot);
  if (section === 'lab') return null;
  return <section className="engine-panel" aria-label="WebPulse engine status">
    {section === 'overview' && <>
      <div className="monitor-overview-heading"><div><span className="eyebrow">Connection status</span><h2>{!monitoring ? 'Starting' : latestSample?.reachable === false ? 'Endpoint unreachable' : prediction.state.replaceAll('-', ' ')}</h2></div><span className="monitor-sample-count">{sampleCount} samples</span></div>
      <div className="monitor-primary-metrics workspace-kpis">
        <div><span>Endpoint response</span><strong>{latestSample?.reachable && latestSample.responseMs !== null ? latestSample.responseMs : '—'}<small>{latestSample?.reachable && latestSample.responseMs !== null ? ' ms' : ''}</small></strong></div>
        <div><span>Risk score</span><strong>{prediction.riskScore ?? '—'}<small> / 100</small></strong></div>
        <div><span>Measured throughput</span><strong>{snapshot.signals.bandwidth?.mbps.toFixed(2) ?? '—'}<small> Mbps</small></strong></div>
        <div><span>Failed probes (60s)</span><strong>{snapshot.signals.probeFailureRate === null ? '—' : `${Math.round(snapshot.signals.probeFailureRate*100)}%`}</strong></div>
      </div>
      <div className="workspace-overview-grid">
        <div className="workspace-card"><ForecastPanel snapshot={snapshot} /></div>
        <section className="workspace-card workspace-decisions" aria-label="Current engine decisions"><span className="eyebrow">Decision engine</span><h3>What WebPulse is doing</h3>
          <p>{optimizationEnabled ? 'Active mode applies eligible interventions.' : 'Shadow mode observes and predicts; interventions are bypassed.'}</p>
          <dl><div><dt>Image delivery</dt><dd>{effectiveStrategy.imageQuality==='low'?'Reduced quality':'Standard quality'}</dd></div>
          <div><dt>Optional API requests</dt><dd>{!requests.active?'Bypass':requests.proposedDeferral?'Defer':'Allow'}</dd></div>
          <div><dt>Catalog refresh interval</dt><dd>{syncStatus.effective.intervalMs===null?'Paused':`${syncStatus.effective.intervalMs/1000}s`}</dd></div>
          <div><dt>Payload policy</dt><dd>{compression.effective}</dd></div>
          <div><dt>Video preview</dt><dd>{preview}</dd></div><div><dt>Video delivery</dt><dd>{video.active?`${video.selectedQuality==='high'?'720p':'360p'} · ${video.targetSeconds}s target`:'No active video'}</dd></div></dl>
          <p className="workspace-decision-reason">{proposedStrategy.reason}</p>
        </section>
      </div>
      <section className="workspace-evidence" aria-label="Measured session activity"><div className="workspace-section-heading"><h3>Observed work</h3><span>This browser session · not benchmark comparisons</span></div><div className="workspace-kpis workspace-activity">
        <div><span>Prefetches completed</span><strong>{media.completed}</strong></div><div><span>Prefetched resource reads</span><strong>{media.cacheHits}</strong></div><div><span>Requests deferred</span><strong>{requests.deferred}</strong></div><div><span>Compression body savings</span><strong>{(compression.savedBytes/1024).toFixed(1)}<small> KiB</small></strong></div>
      </div></section>
      <details className="monitor-details"><summary>Network measurements</summary><NetworkSignalMetrics signals={snapshot.signals} /></details>
      <p className="fine-print">Endpoint response includes server and network delay. Risk is a heuristic, not a probability.</p>
    </>}
    {section === 'actions' && <>
      <div className="monitor-overview-heading"><div><span className="eyebrow">Intervention policies</span><h2>{optimizationEnabled ? 'Active mode' : 'Shadow mode'}</h2></div></div>
      <div className="decision"><div><span>Proposed media</span><strong>{proposedStrategy.imageQuality}</strong></div><div><span>Effective media</span><strong>{effectiveStrategy.imageQuality}</strong></div><p>{proposedStrategy.reason} {optimizationEnabled ? 'Intervention enabled.' : 'Intervention bypassed.'}</p></div>
      <section className="monitor-history" aria-label="Session activity"><h3>Recent activity</h3><p>Observed changes and counter increases, newest first. Session only.</p><ol>{[...history].reverse().map(event => <li key={event.id}><time dateTime={new Date(event.at).toISOString()}>{new Date(event.at).toLocaleTimeString()}</time><span>{event.label}</span></li>)}</ol></section>
      <div className="workspace-action-grid"><VideoMetricsPanel /><PrefetchPanel /><RequestSchedulerPanel /><CatalogSyncPanel status={syncStatus} /><CompressionPanel /><ComputationPanel status={computationStatus} /></div>
    </>}
    {section === 'recovery' && <>
      <div className="monitor-overview-heading"><div><span className="eyebrow">Continuity</span><h2>Cache &amp; recovery</h2></div></div>
      <div className="workspace-action-grid"><CachePanel /><RecoveryPanel /></div>
    </>}
  </section>;
}
