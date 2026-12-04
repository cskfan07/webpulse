from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload
from .models import ProductRecord


def list_products(session: Session) -> list[ProductRecord]:
    statement = (
        select(ProductRecord)
        .options(joinedload(ProductRecord.category))
        .where(ProductRecord.is_active.is_(True))
        .order_by(ProductRecord.sort_order, ProductRecord.id)
    )
    return list(session.scalars(statement))


def find_product(session: Session, product_id: str) -> ProductRecord | None:
    statement = (
        select(ProductRecord)
        .options(joinedload(ProductRecord.category))
        .where(ProductRecord.id == product_id, ProductRecord.is_active.is_(True))
    )
    return session.scalar(statement)
