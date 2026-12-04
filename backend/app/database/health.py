from fastapi import APIRouter, Response
from sqlalchemy import select, literal
from sqlalchemy.exc import SQLAlchemyError
from app.database.session import database_url, engine_for
from app.modules.products.models import ProductRecord

router = APIRouter(tags=["health"])


@router.get("/health/database")
def database_health(response: Response) -> dict[str, str]:
    try:
        with engine_for(database_url()).connect() as connection:
            connection.execute(select(literal(1)))
            # Also check that the catalog schema is migrated.
            connection.execute(select(ProductRecord.id).limit(1))
    except (SQLAlchemyError, ImportError, ValueError):
        response.status_code = 503
        return {"status": "unavailable"}
    return {"status": "ok"}
