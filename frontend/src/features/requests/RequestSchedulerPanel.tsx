import { useSyncExternalStore } from 'react';
import { publicRequestScheduler } from './publicRequestScheduler';

export function RequestSchedulerPanel() {
  const status = useSyncExternalStore(publicRequestScheduler.subscribe, publicRequestScheduler.getSnapshot);
  return <section className="prefetch-status" aria-label="Adaptive public API scheduler">
    <h3>API scheduling</h3>
    <p>{status.reason} {status.active ? 'Adaptive public reads.' : 'Shadow mode — requests bypass scheduling.'}</p>
    <dl>
      <div><dt>Proposed background policy</dt><dd>{status.proposedDeferral ? 'Defer' : 'Allow'}</dd></div>
      <div><dt>Effective background policy</dt><dd>{!status.active ? 'Bypass' : status.proposedDeferral ? 'Defer' : 'Allow'}</dd></div>
      <div><dt>Running / queued</dt><dd>{status.running} / {status.queued}</dd></div>
      <div><dt>Deferred / coalesced</dt><dd>{status.deferred} / {status.coalesced}</dd></div>
      <div><dt>Dispatched / completed</dt><dd>{status.dispatched} / {status.completed}</dd></div>
      <div><dt>Failed / cancelled / expired</dt><dd>{status.failed} / {status.cancelled} / {status.expired}</dd></div>
    </dl>
    <p>Public catalog reads only. Account and checkout requests bypass this scheduler.</p>
  </section>;
}
