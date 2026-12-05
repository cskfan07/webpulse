from datetime import datetime, timezone
from .pages import e, page
from app.modules.orders.fulfillment import available_actions

LABELS = {'confirmed': 'Confirmed', 'processing': 'Processing', 'packed': 'Packed', 'shipped': 'Shipped',
          'delivered': 'Delivered', 'cancelled': 'Cancelled', 'confirmed_demo': 'Legacy demo', 'pending': 'Pending'}
PAYMENT = {'pending': 'Cash due', 'collected': 'Cash received', 'cancelled': 'Cancelled', 'not_applicable': 'Demo / no payment'}


def date_label(timestamp):
    return datetime.fromtimestamp(timestamp, timezone.utc).strftime('%d %b %Y, %H:%M UTC') if timestamp is not None else 'Not recorded'


def order_list(records, counts, selected, offset, more):
    filters = ''.join(f'<option value="{e(key)}"{" selected" if selected == key else ""}>{e(label)}</option>' for key, label in [('', 'All orders'), *LABELS.items()])
    rows = ''.join(f'<tr><td><a href="/admin/orders/{order.id}">#{order.id}</a></td><td>{e(customer.display_name)}</td><td>{e(LABELS.get(order.status, order.status))}</td><td>{e(PAYMENT.get(order.payment_status, order.payment_status))}</td><td>₹{order.total_inr:,}</td><td>{e(date_label(order.created_at))}</td></tr>' for order, customer in records)
    cards = ''.join(f'<div class="panel"><span class="muted">{e(label)}</span><h2>{value}</h2></div>' for label, value in counts.items())
    previous = f'<a href="/admin/orders?status={e(selected)}&amp;offset={max(0, offset-50)}">Previous</a>' if offset else ''
    following = f'<a href="/admin/orders?status={e(selected)}&amp;offset={offset+50}">Next</a>' if more else ''
    return page('Orders', f'<div class="toolbar"><div><h1>Order management</h1><p>Review new orders and record fulfillment or COD collection.</p></div><a class="button" href="/admin/orders">Refresh orders</a></div><div class="grid">{cards}</div><section class="panel"><form method="get" action="/admin/orders"><label for="status">Filter status</label><select name="status" id="status">{filters}</select><p><button>Apply filter</button></p></form><div class="scroll"><table><thead><tr><th>Order</th><th>Customer</th><th>Status</th><th>Payment</th><th>Total</th><th>Placed</th></tr></thead><tbody>{rows or "<tr><td colspan=6>No orders found.</td></tr>"}</tbody></table></div><p class="toolbar">{previous}{following}</p></section>')


def order_detail(order, customer, items, saved=False):
    address = order.delivery_address or {}
    address_html = ''.join(f'<p>{e(address.get(key, ""))}</p>' for key in ('recipient', 'street', 'city', 'postal_code')) if address else '<p>No address snapshot.</p>'
    lines = ''.join(f'<tr><td>{e(name)}<br><small>{e(item.product_id)}</small></td><td>{item.quantity}</td><td>₹{item.unit_price_inr:,}</td><td>₹{item.quantity*item.unit_price_inr:,}</td></tr>' for item, name in items)
    forms = ''
    for action, label in available_actions(order).items():
        reason = '<label for="reason">Cancellation reason</label><textarea id="reason" name="reason" maxlength="300" required></textarea><p class="muted">Stock will be returned once.</p>' if action == 'cancelled' else ''
        note = '<p class="muted">Only confirm after cash is actually received. This does not process a payment.</p>' if action == 'collect' else ''
        forms += f'<form method="post" action="/admin/orders/{order.id}"><input type="hidden" name="version" value="{order.version}"><input type="hidden" name="action" value="{e(action)}">{reason}{note}<p><button>{e(label)}</button></p></form>'
    note = '<p class="notice">Order updated.</p>' if saved else ''
    cancelled = f'<p>Cancellation reason: {e(order.cancellation_reason)}</p>' if order.cancellation_reason else ''
    return page(f'Order #{order.id}', f'<a href="/admin/orders">← All orders</a><h1>Order #{order.id}</h1>{note}<p>{e(LABELS.get(order.status, order.status))} · {e(PAYMENT.get(order.payment_status, order.payment_status))}</p><p class="muted">Placed: {e(date_label(order.created_at))} · Updated: {e(date_label(order.updated_at))}</p>{cancelled}<div class="grid"><section class="panel"><h2>Customer</h2><p>{e(customer.display_name)}</p><p>{e(customer.email)}</p></section><section class="panel"><h2>Delivery address</h2>{address_html}</section></div><section class="panel scroll"><h2>Items</h2><table><thead><tr><th>Product</th><th>Quantity</th><th>Unit price</th><th>Subtotal</th></tr></thead><tbody>{lines}</tbody></table><h2>Total: ₹{order.total_inr:,}</h2><p>Payment method: {"Cash on delivery" if order.payment_method == "cod" else "Legacy demo"}</p></section><section class="panel"><h2>Order actions</h2>{forms or "<p>No further actions are available.</p>"}</section>')
