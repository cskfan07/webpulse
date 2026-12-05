from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler, http_exception_handler
from starlette.exceptions import HTTPException as StarletteHTTPException
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from .core.media_storage import MediaFiles
from .modules.accounts.hardening import enabled as hardened_auth
from .modules.accounts.security import secure_cookie as secure_cookie_for_headers
from sqlalchemy.exc import OperationalError
from .database.errors import database_unavailable
from .core.config import ALLOWED_ORIGINS, MEDIA_DIR
from .database.health import router as database_health_router
from .modules.categories.router import router as categories_router
from .modules.products.router import router as products_router
from .modules.products.compression import METRIC_HEADERS
from .modules.network.router import router as network_router
from .modules.accounts.router import router as accounts_router
from .modules.cart.router import router as cart_router
from .modules.orders.router import router as orders_router
from .modules.admin.router import router as admin_router
from .modules.admin.pages import page as admin_page, e as escape_admin, MEDIA_SCRIPT_HASH

app = FastAPI(title="WebPulse API", version="0.2.0")
app.add_exception_handler(OperationalError, database_unavailable)
app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS,
                   allow_credentials=False, allow_methods=["GET"], allow_headers=["Accept"],
                   expose_headers=METRIC_HEADERS)
app.include_router(products_router)
app.include_router(categories_router)
app.include_router(database_health_router)
app.include_router(network_router)
app.include_router(accounts_router)
app.include_router(cart_router)
app.include_router(orders_router)
app.include_router(admin_router)

@app.exception_handler(StarletteHTTPException)
async def admin_http_error(request: Request, exc: StarletteHTTPException):
    if request.url.path.startswith('/admin'):
        response = admin_page('Request could not be completed',
            f'<section class="panel"><h1>Request could not be completed</h1><p>{escape_admin(exc.detail)}</p><a href="/admin">Return to administration</a></section>',
            signed_in=False, status=exc.status_code)
        if exc.headers:
            response.headers.update(exc.headers)
        return response
    return await http_exception_handler(request, exc)


@app.exception_handler(RequestValidationError)
async def safe_validation_error(request: Request, exc: RequestValidationError):
    if request.url.path.startswith(("/api/account", "/api/cart", "/api/orders", "/admin")):
        # Default validation errors can echo submitted passwords or address fields.
        return JSONResponse(status_code=422, content={"detail": "Check the submitted information and try again."})
    return await request_validation_exception_handler(request, exc)

@app.middleware("http")
async def private_response_policy(request, call_next):
    if hardened_auth() and request.method in ('POST','PUT','PATCH','DELETE') and request.url.path.startswith(('/api/account','/api/cart','/api/orders')):
        length = request.headers.get('content-length', '0')
        if request.headers.get('transfer-encoding') or not length.isascii() or not length.isdigit() or len(length) > 8 or int(length) > 32768 or (request.headers.get('content-type', '').startswith('application/json') and request.method in ('POST','PUT','PATCH') and 'content-length' not in request.headers):
            return JSONResponse(status_code=413, content={'detail':'Request too large'}, headers={'Cache-Control':'no-store'})
    response = await call_next(request)
    if hardened_auth() and not request.url.path.startswith('/admin'):
        response.headers['Content-Security-Policy'] = "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src 'self' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
        response.headers['X-Content-Type-Options'] = 'nosniff'
        response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
        if secure_cookie_for_headers():
            response.headers['Strict-Transport-Security'] = 'max-age=31536000'
    if request.url.path.startswith(("/api/account", "/api/cart", "/api/orders", "/admin")):
        response.headers["Cache-Control"] = "no-store"
    if request.url.path.startswith("/admin"):
        if hardened_auth() and secure_cookie_for_headers():
            response.headers['Strict-Transport-Security'] = 'max-age=31536000'
        response.headers["Content-Security-Policy"] = f"default-src 'none'; script-src 'sha256-{MEDIA_SCRIPT_HASH}'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"
        response.headers["X-Content-Type-Options"] = "nosniff"
        # Native POST forms can emit Origin: null under no-referrer.
        # Keep same-origin form submissions valid without leaking cross-origin referrers.
        response.headers["Referrer-Policy"] = "same-origin"
    return response
@app.middleware("http")
async def public_resource_timing(request, call_next):
    response = await call_next(request)
    path = request.url.path
    origin = request.headers.get("origin")
    public_path = path in ("/api/products", "/api/categories") or path.startswith(("/api/products/", "/api/categories/", "/media/"))
    if public_path:
        # Image loads need not send Origin. Only configured storefronts may read timings.
        if origin in ALLOWED_ORIGINS:
            response.headers["Timing-Allow-Origin"] = origin
        elif origin is None and ALLOWED_ORIGINS:
            response.headers["Timing-Allow-Origin"] = ", ".join(ALLOWED_ORIGINS)
        response.headers.add_vary_header("Origin")
    return response


app.mount("/media", MediaFiles(directory=MEDIA_DIR), name="media")

@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


# Mount last: API, admin, media and health routes retain priority.
from .core.storefront import mount_storefront
mount_storefront(app)
