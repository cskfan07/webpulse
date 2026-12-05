from collections.abc import Iterator
from functools import lru_cache
import os
from pathlib import Path

from sqlalchemy import URL, create_engine, event
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.orm import Session


def database_url() -> str:
    configured = os.getenv("WEBPULSE_DATABASE_URL", "").strip()
    if configured:
        url = make_url(configured)
        if url.drivername in {"postgres", "postgresql"}:
            url = url.set(drivername="postgresql+psycopg")
        return url.render_as_string(hide_password=False)
    # Local development only; deployments should explicitly configure PostgreSQL.
    path = Path(__file__).resolve().parents[2] / "webpulse.sqlite3"
    return URL.create("sqlite", database=str(path)).render_as_string(hide_password=False)


@lru_cache(maxsize=4)
def engine_for(url: str) -> Engine:
    engine = create_engine(url, pool_pre_ping=True, hide_parameters=True)
    if engine.dialect.name == "sqlite":
        # SQLite does not enforce foreign keys unless enabled per connection.
        @event.listens_for(engine, "connect")
        def enable_foreign_keys(connection, _record):
            connection.execute("PRAGMA foreign_keys=ON")
    return engine


def get_session() -> Iterator[Session]:
    with Session(engine_for(database_url())) as session:
        yield session
