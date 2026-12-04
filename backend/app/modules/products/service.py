from .repository import list_products
from .schemas import Product

def search_products(query: str = "") -> list[Product]:
    term = query.strip().casefold()
    return [product for product in list_products()
            if term in f"{product.name} {product.category} {product.description}".casefold()]
