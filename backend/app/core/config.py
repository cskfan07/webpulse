import os
from pathlib import Path

MEDIA_DIR = Path(__file__).resolve().parents[2] / "media"
ALLOWED_ORIGINS = [origin.strip() for origin in os.getenv(
    "WEBPULSE_ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
).split(",") if origin.strip()]
