import { useEffect, useState } from 'react';
import { formatPrice } from '../products/productFormatting';
import { shoppingApi, shoppingMessage, type Order } from './shoppingApi';

export function OrdersPage({ customerId, verified, visible }: { customerId: number; verified: boolean; visible: boolean }) {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!verified || !visible) return;
    let active = true; setError('');
    shoppingApi.orders(customerId).then(data => { if (active) setOrders(data); }).catch(err => { if (active) setError(shoppingMessage(err)); });
    return () => { active = false; };
  }, [customerId, verified, visible]);
  return <section className="shopping-page" id="orders" tabIndex={-1}>
    <a className="text-link" href="#catalog">← Continue shopping</a><div className="shopping-heading"><span className="eyebrow">Your account</span><h1>Order history</h1></div>
    {!verified && <p role="status">Previously loaded orders · Read-only. Reconnect to refresh.</p>}
    {error && <p role="alert" className="shopping-error">{error}</p>}{!orders ? <p role="status">{verified ? "Loading orders…" : "Orders were not loaded before disconnecting."}</p> : orders.length === 0 ? <p>No orders yet.</p> : orders.map(order => <article className="order-history" key={order.id}>
      <div className="order-heading"><h2>Order #{order.id}</h2><span>{order.status === 'confirmed_demo' ? 'Confirmed · Demo' : order.status}</span><strong>{formatPrice(order.total_inr)}</strong></div>
      {order.items.map(item => <div className="summary-row" key={item.product_id}><a href={`#product/${encodeURIComponent(item.product_id)}`}>{item.product_id} × {item.quantity}</a><span>{formatPrice(item.unit_price_inr * item.quantity)}</span></div>)}
      {order.delivery_address && <p className="muted">Delivery to {order.delivery_address.recipient}, {order.delivery_address.city} · {order.delivery_address.postal_code}</p>}
    </article>)}
  </section>;
}
