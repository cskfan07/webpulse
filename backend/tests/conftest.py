from pathlib import Path

from alembic import command
from alembic.config import Config
import pytest
from sqlalchemy import URL
from app.database.session import engine_for


@pytest.fixture(autouse=True)
def isolated_database(tmp_path, monkeypatch):
    """Never run API tests against a developer's configured database."""
    monkeypatch.setenv("WEBPULSE_MEDIA_STORAGE", "local")
    monkeypatch.setenv("WEBPULSE_AUTH_HARDENING", "0")
    monkeypatch.setenv("WEBPULSE_SERVE_STOREFRONT", "0")
    url = URL.create("sqlite", database=str(tmp_path / "test.sqlite3")).render_as_string(hide_password=False)
    monkeypatch.setenv("WEBPULSE_DATABASE_URL", url)
    config = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    command.upgrade(config, "head")
    yield url
    engine_for(url).dispose()
    engine_for.cache_clear()
