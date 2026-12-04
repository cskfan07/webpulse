from sqlalchemy.orm import Session
from .models import ProductRecord
from .repository import find_product, list_products
from .schemas import Product


def to_product(record: ProductRecord) -> Product:
    return Product(id=record.id, name=record.name, category=record.category.name,
                   description=record.description, price_inr=record.price_inr,
                   high_image=record.high_image, low_image=record.low_image)


def search_products(session: Session, query: str = "") -> list[Product]:
    # Keep the original case-insensitive substring semantics for the demo catalog.
    term = query.strip().casefold()
    return [to_product(record) for record in list_products(session)
            if term in f"{record.name} {record.category.name} {record.description}".casefold()]


def get_product(session: Session, product_id: str) -> Product | None:
    record = find_product(session, product_id)
    return to_product(record) if record else None
