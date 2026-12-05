import hashlib
import json
import time
from fastapi import HTTPException
from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session
from app.modules.accounts.models import CustomerAddress
from app.modules.cart.models import CartItem
from app.modules.cart.service import lock_customer, find_cart, cart_lines
from app.modules.inventory.models import Inventory
from .models import Order, OrderItem
from .schemas import CheckoutInput, OrderOutput, OrderLine


def fingerprint(data: CheckoutInput) -> str:
    canonical = json.dumps(data.model_dump(exclude={'idempotency_key'}, exclude_none=True), sort_keys=True)
    return hashlib.sha256(canonical.encode()).hexdigest()


def serialize_order(db: Session, order: Order) -> OrderOutput:
    items = db.scalars(select(OrderItem).where(OrderItem.order_id == order.id).order_by(OrderItem.product_id))
    return OrderOutput(id=order.id, status=order.status, total_inr=order.total_inr,
                       delivery_address=order.delivery_address,
                       payment_method=order.payment_method, payment_status=order.payment_status,
                       cancellation_reason=order.cancellation_reason,
                       items=[OrderLine(product_id=i.product_id, quantity=i.quantity,
                                        unit_price_inr=i.unit_price_inr) for i in items])


def list_orders(db: Session, customer_id: int) -> list[OrderOutput]:
    orders = db.scalars(select(Order).where(Order.customer_id == customer_id).order_by(Order.id.desc()).limit(50))
    return [serialize_order(db, order) for order in orders]


def checkout(db: Session, customer_id: int, data: CheckoutInput) -> OrderOutput:
    lock_customer(db, customer_id)
    identity = fingerprint(data)
    prior = db.scalar(select(Order).where(Order.customer_id == customer_id, Order.idempotency_key == data.idempotency_key))
    if prior:
        # Missing payment method is accepted only for a matching legacy replay.
        if prior.checkout_fingerprint != identity:
            raise HTTPException(409, 'Checkout key already used for different details')
        return serialize_order(db, prior)
    if data.payment_method != 'cod':
        raise HTTPException(409, 'Refresh the storefront and select Cash on Delivery before placing an order.')
    cart = find_cart(db, customer_id)
    if not cart or cart.version != data.cart_version:
        raise HTTPException(409, 'Cart changed. Review it before checkout.')
    address = db.scalar(select(CustomerAddress).where(CustomerAddress.id == data.address_id,
                        CustomerAddress.customer_id == customer_id).with_for_update())
    if not address:
        raise HTTPException(404, 'Delivery address not found')
    items = cart_lines(db, cart.id, lock_products=True)
    if not items or not all(item.available for item in items):
        raise HTTPException(409, 'Cart is empty or contains unavailable items')
    total = sum(item.quantity * item.unit_price_inr for item in items)
    if total != data.expected_total_inr:
        raise HTTPException(409, 'Prices changed. Review your updated cart.')
    # Conditional stock writes prevent overselling, even across different carts.
    # All writes, including stock decrements, are rolled back on any failure.
    for item in items:
        result = db.execute(update(Inventory).where(Inventory.product_id == item.product_id,
                            Inventory.stock >= item.quantity).values(stock=Inventory.stock - item.quantity,
                            version=Inventory.version + 1))
        if result.rowcount != 1:
            raise HTTPException(409, 'Stock changed. Review your cart.')
    order = Order(customer_id=customer_id, idempotency_key=data.idempotency_key,
                  checkout_fingerprint=identity, status='confirmed', total_inr=total,
                  payment_method='cod', payment_status='pending', created_at=int(time.time()), updated_at=int(time.time()),
                  delivery_address={field: getattr(address, field) for field in ('recipient', 'street', 'city', 'postal_code')})
    db.add(order)
    db.flush()
    for item in items:
        db.add(OrderItem(order_id=order.id, product_id=item.product_id, quantity=item.quantity,
                         unit_price_inr=item.unit_price_inr))
    db.execute(delete(CartItem).where(CartItem.cart_id == cart.id))
    cart.version += 1
    db.flush()
    result = serialize_order(db, order)
    db.commit()
    return result
