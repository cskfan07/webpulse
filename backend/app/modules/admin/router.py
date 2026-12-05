from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload
from starlette.datastructures import UploadFile
from starlette.concurrency import run_in_threadpool
from app.database.session import get_session
from app.modules.accounts.rate_limit import limit_attempts
from app.modules.accounts.security import secure_cookie
from app.modules.categories.models import Category
from app.modules.inventory.models import Inventory
from app.modules.products.models import ProductRecord
from .auth import COOKIE, configured_hash, current_session, require_admin, sign_in, trusted_post
from .catalog import add_category, save_product, text_field, int_field, change_gallery, MAX_IMAGE_BATCH
from .images import MAX_INPUT
from .pages import listing, login_page, product_form, media_busy_page
from .videos import MAX_VIDEO_INPUT, save_video, encoder_busy, EncoderBusy

router = APIRouter(prefix='/admin', include_in_schema=False)


def categories(db):
    return list(db.scalars(select(Category).order_by(Category.name)))


@router.get('')
def admin_home(request: Request, db: Session = Depends(get_session)):
    if not current_session(request, db):
        return RedirectResponse('/admin/login', status_code=303)
    records = db.execute(select(ProductRecord, Inventory.stock).options(joinedload(ProductRecord.category))
        .outerjoin(Inventory, Inventory.product_id==ProductRecord.id).order_by(ProductRecord.sort_order, ProductRecord.id)).all()
    return listing(records, categories(db), request.query_params.get('saved')=='1')


@router.get('/login')
def login(request: Request, db: Session = Depends(get_session)):
    configured_hash()
    if current_session(request, db):
        return RedirectResponse('/admin', status_code=303)
    return login_page()


@router.post('/login')
async def authenticate(request: Request, db: Session = Depends(get_session)):
    trusted_post(request)
    if request.headers.get('content-type', '').split(';', 1)[0] != 'application/x-www-form-urlencoded':
        raise HTTPException(415, 'Use the sign-in form')
    limit_attempts(f'admin-auth:{request.client.host if request.client else "unknown"}')
    async with request.form(max_files=0, max_fields=2, max_part_size=1024) as form:
        password = form.get('password')
        response = RedirectResponse('/admin', status_code=303)
        if not isinstance(password, str) or not await run_in_threadpool(sign_in, request, db, password, response):
            return login_page('Invalid credentials.')
    return response


@router.post('/logout')
def logout(request: Request, db: Session = Depends(get_session)):
    trusted_post(request)
    row = current_session(request, db)
    if row:
        db.delete(row); db.commit()
    response = RedirectResponse('/admin/login', status_code=303)
    response.delete_cookie(COOKIE, path='/admin', httponly=True, secure=secure_cookie(), samesite='strict')
    return response


@router.post('/categories')
async def category_create(request: Request, db: Session = Depends(get_session)):
    trusted_post(request); require_admin(request, db)
    if request.headers.get('content-type', '').split(';', 1)[0] != 'application/x-www-form-urlencoded':
        raise HTTPException(415, 'Use the category form')
    async with request.form(max_files=0, max_fields=2, max_part_size=1024) as form:
        await run_in_threadpool(add_category, db, text_field(form, 'name', 100))
    return RedirectResponse('/admin?saved=1', status_code=303)


@router.get('/products/{product_id}')
def edit_form(product_id: str, request: Request, db: Session = Depends(get_session)):
    require_admin(request, db)
    if product_id == 'new':
        return product_form(None, None, categories(db))
    record = db.get(ProductRecord, product_id)
    inventory = db.get(Inventory, product_id)
    if record is None or inventory is None:
        raise HTTPException(404, 'Product or inventory not found')
    return product_form(record, inventory, categories(db), media_busy=encoder_busy())


async def read_image(form, name):
    values = form.getlist(name)
    if not values:
        return None
    if len(values)!=1 or not isinstance(values[0], UploadFile):
        raise HTTPException(422, 'Invalid image upload')
    value = values[0]
    if not value.filename:
        return None
    data = await value.read(MAX_INPUT+1)
    if not data or len(data)>MAX_INPUT:
        raise HTTPException(413, 'Each image must be between 1 byte and 5 MiB.')
    return data


@router.post('/products/{product_id}')
async def product_save(product_id: str, request: Request, db: Session = Depends(get_session)):
    trusted_post(request); require_admin(request, db)
    if not request.headers.get('content-type','').lower().startswith('multipart/form-data;'):
        raise HTTPException(415, 'Use the product upload form')
    async with request.form(max_files=2, max_fields=10, max_part_size=8192) as form:
        primary, detail = await read_image(form,'primary'), await read_image(form,'detail')
        await run_in_threadpool(save_product, db, None if product_id=='new' else product_id, form, primary, detail)
    return RedirectResponse('/admin?saved=1', status_code=303)


@router.post('/products/{product_id}/video')
async def product_video_save(product_id: str, request: Request, db: Session = Depends(get_session)):
    trusted_post(request); require_admin(request, db)
    if not request.headers.get('content-type', '').lower().startswith('multipart/form-data;'):
        raise HTTPException(415, 'Use the video upload form')
    async with request.form(max_files=1, max_fields=3, max_part_size=1024) as form:
        action = text_field(form, 'action', 6)
        version = int_field(form, 'version', 2_147_483_646, 1)
        files = form.getlist('video')
        if action not in ('upload', 'append', 'remove') or len(files)>1:
            raise HTTPException(422, 'Invalid video action')
        source = files[0] if files else None
        if action in ('upload','append'):
            if not isinstance(source, UploadFile) or not source.filename:
                raise HTTPException(422, 'Select a video file')
            if source.size is not None and source.size > MAX_VIDEO_INPUT:
                raise HTTPException(413, 'Video exceeds 25 MiB')
        elif source is not None and (not isinstance(source, UploadFile) or source.filename):
            raise HTTPException(422, 'Remove action cannot include a video file')
        try:
            await run_in_threadpool(save_video, db, product_id, version, action,
                                    source.file if action in ('upload','append') else None, lambda: require_admin(request, db),
                                    int_field(form,'index',5) if 'index' in form else 0)
        except EncoderBusy:
            return media_busy_page(product_id)
    return RedirectResponse(f'/admin/products/{product_id}#media', status_code=303)


@router.post('/products/{product_id}/gallery')
async def product_gallery_save(product_id: str, request: Request, db: Session = Depends(get_session)):
    trusted_post(request); require_admin(request, db)
    if not request.headers.get('content-type','').lower().startswith('multipart/form-data;'):
        raise HTTPException(415,'Use the gallery form')
    async with request.form(max_files=MAX_IMAGE_BATCH, max_fields=3, max_part_size=1024) as form:
        action=text_field(form,'action',6)
        version=int_field(form,'version',2_147_483_646,1)
        files=form.getlist('images')
        if action not in ('append','remove','cover') or (action=='append' and not 1<=len(files)<=MAX_IMAGE_BATCH) or (action!='append' and files):
            raise HTTPException(422,'Invalid gallery action')
        bodies=[]
        for file in files:
            if not isinstance(file,UploadFile) or not file.filename: raise HTTPException(422,'Choose an image file')
            body=await file.read(MAX_INPUT+1)
            if not body or len(body)>MAX_INPUT: raise HTTPException(413,'Each image must be between 1 byte and 5 MiB.')
            bodies.append(body)
        await run_in_threadpool(change_gallery,db,product_id,version,action,bodies,int_field(form,'index',11) if 'index' in form else 0)
    return RedirectResponse(f'/admin/products/{product_id}',status_code=303)
