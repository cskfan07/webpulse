import { useCartRecovery } from './CartRecoveryProvider';
import { isDraftExpired } from './draftPolicy';
export function RecoveryNotice() {
  const r = useCartRecovery();
  const draft = r.draft;
  if (!draft && !r.message && !r.unavailable) return null;
  const expired = draft && isDraftExpired(draft, Date.now());
  return <section className="bag-recovery" aria-label="Bag recovery">
    <div><span className="eyebrow">LOCAL BAG DRAFT</span><h2>{draft ? expired ? 'Draft expired' : draft.phase === 'conflict' ? 'Review required' : 'Changes awaiting sync' : r.unavailable ? 'Connection unavailable' : 'Recovery status'}</h2>
      <p role="status">{r.message || (draft ? 'Quantities are local intentions, not reserved stock.' : 'Checkout needs an active connection.')}</p></div>
    {draft && <><ul>{draft.edits.map(edit => <li key={edit.product_id}>{edit.product_id}: {edit.quantity === 0 ? 'remove' : `quantity ${edit.quantity}`}</li>)}</ul>
      <p className="muted">{expired ? 'Discard this expired draft and review your current bag.' : draft.phase === 'conflict' ? 'Server changes were not overwritten. Discard this draft and review the current bag before editing again.' : 'No order or payment will be submitted automatically.'}</p>
      {!r.enabled && <p>Optimization is off. Enable it to resume synchronization, or discard the draft.</p>}
      <div className="bag-recovery-actions"><button className="secondary-button" disabled={!r.verified || !r.enabled || !r.online || r.busy || Boolean(expired) || draft.phase === 'conflict'} onClick={() => void r.replay(true)}>Retry sync</button>
      <button className="text-link" disabled={r.busy} onClick={() => { if (window.confirm('Discard local draft? This cannot undo any server change already committed.')) void r.discard(); }}>Discard draft</button></div></>}
  </section>;
}
