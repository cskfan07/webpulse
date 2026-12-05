import type { useAccountAction } from './useAccountAction';
export function AccountActionStatus({ action }: { action: ReturnType<typeof useAccountAction> }) {
  if (!action.pending) return null;
  return <div className="account-action-status muted">
    <details><summary><span className="saved-sync-line"><svg aria-hidden="true" className="saved-sync-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 7a8 8 0 0 1 13-1l1 6M4 12l1 6a8 8 0 0 0 13-1"/></svg><span role="status">{action.busy ? 'Syncing…' : action.conflict ? 'Review required' : action.error ? 'Sync not confirmed' : action.paused ? 'Sync paused' : 'Data will sync when online'}</span></span></summary>
      <p className="muted">Pending in this tab only. Closing the tab discards the local draft; an already submitted request may have reached the server.</p>
      {action.error && <p role="alert" className="account-error">{action.error}</p>}
      <button type="button" className="text-link" disabled={!action.canRetry} onClick={action.retry}>Retry sync</button>{' · '}
      <button type="button" className="text-link" disabled={action.busy} onClick={action.discard}>Discard draft</button>
    </details>
  </div>;
}
