import { useSyncExternalStore } from 'react';
import { publicMediaManager } from './publicMediaManager';

export function PrefetchPanel() {
  const status = useSyncExternalStore(publicMediaManager.subscribe, publicMediaManager.getSnapshot);
  return <section className="prefetch-status" aria-label="Proactive media management">
    <h3>Proactive resources</h3>
    <p>{status.plan.reason} {!status.active && 'Shadow mode — no speculative downloads.'}</p>
    <dl>
      <div><dt>Proposed resource</dt><dd>{status.plan.candidate?.path.split('/').at(-1) ?? 'None'}</dd></div>
      <div><dt>Per-attempt budget</dt><dd>{(status.plan.budgetBytes / 1024).toFixed(1)} KiB</dd></div>
      <div><dt>Executor</dt><dd>{status.running ? 'Downloading' : status.active ? 'Idle' : 'Bypassed'}</dd></div>
      <div><dt>Completed / cancelled / failed</dt><dd>{status.completed} / {status.cancelled} / {status.failed}</dd></div>
      <div><dt>Read body bytes</dt><dd>{status.bodyBytes.toLocaleString()} B</dd></div>
      <div><dt>Cached images / reads</dt><dd>{status.cachedImages} / {status.cacheHits}</dd></div>
      <div><dt>Memory cache</dt><dd>{(status.cacheBytes / 1024).toFixed(2)} KiB</dd></div>
    </dl>
    <p>{status.lastAction} Body bytes exclude protocol overhead; cache reads are not measured time savings.</p>
  </section>;
}
