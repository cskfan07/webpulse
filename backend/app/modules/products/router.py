from fastapi import APIRouter, Query
from .schemas import Product
from .service import search_products

router = APIRouter(prefix="/api/products", tags=["products"])

@router.get("", response_model=list[Product])
def get_products(q: str = Query(default="", max_length=100)) -> list[Product]:
    return search_products(q)
