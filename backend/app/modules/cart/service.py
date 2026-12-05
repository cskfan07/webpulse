from fastapi import HTTPException
from sqlalchemy import select, update
from sqlalchemy.orm import Session
from app.modules.users.models import Customer
from app.modules.products.models import ProductRecord
from app.modules.inventory.models import Inventory
from .models import Cart, CartItem
from .schemas import CartUpdate, CartOutput, CartLine


def lock_customer(db: Session, customer_id: int) -> None:
    # Serialize cart/order mutations for this customer. SQLite serializes writes;
    # PostgreSQL locks this customer row until commit/rollback.
    result = db.execute(update(Customer).where(Customer.id == customer_id, Customer.is_active.is_(True))
                        .values(display_name=Customer.display_name))
    if result.rowcount != 1:
        raise HTTPException(401, 'Sign in required')


def find_cart(db: Session, customer_id: int) -> Cart | None:
    return db.scalar(select(Cart).where(Cart.customer_id == customer_id))


def cart_lines(db: Session, cart_id: int, lock_products: bool = False) -> list[CartLine]:
    query = (select(CartItem, ProductRecord, Inventory.stock)
             .join(ProductRecord, ProductRecord.id == CartItem.product_id)
             .outerjoin(Inventory, Inventory.product_id == ProductRecord.id)
             .where(CartItem.cart_id == cart_id).order_by(CartItem.product_id))
    if lock_products:
        query = query.with_for_update(of=ProductRecord)
    return [CartLine(product_id=item.product_id, name=product.name, quantity=item.quantity,
                     unit_price_inr=product.price_inr,
                     available=bool(product.is_active and stock is not None and stock >= item.quantity))
            for item, product, stock in db.execute(query)]


def read_cart(db: Session, customer_id: int) -> CartOutput:
    cart = find_cart(db, customer_id)
    items = cart_lines(db, cart.id) if cart else []
    return CartOutput(version=cart.version if cart else 0, items=items,
                      total_inr=sum(item.quantity * item.unit_price_inr for item in items))


def change_cart(db: Session, customer_id: int, data: CartUpdate) -> CartOutput:
    lock_customer(db, customer_id)
    cart = find_cart(db, customer_id)
    if data.version != (cart.version if cart else 0):
        raise HTTPException(409, 'Cart changed. Refresh and try again.')
    if data.quantity:
        product = db.get(ProductRecord, data.product_id)
        inventory = db.get(Inventory, data.product_id)
        if not product or not product.is_active:
            raise HTTPException(404, 'Product unavailable')
        if not inventory or inventory.stock < data.quantity:
            raise HTTPException(409, 'Requested quantity is not available')
    if not cart:
        if not data.quantity:
            return CartOutput(version=0, items=[], total_inr=0)
        cart = Cart(customer_id=customer_id, version=1)
        db.add(cart)
        db.flush()
    else:
        cart.version += 1
    item = db.get(CartItem, (cart.id, data.product_id))
    if not data.quantity:
        if item:
            db.delete(item)
    elif item:
        item.quantity = data.quantity
    else:
        if len(cart_lines(db, cart.id)) >= 50:
            raise HTTPException(409, 'Cart item limit reached')
        db.add(CartItem(cart_id=cart.id, product_id=data.product_id, quantity=data.quantity))
    db.flush()
    result = read_cart(db, customer_id)
    db.commit()
    return result
