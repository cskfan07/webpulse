import { useCartRecovery } from './CartRecoveryProvider';
export function RecoveryPanel() {
  const r = useCartRecovery();
  return <section className="signal-section" aria-label="Offline recovery metrics"><h3>Offline cart recovery</h3><div className="metrics">
    <div><span>Draft edits</span><strong>{r.draft?.edits.length ?? 0}</strong></div>
    <div><span>State</span><strong>{r.customerId === null ? 'Sign in required' : r.busy ? 'Working' : r.draft?.phase ?? (r.ready ? 'Idle' : 'Loading')}</strong></div>
    <div><span>Confirmed recoveries</span><strong>{r.completed}</strong></div><div><span>Automatic replay</span><strong>{r.enabled && r.reachable ? 'Eligible' : 'Paused'}</strong></div>
  </div>{r.draft && <a className="text-link" href="#cart">Review local draft</a>}</section>;
}
