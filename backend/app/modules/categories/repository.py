from sqlalchemy import select
from sqlalchemy.orm import Session
from .models import Category


def list_categories(session: Session) -> list[Category]:
    return list(session.scalars(select(Category).order_by(Category.name)))
