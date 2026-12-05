import { useEffect, useState } from 'react';
import { CartItems } from './CartItems';
import { CheckoutPanel } from './CheckoutPanel';
import { shoppingApi, shoppingMessage, type CartLine, type Order } from './shoppingApi';
import { formatPrice } from '../products/productFormatting';
import { useCartRecovery } from '../recovery/CartRecoveryProvider';
import { RecoveryNotice } from '../recovery/RecoveryNotice';

export function CartPage() {
  const recovery = useCartRecovery();
  const cart = recovery.cart;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [checkoutLocked, setCheckoutLocked] = useState(false);
  const [order, setOrder] = useState<Order | null>(null);
  async function refresh() {
    setBusy(true); setError('');
    try { await recovery.refresh(); }
    catch (err) { setError(shoppingMessage(err)); }
    finally { setBusy(false); }
  }
  useEffect(() => { if (recovery.verified && (!recovery.base || !recovery.unavailable)) void refresh(); }, [recovery.verified]);
  async function change(item: CartLine, quantity: number) {
    if (!cart || recovery.editBlockReason || busy || checkoutLocked) return;
    setBusy(true); setError('');
    try {
      if (recovery.draft || recovery.unavailable && recovery.enabled) await recovery.queue(item, quantity);
      else {
        if (!recovery.canWriteOnline()) throw new Error('Connection changed. Try again.');
        recovery.setBase(await shoppingApi.change(item.product_id, quantity, cart.version, recovery.customerId ?? undefined));
      }
    } catch (err) { setError(err instanceof Error ? err.message : shoppingMessage(err)); }
    finally { setBusy(false); }
  }
  const blocked = Boolean(recovery.editBlockReason) || busy || checkoutLocked;
  const checkoutBlocked = !recovery.verified || Boolean(recovery.draft) || recovery.unavailable || (recovery.enabled && !recovery.ready) || recovery.busy || recovery.reading;
  return <section className="shopping-page" id="cart" tabIndex={-1}>
    <a className="text-link" href="#catalog">← Continue shopping</a>
    <div className="shopping-heading"><span className="eyebrow">Your selection</span><h1>Shopping bag</h1></div>
    {order ? <div className="order-confirmation" role="status"><span className="eyebrow">Order confirmed</span><h2>Thank you for your order.</h2><p>Order #{order.id} · {formatPrice(order.total_inr)}. Payment: {order.payment_method === 'cod' ? 'Cash on delivery' : 'Legacy demo'}. No online payment was taken.</p><a className="shopping-primary" href="#orders">View your orders</a></div> : <>
      <RecoveryNotice />
      {error && <div role="alert" className="shopping-error"><p>{error}</p><button type="button" className="secondary-button" disabled={busy || checkoutLocked || recovery.busy || recovery.unavailable} onClick={() => void refresh()}>Refresh bag</button></div>}
      {!cart && !error && <p role="status">{busy ? 'Loading your bag…' : 'Load your bag when connected.'} {!busy && <button className="text-link" onClick={() => void refresh()}>Refresh bag</button>}</p>}
      {cart && recovery.editBlockReason && <p className="muted" role="status">{recovery.editBlockReason}</p>}
      {cart && (cart.items.length ? <div className="shopping-layout"><CartItems cart={cart} busy={blocked} onChange={(item, quantity) => void change(item, quantity)} />{checkoutBlocked && !checkoutLocked ? <aside className="checkout-summary"><h2>Checkout paused</h2><p>Reconnect and resolve pending bag changes before placing an order.</p></aside> : <CheckoutPanel cart={cart} locked={busy || checkoutLocked || checkoutBlocked} connectionVerified={recovery.verified && !recovery.unavailable} customerId={recovery.customerId} onLock={setCheckoutLocked} onComplete={value => { recovery.setBase(null); setOrder(value); }} onRefresh={() => void refresh()} />}</div> : <div className="order-confirmation"><h2>Your bag is empty.</h2><a className="shopping-primary" href="#catalog">Explore the collection</a></div>)}
    </>}
  </section>;
}
