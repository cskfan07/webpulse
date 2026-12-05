from uuid import uuid4
from fastapi import HTTPException
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from app.modules.categories.models import Category
from app.modules.inventory.models import Inventory
from app.modules.products.models import ProductRecord, ProductPresentation
from .images import prepare_view, write_assets


def text_field(form, key, maximum, minimum=1):
    values = form.getlist(key)
    if len(values) != 1 or not isinstance(values[0], str):
        raise HTTPException(422, 'Invalid form fields.')
    value = values[0].strip()
    if not minimum <= len(value) <= maximum:
        raise HTTPException(422, f'Check {key.replace("_", " ")} length.')
    return value


def int_field(form, key, maximum, minimum=0):
    raw = text_field(form, key, 10)
    if not raw.isascii() or not raw.isdigit() or not minimum <= int(raw) <= maximum:
        raise HTTPException(422, f'Check {key.replace("_", " ")} value.')
    return int(raw)


def parse_specs(value):
    result = []
    for line in value.splitlines():
        if not line.strip():
            continue
        label, separator, item = line.partition(':')
        label, item = label.strip(), item.strip()
        if not separator or not 1 <= len(label) <= 80 or not 1 <= len(item) <= 200 or len(result) >= 20:
            raise HTTPException(422, 'Use one Label: value per line, up to 20 specifications.')
        if any(spec['label'].casefold() == label.casefold() for spec in result):
            raise HTTPException(422, 'Specification labels must be unique.')
        result.append({'label': label, 'value': item})
    return result


def save_product(db: Session, product_id: str | None, form, primary: bytes | None, detail: bytes | None):
    name = text_field(form, 'name', 200)
    category_id = text_field(form, 'category_id', 64)
    description = text_field(form, 'description', 2000)
    price = int_field(form, 'price_inr', 2_147_483_647)
    stock = int_field(form, 'stock', 1_000_000)
    active = text_field(form, 'active', 1)
    if active not in ('0', '1') or db.get(Category, category_id) is None:
        raise HTTPException(422, 'Choose a valid category and visibility.')
    specs = parse_specs(text_field(form, 'specifications', 6000, 0))
    if primary is None and (product_id is None or detail is not None):
        raise HTTPException(422, 'Upload a primary image for new products or gallery replacement.')
    views, files = [], []
    if primary is not None:
        view, assets = prepare_view(primary, 'overview', 'Overview')
        views.append(view); files.extend(assets)
        if detail is not None:
            view, assets = prepare_view(detail, 'detail', 'Detail')
            views.append(view); files.extend(assets)
    written = []
    committing = False
    try:
        if product_id is None:
            product_id = f'product-{uuid4().hex}'
            sort = db.scalar(select(func.max(ProductRecord.sort_order)))
            record = ProductRecord(id=product_id, name=name, category_id=category_id, description=description,
                price_inr=price, high_image=views[0]['high']['path'], low_image=views[0]['low']['path'],
                sort_order=0 if sort is None else sort+1, is_active=active=='1')
            db.add(record)
            db.flush()
            db.add(Inventory(product_id=product_id, stock=stock, version=1))
        else:
            version = int_field(form, 'version', 2_147_483_646, 1)
            # Match checkout's lock order: product before inventory. Version CAS protects stale forms.
            record = db.scalar(select(ProductRecord).where(ProductRecord.id==product_id).with_for_update())
            if record is None:
                raise HTTPException(404, 'Product not found')
            changed = db.execute(update(Inventory).where(Inventory.product_id==product_id, Inventory.version==version)
                .values(stock=stock, version=Inventory.version+1))
            if changed.rowcount != 1:
                raise HTTPException(409, 'Product or inventory changed. Reopen the form and review current stock.')
            record.name, record.category_id, record.description = name, category_id, description
            record.price_inr, record.is_active = price, active=='1'
            if views:
                record.high_image, record.low_image = views[0]['high']['path'], views[0]['low']['path']
        presentation = db.get(ProductPresentation, product_id)
        if presentation is None:
            presentation = ProductPresentation(product_id=product_id)
            db.add(presentation)
        presentation.specifications = specs
        if views:
            presentation.media = views
        write_assets(files, written)
        db.flush()
        committing = True
        db.commit()
    except Exception:
        db.rollback()
        # A failed COMMIT can have an ambiguous server outcome. Keep assets in
        # that case rather than deleting possibly committed product images.
        if not committing:
            for path in written:
                path.unlink(missing_ok=True)
        raise
    return product_id


def add_category(db: Session, name: str):
    if db.scalar(select(Category).where(func.lower(Category.name) == name.lower())) is not None:
        raise HTTPException(409, 'Category already exists')
    db.add(Category(id=f'category-{uuid4().hex}', name=name))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, 'Category already exists') from None


MAX_IMAGES = 12
MAX_IMAGE_BATCH = 4


def change_gallery(db, product_id, version, action, bodies, index=0):
    from app.modules.products.service import gallery
    views, assets = [], []
    for body in bodies:
        view, files = prepare_view(body, f'image-{uuid4().hex}', 'Gallery image')
        views.append(view); assets.extend(files)
    written = []
    committing = False
    try:
        record = db.scalar(select(ProductRecord).where(ProductRecord.id==product_id).with_for_update())
        if record is None: raise HTTPException(404, 'Product not found')
        changed = db.execute(update(Inventory).where(Inventory.product_id==product_id, Inventory.version==version).values(version=Inventory.version+1))
        if changed.rowcount != 1: raise HTTPException(409, 'Product or stock changed. Reopen the form.')
        current = [v.model_dump() for v in gallery(record)]
        if action == 'append':
            if not current: raise HTTPException(422, 'Replace the primary image first.')
            if len(current)+len(views)>MAX_IMAGES: raise HTTPException(422, 'Maximum 12 images per product.')
            current.extend(views)
        elif action == 'remove':
            if not 0<index<len(current): raise HTTPException(422, 'Keep the cover image; replace it using the product form.')
            current.pop(index)
        elif action == 'cover':
            if not 0<=index<len(current): raise HTTPException(422, 'Image not found.')
            current.insert(0,current.pop(index))
        # Keep existing overview/detail IDs when possible; labels reflect order.
        for i, view in enumerate(current):
            view['label'] = 'Overview' if i==0 else f'Image {i+1}'
        record.high_image, record.low_image = current[0]['high']['path'],current[0]['low']['path']
        presentation = db.get(ProductPresentation,product_id)
        if presentation is None:
            presentation=ProductPresentation(product_id=product_id); db.add(presentation)
        presentation.media=current
        write_assets(assets,written)
        db.flush(); committing=True; db.commit()
    except Exception:
        db.rollback()
        if not committing:
            for path in written: path.unlink(missing_ok=True)
        raise
