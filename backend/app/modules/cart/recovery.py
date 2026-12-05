"""Atomic, version-checked recovery of explicit cart quantity intents."""
import hashlib
import json
from fastapi import HTTPException
from sqlalchemy.orm import Session
from app.modules.inventory.models import Inventory
from app.modules.products.models import ProductRecord
from .models import Cart, CartItem, CartRecoveryReceipt
from .schemas import CartRecoveryInput, CartOutput
from .service import lock_customer, find_cart, cart_lines, read_cart


def recover_cart(db: Session, customer_id: int, data: CartRecoveryInput) -> CartOutput:
    if data.customer_id != customer_id:
        raise HTTPException(403, 'Draft belongs to a different account')
    lock_customer(db, customer_id)
    fingerprint = hashlib.sha256(json.dumps(data.model_dump(exclude={'operation_id'}), sort_keys=True).encode()).hexdigest()
    receipt = db.get(CartRecoveryReceipt, (customer_id, data.operation_id))
    if receipt:
        if receipt.fingerprint != fingerprint:
            raise HTTPException(409, 'Recovery identity already used for different edits')
        return read_cart(db, customer_id)
    cart = find_cart(db, customer_id)
    if data.version != (cart.version if cart else 0):
        raise HTTPException(409, 'Bag changed elsewhere. Review the current bag before editing again.')
    edits = {edit.product_id: edit.quantity for edit in data.edits}
    if len(edits) != len(data.edits):
        raise HTTPException(422, 'Duplicate draft product')
    existing = {line.product_id for line in cart_lines(db, cart.id)} if cart else set()
    final_ids = (existing - edits.keys()) | {key for key, qty in edits.items() if qty}
    if len(final_ids) > 50:
        raise HTTPException(409, 'Bag item limit reached')
    for product_id, quantity in edits.items():
        if quantity:
            product, stock = db.get(ProductRecord, product_id), db.get(Inventory, product_id)
            if not product or not product.is_active or not stock or stock.stock < quantity:
                raise HTTPException(409, 'A draft quantity is no longer available. Review your bag.')
    if not cart:
        cart = Cart(customer_id=customer_id, version=1)
        db.add(cart)
        db.flush()
    else:
        cart.version += 1
    for product_id, quantity in edits.items():
        item = db.get(CartItem, (cart.id, product_id))
        if item:
            if quantity:
                item.quantity = quantity
            else:
                db.delete(item)
        elif quantity:
            db.add(CartItem(cart_id=cart.id, product_id=product_id, quantity=quantity))
    db.add(CartRecoveryReceipt(customer_id=customer_id, operation_id=data.operation_id, fingerprint=fingerprint))
    db.flush()
    result = read_cart(db, customer_id)
    db.commit()
    return result
