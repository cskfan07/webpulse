"""Server-authoritative COD fulfillment and inventory restoration."""
import time
from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.orm import Session
from app.modules.inventory.models import Inventory
from .models import Order, OrderItem

NEXT_STATUS = {'confirmed': 'processing', 'processing': 'packed', 'packed': 'shipped', 'shipped': 'delivered'}
CANCELLABLE = {'confirmed', 'processing', 'packed'}


def available_actions(order: Order) -> dict[str, str]:
    if order.payment_method != 'cod':
        return {}
    actions = {}
    if order.status in NEXT_STATUS and order.payment_status == 'pending':
        next_status = NEXT_STATUS[order.status]
        actions[next_status] = 'Mark ' + next_status
    if order.status in CANCELLABLE and order.payment_status == 'pending':
        actions['cancelled'] = 'Cancel order'
    if order.status == 'delivered' and order.payment_status == 'pending':
        actions['collect'] = 'Confirm cash received'
    return actions


def apply_action(db: Session, order_id: int, version: int, action: str, reason: str = '') -> None:
    order = db.get(Order, order_id)
    if order is None:
        raise HTTPException(404, 'Order not found')
    if order.version != version:
        raise HTTPException(409, 'Order changed. Reopen the order before trying again.')
    if action not in available_actions(order):
        raise HTTPException(409, 'This action is not allowed for the current order state.')
    reason = reason.strip()
    if action == 'cancelled' and not 1 <= len(reason) <= 300:
        raise HTTPException(422, 'Enter a cancellation reason (1–300 characters).')
    values = {'version': Order.version + 1, 'updated_at': int(time.time())}
    if action == 'collect':
        values['payment_status'] = 'collected'
    else:
        values['status'] = action
        if action == 'cancelled':
            values.update(payment_status='cancelled', cancellation_reason=reason)
    # The conditional write wins once, even if multiple operators submit the same form.
    result = db.execute(update(Order).where(Order.id == order_id, Order.version == version,
        Order.status == order.status, Order.payment_status == order.payment_status,
        Order.payment_method == 'cod').values(**values))
    if result.rowcount != 1:
        raise HTTPException(409, 'Order changed. Reopen the order before trying again.')
    if action == 'cancelled':
        for item in db.scalars(select(OrderItem).where(OrderItem.order_id == order_id).order_by(OrderItem.product_id)):
            restored = db.execute(update(Inventory).where(Inventory.product_id == item.product_id)
                .values(stock=Inventory.stock + item.quantity, version=Inventory.version + 1))
            if restored.rowcount != 1:
                raise HTTPException(409, 'Inventory record missing. Cancellation was not applied.')
    db.commit()
