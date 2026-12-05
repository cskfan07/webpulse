import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { EngineSnapshot } from '@webpulse/core';
import { shoppingApi, ShoppingError, type Cart, type CartLine } from '../shopping/shoppingApi';
import { bagEditBlockReason, editDraft, isDraftExpired, previewCart, type CartDraft } from './draftPolicy';
import { loadDraft, replaceDraft } from './draftStore';
import { BagSyncToast } from './BagSyncToast';

function useController(customerId: number | null, verified: boolean, snapshot: EngineSnapshot) {
  const [base, storeBase] = useState<Cart | null>(null);
  const baseEpoch = useRef(0);
  function setBase(value: Cart | null) { baseEpoch.current++; storeBase(value); }
  const [draft, setDraft] = useState<CartDraft | null>(null);
  const [known, setKnown] = useState<CartLine[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const readFlight = useRef<{ promise: Promise<Cart>; controller: AbortController } | null>(null);
  const [message, setMessage] = useState('');
  const [completed, setCompleted] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);
  const lock = useRef(false);
  const alive = useRef(true);
  const lastAttempt = useRef('');
  const enabled = snapshot.optimizationEnabled;
  const unavailable = !online || snapshot.latestSample?.reachable === false;
  const reachable = verified && online && snapshot.latestSample?.reachable === true && snapshot.prediction.state === 'healthy' && !snapshot.forecast.preventiveActionRecommended;
  const settings = useRef({ enabled, reachable, verified, unavailable });
  settings.current = { enabled, reachable, verified, unavailable };
  useEffect(() => {
    alive.current = true;
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update); window.addEventListener('offline', update);
    if (customerId !== null) loadDraft(customerId).then(value => { if (alive.current) { setDraft(value); setReady(true); } }).catch(() => { if (alive.current) { setStorageFailed(true); setMessage('Offline draft storage unavailable. Turn optimization off for normal online shopping.'); } });
    return () => { alive.current = false; readFlight.current?.controller.abort(); window.removeEventListener('online', update); window.removeEventListener('offline', update); };
  }, [customerId]);
  function refresh(): Promise<Cart> {
    if (customerId === null || !settings.current.verified || settings.current.unavailable || !navigator.onLine) return Promise.reject(new Error('Reconnect to load your bag.'));
    if (readFlight.current) return readFlight.current.promise;
    const epoch = baseEpoch.current;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    setReading(true);
    const promise = shoppingApi.cart(customerId, controller.signal).then(cart => {
      if (alive.current && baseEpoch.current === epoch) setBase(cart);
      return cart;
    }).finally(() => {
      clearTimeout(timer);
      if (readFlight.current?.controller === controller) {
        readFlight.current = null;
        if (alive.current) setReading(false);
      }
    });
    readFlight.current = { promise, controller };
    return promise;
  }
  // Prime only the authenticated cart snapshot, in memory, without requiring a
  // visit to the bag. A failed initialization does not create an empty cart.
  // Reconnect or a manual online add can retry; do not poll on probe updates.
  const needsBase = base === null;
  useEffect(() => {
    if (customerId === null || !verified || unavailable || !needsBase) return;
    void refresh().catch(() => { /* explicit online actions can retry */ });
  }, [customerId, verified, unavailable, needsBase]);
  useEffect(() => { if (unavailable) readFlight.current?.controller.abort(); }, [unavailable]);
  function canWriteOnline() {
    return alive.current && settings.current.verified && !settings.current.unavailable && navigator.onLine;
  }
  async function queue(item: CartLine, quantity: number) {
    if (!enabled || !ready || !base || customerId === null || lock.current || reading || navigator.onLine && snapshot.latestSample?.reachable !== false && !draft) throw new Error('Offline editing requires an initialized bag and unavailable connection');
    lock.current = true; setBusy(true);
    try {
      const next = editDraft(draft, customerId, base.version, { product_id: item.product_id, quantity }, crypto.randomUUID(), Date.now());
      await replaceDraft(customerId, draft, next);
      if (alive.current) { setDraft(next); setKnown(old => [...old.filter(x => x.product_id !== item.product_id), item]); setMessage('Saved on this device. Not yet synchronized.'); }
    } finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  async function replay(manual = false) {
    if (!draft || customerId === null || !verified || lock.current || reading || !online || !enabled || draft.phase === 'conflict' || isDraftExpired(draft, Date.now()) || (!manual && !reachable)) return;
    lock.current = true; setBusy(true); setMessage('Synchronizing bag…');
    let frozen = draft;
    try {
      if (draft.phase === 'pending') {
        frozen = { ...draft, phase: 'frozen', revision: draft.revision + 1 };
        await replaceDraft(customerId, draft, frozen);
        if (alive.current) setDraft(frozen);
      }
      // Once frozen, the request identity and body never change, even after a lost response.
      if (!alive.current || !settings.current.enabled || !settings.current.verified || (!manual && !settings.current.reachable)) return;
      const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 8000);
      let cart: Cart;
      try { cart = await shoppingApi.recover(frozen, controller.signal); } finally { clearTimeout(timer); }
      await replaceDraft(customerId, frozen, null);
      if (alive.current) { setBase(cart); setDraft(null); setCompleted(n => n + 1); setMessage(''); }
    } catch (err) {
      if (err instanceof ShoppingError && [409, 422].includes(err.status)) {
        const conflict = { ...frozen, phase: 'conflict' as const, revision: frozen.revision + 1 };
        try { await replaceDraft(customerId, frozen, conflict); if (alive.current) setDraft(conflict); } catch { /* another tab owns the draft */ }
      }
      if (alive.current) setMessage(err instanceof ShoppingError ? err.message : 'Recovery not confirmed. Retry the same draft after reconnecting.');
    } finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  useEffect(() => {
    if (!reachable || !enabled) { lastAttempt.current = ''; return; }
    if (!draft || draft.phase === 'conflict' || isDraftExpired(draft, Date.now()) || busy || reading) return;
    if (lastAttempt.current === draft.operation_id) return;
    lastAttempt.current = draft.operation_id;
    void replay();
  }, [reachable, enabled, draft, busy, reading]);
  async function discard() {
    if (!draft || customerId === null || lock.current) return;
    lock.current = true; setBusy(true);
    try { await replaceDraft(customerId, draft, null); if (alive.current) { setDraft(null); setMessage('Local draft discarded. Refresh your bag to see server state.'); setBase(null); } }
    catch { if (alive.current) setMessage('Unable to discard draft. Reload after reconnecting.'); }
    finally { lock.current = false; if (alive.current) setBusy(false); }
  }
  const cart = base ? previewCart(base, enabled && draft && !isDraftExpired(draft, Date.now()) ? draft : null, known) : null;
  const editBlockReason = bagEditBlockReason({ verified, unavailable, enabled, ready, storageFailed, busy, reading, base, draft }, Date.now());
  return { customerId, verified, base, cart, draft, ready, busy, reading, message, completed, online, enabled, reachable, refresh, queue, replay, discard, setBase, setMessage, unavailable, editBlockReason, canWriteOnline };
}
const Context = createContext<ReturnType<typeof useController> | null>(null);
export function CartRecoveryProvider({ customerId, verified, snapshot, children }: { customerId: number | null; verified: boolean; snapshot: EngineSnapshot; children: ReactNode }) {
  const controller = useController(customerId, verified, snapshot);
  return <Context.Provider value={controller}>{children}{controller.completed > 0 && <BagSyncToast key={controller.completed} />}</Context.Provider>;
}
export function useCartRecovery() { const value = useContext(Context); if (!value) throw new Error('Cart recovery provider missing'); return value; }
