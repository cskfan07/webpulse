"""Desired-state saved lists; conflicts never overwrite newer server choices."""
from typing import Annotated
from fastapi import HTTPException
from pydantic import BaseModel, Field, StringConstraints, StrictBool, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.modules.cart.service import lock_customer
from app.modules.products.models import ProductRecord
from .models import SavedProducts

ProductId = Annotated[str, StringConstraints(pattern=r'^[a-zA-Z0-9_-]{1,64}$')]


class SavedEdit(BaseModel):
    product_id: ProductId
    saved: StrictBool


class SavedUpdate(BaseModel):
    customer_id: int = Field(gt=0)
    version: int = Field(ge=0)
    edits: list[SavedEdit] = Field(min_length=1, max_length=50)

    @model_validator(mode='after')
    def unique_edits(self):
        if len({e.product_id for e in self.edits}) != len(self.edits):
            raise ValueError('Duplicate product edits')
        return self


def snapshot(db: Session, row: SavedProducts | None) -> dict:
    ids = list(row.product_ids) if row else []
    names = dict(db.execute(select(ProductRecord.id, ProductRecord.name).where(ProductRecord.id.in_(ids), ProductRecord.is_active.is_(True))).all()) if ids else {}
    return {'version': row.version if row else 0, 'product_ids': ids, 'names': names}


def read_saved(db: Session, customer_id: int) -> dict:
    return snapshot(db, db.get(SavedProducts, customer_id))


def update_saved(db: Session, customer_id: int, data: SavedUpdate) -> dict:
    if data.customer_id != customer_id:
        raise HTTPException(403, 'Saved products belong to a different account')
    lock_customer(db, customer_id)
    row = db.get(SavedProducts, customer_id)
    ids = set(row.product_ids if row else [])
    version = row.version if row else 0
    # Repeating an already-satisfied absolute edit is safe, even after a lost response.
    # If a later edit has changed the desired state, refuse the stale write.
    if all((e.product_id in ids) == e.saved for e in data.edits):
        result = snapshot(db, row)
        db.commit()
        return result
    if version != data.version:
        raise HTTPException(409, 'Saved list changed. Review your pending changes before retrying.')
    for edit in data.edits:
        if edit.saved:
            product = db.get(ProductRecord, edit.product_id)
            if not product or not product.is_active:
                raise HTTPException(409, 'A product is no longer available. Review your saved list.')
            ids.add(edit.product_id)
        else:
            ids.discard(edit.product_id)
    if len(ids) > 100:
        raise HTTPException(409, 'Saved product limit reached (100).')
    if row is None:
        row = SavedProducts(customer_id=customer_id, version=0, product_ids=[])
        db.add(row)
    row.version = version + 1
    row.product_ids = sorted(ids)
    db.flush()
    result = snapshot(db, row)
    db.commit()
    return result
