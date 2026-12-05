from sqlalchemy.orm import Session
from .models import ProductRecord
from .repository import find_product, list_products
from .schemas import Product, ProductDetails, MediaView, ProductSpecification
from .media import product_media
from .specifications import product_specifications


def gallery(record: ProductRecord) -> list[MediaView]:
    if record.presentation is not None and record.presentation.media is not None:
        views = [MediaView.model_validate(view) for view in record.presentation.media]
        if views and views[0].high.path == record.high_image and views[0].low.path == record.low_image:
            return views
    return product_media(record.id, record.high_image, record.low_image)


def specifications(record: ProductRecord) -> list[ProductSpecification]:
    if record.presentation is not None and record.presentation.specifications is not None:
        return [ProductSpecification.model_validate(spec) for spec in record.presentation.specifications]
    return product_specifications(record.id)


def to_product(record: ProductRecord, stock: int | None) -> Product:
    views = gallery(record)
    preview = next((view.low for view in views if view.id == "detail"), None)
    return Product(id=record.id, name=record.name, category=record.category.name,
                   description=record.description, price_inr=record.price_inr,
                   high_image=record.high_image, low_image=record.low_image,
                   in_stock=stock is not None and stock > 0, preview_media=preview)


def search_products(session: Session, query: str = '', category: str = '', sort: str = 'featured',
                    max_price: int | None = None, in_stock_only: bool = False) -> list[Product]:
    # Keep featured ordering and stable ties identical to the browser catalog.
    term = query.strip().lower()
    products = [to_product(record, stock) for record, stock in list_products(session)
                if term in f'{record.name} {record.category.name} {record.description}'.lower()
                and (not category or record.category.name == category)
                and (max_price is None or record.price_inr <= max_price)
                and (not in_stock_only or (stock is not None and stock > 0))]
    if sort == 'price-low':
        products.sort(key=lambda product: product.price_inr)
    elif sort == 'price-high':
        products.sort(key=lambda product: product.price_inr, reverse=True)
    elif sort == 'name':
        # UTF-16 code-unit ordering matches the explicit browser comparator.
        products.sort(key=lambda product: product.name.lower().encode('utf-16-be', errors='surrogatepass'))
    return products


def get_product(session: Session, product_id: str) -> ProductDetails | None:
    result = find_product(session, product_id)
    if result is None:
        return None
    record, stock = result
    video = record.presentation.video if record.presentation is not None else None
    videos = video if isinstance(video, list) else [video] if video else []
    return ProductDetails(**to_product(record, stock).model_dump(),
                          specifications=specifications(record),
                          media=gallery(record), video=videos[0] if videos else None, videos=videos, video_disabled=video == {})
