import type { CatalogSyncStatus } from '@webpulse/core';

const interval = (ms: number | null) => ms === null ? 'Paused' : `${ms / 1000} sec`;
const time = (at: number | null) => at === null ? '—' : new Date(at).toLocaleTimeString();

export function CatalogSyncPanel({ status }: { status: CatalogSyncStatus }) {
  return <section className="prefetch-status" aria-label="Adaptive catalog synchronization">
    <h3>Catalog synchronization</h3>
    <p>{status.proposed.reason}</p>
    <dl>
      <div><dt>Proposed interval</dt><dd>{interval(status.proposed.intervalMs)}</dd></div>
      <div><dt>Effective interval</dt><dd>{interval(status.effective.intervalMs)}</dd></div>
      <div><dt>Refresh state</dt><dd>{status.running ? 'Pending / running' : status.effective.intervalMs === null ? 'Paused' : 'Waiting'}</dd></div>
      <div><dt>Next eligible attempt</dt><dd>{time(status.nextAttemptAt)}</dd></div>
      <div><dt>Last successful refresh</dt><dd>{time(status.lastSuccessAt)}</dd></div>
      <div><dt>Catalog freshness</dt><dd>{status.lastSuccessAt === null ? 'Unknown' : status.stale ? 'Stale' : 'Recently refreshed'}</dd></div>
      <div><dt>Attempts / completed</dt><dd>{status.attempts} / {status.completed}</dd></div>
      <div><dt>Failed / cancelled</dt><dd>{status.failed} / {status.cancelled}</dd></div>
      <div><dt>Recovery attempts</dt><dd>{status.recoveryAttempts}</dd></div>
    </dl>
    <p>{status.active ? 'Adaptive timing; API scheduler may defer optional reads further.' : 'Shadow mode — normal polling interval.'} Checkout always validates current price and stock.</p>
  </section>;
}
