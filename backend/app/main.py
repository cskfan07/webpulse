from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from .core.config import ALLOWED_ORIGINS, MEDIA_DIR
from .modules.products.router import router as products_router
from .modules.network.router import router as network_router

app = FastAPI(title="WebPulse API", version="0.1.0")
app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS,
                   allow_credentials=False, allow_methods=["GET"], allow_headers=["Accept"])
app.include_router(products_router)
app.include_router(network_router)
app.mount("/media", StaticFiles(directory=MEDIA_DIR), name="media")

@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}
