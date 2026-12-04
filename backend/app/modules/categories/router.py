from typing import Annotated
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from app.database.session import get_session
from .repository import list_categories
from .schemas import CategoryResponse

router = APIRouter(prefix="/api/categories", tags=["categories"])


@router.get("", response_model=list[CategoryResponse])
def categories(session: Annotated[Session, Depends(get_session)]) -> list[CategoryResponse]:
    return [CategoryResponse.model_validate(category) for category in list_categories(session)]
