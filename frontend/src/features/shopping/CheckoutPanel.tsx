import { useEffect, useState } from 'react';
import { accountApi, type Address } from '../account/accountApi';
import { formatPrice } from '../products/productFormatting';
import { shoppingApi, ShoppingError, shoppingMessage, type Cart, type CheckoutInput, type Order } from './shoppingApi';

export function CheckoutPanel({ cart, locked, connectionVerified, customerId, onLock, onComplete, onRefresh }: { cart: Cart; locked: boolean; connectionVerified: boolean; customerId: number | null; onLock: (value: boolean) => void; onComplete: (order: Order) => void; onRefresh: () => void }) {
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState<CheckoutInput | null>(null);
  useEffect(() => {
    let active = true;
    accountApi.addresses(customerId ?? undefined).then(data => { if (active) { setAddresses(data); setAddressId(data[0] ? String(data[0].id) : ''); } })
      .catch(() => { if (active) setError('Unable to load addresses. Reload when connected.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  async function confirm() {
    if (!connectionVerified || busy || (!attempt && (!addressId || locked))) return;
    const data: CheckoutInput = attempt ?? { payment_method: 'cod', cart_version: cart.version, expected_total_inr: cart.total_inr, address_id: Number(addressId), idempotency_key: crypto.randomUUID() };
    setAttempt(data); setBusy(true); onLock(true); setError('');
    try { const order = await shoppingApi.checkout(data, customerId ?? undefined); setAttempt(null); onComplete(order); }
    catch (err) {
      // A lost response may mean the server committed. Keep the original key for retry.
      if (err instanceof ShoppingError && [400, 401, 403, 404, 409, 422].includes(err.status)) {
        setAttempt(null); onLock(false); setError(shoppingMessage(err)); onRefresh();
      } else { setError('Order result is uncertain. Retry this same request or check your orders before placing another.'); }
    } finally { setBusy(false); }
  }
  return <aside className="checkout-summary" aria-labelledby="checkout-title">
    <span className="eyebrow">Order summary</span><h2 id="checkout-title">Review & confirm</h2>
    <div className="summary-row"><span>Subtotal</span><strong>{formatPrice(cart.total_inr)}</strong></div>
    <div className="summary-row"><span>Delivery (demo)</span><span>Free</span></div>
    <div className="summary-row summary-total"><span>Total</span><strong>{formatPrice(cart.total_inr)}</strong></div>
    <label className="checkout-address">Delivery address
      <select value={addressId} disabled={loading || locked || !addresses.length} onChange={e => setAddressId(e.target.value)}><option value="" disabled>Select address</option>{addresses.map(address => <option key={address.id} value={address.id}>{address.recipient} · {address.city} · {address.postal_code}</option>)}</select>
    </label>
    {!addresses.length && !loading && <a className="text-link" href="#account">Add a delivery address</a>}
    <fieldset className="checkout-payment"><legend>Payment method</legend><label><input type="radio" name="payment-method" checked readOnly /> Cash on delivery (COD)</label><p className="muted">No online payment. This is a demonstration store; no real shipment or cash collection is arranged.</p></fieldset>
    <button type="button" className="shopping-primary" disabled={!connectionVerified || busy || (!attempt && (locked || loading || !addressId || cart.items.some(item => !item.available) || !cart.items.length))} onClick={() => void confirm()}>{busy ? 'Confirming…' : attempt ? 'Retry same checkout' : 'Place COD order'}</button>
    {error && <p role="alert" className="shopping-error">{error}</p>}
    {attempt && <a className="text-link" href="#orders">Check order history</a>}
  </aside>;
}
