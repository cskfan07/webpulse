from typing import Annotated, Literal
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy.orm import Session
from app.database.session import get_session
from .schemas import Product, ProductDetails
from .compression import public_json
from .service import get_product, search_products

router = APIRouter(prefix="/api/products", tags=["products"])
DatabaseSession = Annotated[Session, Depends(get_session)]


@router.get("", response_model=list[Product])
def get_products(request: Request, session: DatabaseSession, q: str = Query(default="", max_length=100),
                 category: str = Query(default="", max_length=200),
                 sort: Literal['featured', 'price-low', 'price-high', 'name'] = 'featured',
                 max_price: int | None = Query(default=None, ge=0, le=2_147_483_647),
                 in_stock_only: bool = False) -> Response:
    return public_json(request, [product.model_dump(mode="json") for product in
                                 search_products(session, q, category, sort, max_price, in_stock_only)])


@router.get("/{product_id}", response_model=ProductDetails)
def product_details(product_id: str, request: Request, session: DatabaseSession) -> Response:
    product = get_product(session, product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="Product not found")
    return public_json(request, product.model_dump(mode="json", exclude={"videos"} if len(product.videos) <= 1 else set()))
