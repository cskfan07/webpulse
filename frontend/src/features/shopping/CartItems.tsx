import { formatPrice } from '../products/productFormatting';
import type { Cart, CartLine } from './shoppingApi';

export function CartItems({ cart, busy, onChange }: { cart: Cart; busy: boolean; onChange: (item: CartLine, quantity: number) => void }) {
  return <section aria-label="Bag items" className="bag-items">
    {cart.items.map(item => <article key={item.product_id} className="bag-line">
      <div><a className="bag-name" href={`#product/${encodeURIComponent(item.product_id)}`}>{item.name}</a><p className="muted">{formatPrice(item.unit_price_inr)} each</p>{!item.available && <p className="shopping-error">Quantity unavailable</p>}</div>
      <div className="quantity-control" aria-label={`${item.name} quantity`}>
        <button type="button" aria-label={`Decrease ${item.name} quantity`} disabled={busy || item.quantity <= 1} onClick={() => onChange(item, item.quantity - 1)}>−</button>
        <span>{item.quantity}</span>
        <button type="button" aria-label={`Increase ${item.name} quantity`} disabled={busy || item.quantity >= 25 || !item.available} onClick={() => onChange(item, item.quantity + 1)}>+</button>
      </div>
      <div className="bag-line-end"><strong>{formatPrice(item.quantity * item.unit_price_inr)}</strong><button type="button" className="text-link" disabled={busy} onClick={() => onChange(item, 0)}>Remove</button></div>
    </article>)}
  </section>;
}
