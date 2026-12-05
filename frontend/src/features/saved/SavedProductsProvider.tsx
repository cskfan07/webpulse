import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { EngineSnapshot } from '@webpulse/core';
import { AccountError } from '../account/accountApi';
import { savedApi } from './savedApi';
import { editSaved, expired, previewSaved, type SavedDraft, type SavedState } from './savedPolicy';
import { loadSavedDraft, replaceSavedDraft } from './savedStore';

function useController(customerId: number | null, verified: boolean, snapshot: EngineSnapshot) {
  const [base, setBase] = useState<SavedState | null>(null);
  const [draft, setDraft] = useState<SavedDraft | null>(null);
  const [reading, setReading] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const alive = useRef(true); const lock = useRef(false); const attempted = useRef('');
  const enabled = snapshot.optimizationEnabled;
  const online = navigator.onLine && snapshot.latestSample?.reachable !== false;
  const reachable = verified && online;
  const automatic = reachable && snapshot.latestSample?.reachable === true && snapshot.prediction.state === 'healthy' && !snapshot.forecast.preventiveActionRecommended;
  const settings = useRef({ enabled, reachable, automatic }); settings.current = { enabled, reachable, automatic };
  useEffect(() => {
    alive.current = true;
    if (customerId !== null) loadSavedDraft(customerId).then(value => { if (alive.current) { setDraft(value); setReady(true); } }).catch(() => { if (alive.current) setMessage('Local saved-product storage unavailable. Turn optimization off for online saves.'); });
    return () => { alive.current = false; };
  }, [customerId]);
  // Load only the small saved list, never product media, private profile or addresses.
  // Revalidate once on sign-in/reconnect before allowing writes.
  useEffect(() => {
    if (customerId === null || !reachable) { setReading(false); return; }
    let active = true; setReading(true);
    savedApi.read(customerId).then(value => { if (active) setBase(old => old && old.version > value.version ? old : value); }).catch(err => { if (active) setMessage(err instanceof AccountError ? err.message : 'Saved products unavailable. Reconnect or refresh.'); }).finally(() => { if (active) setReading(false); });
    return () => { active = false; };
  }, [customerId, reachable]);
  async function replay(manual = false) {
    if (customerId === null || !draft || !enabled || !reachable || !base || reading || lock.current || expired(draft, Date.now()) || draft.phase === 'conflict' || (!manual && !automatic)) return;
    lock.current = true; setBusy(true); setMessage('Synchronizing saved products…');
    let frozen = draft;
    try {
      if (draft.phase === 'pending') {
        frozen = { ...draft, phase: 'frozen', revision: draft.revision + 1 };
        await replaceSavedDraft(customerId, draft, frozen);
        if (alive.current) setDraft(frozen);
      }
      if (!alive.current || !settings.current.enabled || !settings.current.reachable || (!manual && !settings.current.automatic)) return;
      const result = await savedApi.write(customerId, frozen.version, frozen.edits);
      await replaceSavedDraft(customerId, frozen, null);
      if (alive.current) { setBase(result); setDraft(null); setMessage('Saved products synchronized.'); }
    } catch (err) {
      if (err instanceof AccountError && [409, 422].includes(err.status)) {
        const conflict: SavedDraft = { ...frozen, phase: 'conflict', revision: frozen.revision + 1 };
        try { await replaceSavedDraft(customerId, frozen, conflict); if (alive.current) setDraft(conflict); } catch { /* CAS prevents overwriting another tab */ }
      }
      if (alive.current) setMessage(err instanceof AccountError ? err.message : 'Sync not confirmed. Retry after reconnecting.');
    } finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  useEffect(() => {
    if (!automatic || !enabled) { attempted.current = ''; return; }
    if (!ready || !base || !draft || reading || busy || draft.phase === 'conflict' || expired(draft, Date.now()) || attempted.current === draft.operation_id) return;
    attempted.current = draft.operation_id; void replay();
  }, [automatic, enabled, ready, base, draft, busy, reading]);
  async function change(productId: string, saved: boolean) {
    if (customerId === null || !base || (reachable && reading) || lock.current || (!enabled && (!reachable || draft)) || (enabled && !ready)) return;
    lock.current = true; setBusy(true); setMessage('');
    try {
      if (!enabled) {
        const result = await savedApi.write(customerId, base.version, [{ product_id: productId, saved }]);
        if (alive.current) { setBase(result); setMessage('Saved list updated.'); }
      } else {
        const next = editSaved(draft, customerId, base.version, { product_id: productId, saved }, crypto.randomUUID(), Date.now());
        if (previewSaved(base, next).length > 100) throw new Error('Saved product limit reached (100).');
        await replaceSavedDraft(customerId, draft, next);
        if (alive.current) { setDraft(next); setMessage('Saved on this device · Awaiting synchronization.'); }
      }
    } catch (err) { if (alive.current) setMessage(err instanceof Error ? err.message : 'Unable to save product.'); }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  async function discard() {
    if (customerId === null || !draft || lock.current) return;
    lock.current = true; setBusy(true);
    try {
      await replaceSavedDraft(customerId, draft, null);
      if (alive.current) { setDraft(null); setMessage('Pending changes discarded.'); }
      if (settings.current.reachable) { const result = await savedApi.read(customerId); if (alive.current) setBase(result); }
      else if (alive.current) setBase(null);
    } catch (err) { if (alive.current) setMessage(err instanceof Error ? err.message : 'Unable to discard changes.'); }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  const stale = draft && expired(draft, Date.now());
  const ids = base ? previewSaved(base, enabled && !stale ? draft : null) : [];
  return { base, ids, draft, busy, message, enabled, reachable, automatic, stale, change, replay, discard, canEdit: customerId !== null && Boolean(base) && !busy && (!reachable || !reading) && (enabled ? ready : reachable && !draft) && !stale && (!draft || draft.phase === 'pending' && draft.version === base?.version) };
}
const Context = createContext<ReturnType<typeof useController> | null>(null);
export function SavedProductsProvider({ customerId, verified, snapshot, children }: { customerId: number | null; verified: boolean; snapshot: EngineSnapshot; children: ReactNode }) {
  return <Context.Provider value={useController(customerId, verified, snapshot)}>{children}</Context.Provider>;
}
export function useSavedProducts() { const value = useContext(Context); if (!value) throw new Error('Saved products provider missing'); return value; }
