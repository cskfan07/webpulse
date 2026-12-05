from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, selectinload
from app.modules.inventory.models import Inventory
from .models import ProductRecord


def _active_products():
    # A missing inventory row must not be interpreted as available stock.
    return (select(ProductRecord, Inventory.stock)
            .options(joinedload(ProductRecord.category), selectinload(ProductRecord.presentation))
            .outerjoin(Inventory, Inventory.product_id == ProductRecord.id)
            .where(ProductRecord.is_active.is_(True)))


def list_products(session: Session) -> list[tuple[ProductRecord, int | None]]:
    rows = session.execute(_active_products().order_by(ProductRecord.sort_order, ProductRecord.id))
    return [(record, stock) for record, stock in rows]


def find_product(session: Session, product_id: str) -> tuple[ProductRecord, int | None] | None:
    row = session.execute(_active_products().where(ProductRecord.id == product_id)).one_or_none()
    return (row[0], row[1]) if row is not None else None
