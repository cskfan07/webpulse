from typing import Annotated
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from app.database.session import get_session
from .schemas import Product
from .service import get_product, search_products

router = APIRouter(prefix="/api/products", tags=["products"])
DatabaseSession = Annotated[Session, Depends(get_session)]


@router.get("", response_model=list[Product])
def get_products(session: DatabaseSession, q: str = Query(default="", max_length=100)) -> list[Product]:
    return search_products(session, q)


@router.get("/{product_id}", response_model=Product)
def product_details(product_id: str, session: DatabaseSession) -> Product:
    product = get_product(session, product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return product
