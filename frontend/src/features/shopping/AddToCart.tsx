import { useId, useState } from 'react';
import { shoppingApi, shoppingMessage } from './shoppingApi';
import { useCartRecovery } from '../recovery/CartRecoveryProvider';

export function AddToCart({ productId, name, price, available, signedIn }: { productId: string; name: string; price: number; available: boolean; signedIn: boolean }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [added, setAdded] = useState(false);
  const hintId = useId();
  const recovery = useCartRecovery();
  const pendingEdit = recovery.enabled && recovery.draft?.phase === 'pending' && recovery.draft.version === recovery.base?.version ? recovery.draft.edits.find(edit => edit.product_id === productId) : undefined;
  const quantity = pendingEdit?.quantity ?? recovery.cart?.items.find(item => item.product_id === productId)?.quantity ?? 0;
  const reason = !available ? 'Product is out of stock.' : busy ? '' : recovery.editBlockReason || (quantity >= 25 ? 'Maximum 25 units per product.' : '');
  const pending = recovery.draft?.edits.some(edit => edit.product_id === productId) && recovery.enabled && !recovery.editBlockReason;
  async function add() {
    if (busy || reason || !signedIn) return;
    setBusy(true); setMessage(''); setAdded(false);
    try {
      if (recovery.draft || recovery.enabled && recovery.unavailable) {
        if (!recovery.cart) throw new Error('Connect once to prepare your bag.');
        const next = quantity + 1;
        await recovery.queue({ product_id: productId, name, unit_price_inr: price, available, quantity: next }, next);
      } else {
        const cart = await recovery.refresh();
        if (!recovery.canWriteOnline()) throw new Error('Connection changed. Try again.');
        const next = (cart.items.find(item => item.product_id === productId)?.quantity ?? 0) + 1;
        if (next > 25) throw new Error('Maximum 25 units per product.');
        recovery.setBase(await shoppingApi.change(productId, next, cart.version, recovery.customerId ?? undefined));
        setMessage('Added to your bag.');
      }
      setAdded(true);
    } catch (error) { setMessage(error instanceof Error ? error.message : shoppingMessage(error)); }
    finally { setBusy(false); }
  }
  return <div className="purchase-actions">
    {signedIn ? <button type="button" className="shopping-primary" disabled={busy || Boolean(reason)} aria-describedby={reason || pending ? hintId : undefined} onClick={() => void add()}>{busy ? 'Adding…' : available ? 'Add to bag' : 'Unavailable'}</button> : <a className="shopping-primary" href="#account">Sign in to shop</a>}
    {signedIn && reason && <p id={hintId} className="muted" role="status">{reason}</p>}
    {signedIn && !reason && pending && <p id={hintId} className="saved-sync-line muted" role="status"><svg aria-hidden="true" className="saved-sync-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 7a8 8 0 0 1 13-1l1 6M4 12l1 6a8 8 0 0 0 13-1"/></svg><span>Data will sync when online</span></p>}
    {(message || added) && <p role="status">{message} {added && <a className="text-link" href="#cart">View bag</a>}</p>}
  </div>;
}
