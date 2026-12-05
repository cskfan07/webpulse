"""Explicit, insert-only provisioning of the fictional expanded demonstration catalog."""
import json
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import MEDIA_DIR
from app.database.session import database_url, engine_for
from app.modules.categories.models import Category
from app.modules.inventory.models import Inventory
from .models import ProductRecord

CATALOG = json.loads(Path(__file__).with_name('expanded_catalog.json').read_text(encoding='utf-8'))


def provision_catalog(session: Session) -> tuple[int, int]:
    """Use caller-owned transaction. Existing rows, stock and prices are never updated."""
    # Preflight local assets before any database write.
    for item in CATALOG['products']:
        for suffix in ('high', 'low', 'detail-high', 'detail-low'):
            if not (MEDIA_DIR / f"{item['id']}-{suffix}.webp").is_file():
                raise RuntimeError(f"Missing catalog media: {item['id']}-{suffix}.webp")
    for key, label in CATALOG['categories'].items():
        existing = session.get(Category, key)
        if existing is not None:
            if existing.name != label:
                raise ValueError(f'Category ID collision: {key}')
        else:
            if session.scalar(select(Category).where(Category.name == label)) is not None:
                raise ValueError(f'Category name collision: {label}')
            session.add(Category(id=key, name=label))
    session.flush()
    last = session.scalar(select(func.max(ProductRecord.sort_order)))
    next_order = 0 if last is None else last + 1
    added = skipped = 0
    for item in CATALOG['products']:
        key = item['id']
        existing = session.get(ProductRecord, key)
        if existing is not None:
            # Only accept the same demo identity. Preserve edited prices, stock,
            # descriptions, active status and sort order on subsequent runs.
            if (existing.name != item['name'] or existing.category_id != item['category_id']
                    or existing.high_image != f'/media/{key}-high.webp'
                    or existing.low_image != f'/media/{key}-low.webp'
                    or session.get(Inventory, key) is None):
                raise ValueError(f'Product ID collision or incomplete inventory: {key}')
            skipped += 1
            continue
        session.add(ProductRecord(id=key, name=item['name'], category_id=item['category_id'],
                                  description=item['description'], price_inr=item['price_inr'],
                                  high_image=f'/media/{key}-high.webp', low_image=f'/media/{key}-low.webp',
                                  sort_order=next_order, is_active=True))
        session.flush()  # inventory foreign key must reference an inserted product
        session.add(Inventory(product_id=key, stock=item['stock'], version=1))
        next_order += 1
        added += 1
    session.flush()
    return added, skipped


def main() -> None:
    engine = engine_for(database_url())
    try:
        with Session(engine) as session, session.begin():
            added, skipped = provision_catalog(session)
        print(f'Expanded catalog: {added} products added; {skipped} existing demo products preserved.')
    finally:
        engine.dispose()


if __name__ == '__main__':
    main()
