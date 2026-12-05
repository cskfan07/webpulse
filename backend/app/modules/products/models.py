from sqlalchemy import Boolean, CheckConstraint, ForeignKey, Integer, JSON, String, Text, true
from sqlalchemy.orm import Mapped, mapped_column, relationship
from app.database.base import Base
from app.modules.categories.models import Category


class ProductRecord(Base):
    __tablename__ = "products"
    __table_args__ = (CheckConstraint("price_inr >= 0", name="ck_products_price"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    category_id: Mapped[str] = mapped_column(ForeignKey("categories.id"), index=True)
    description: Mapped[str] = mapped_column(Text)
    price_inr: Mapped[int] = mapped_column(Integer)
    high_image: Mapped[str] = mapped_column(String(512))
    low_image: Mapped[str] = mapped_column(String(512))
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())

    category: Mapped[Category] = relationship()
    presentation: Mapped["ProductPresentation | None"] = relationship(uselist=False)


class ProductPresentation(Base):
    """Overrides for operator-managed gallery and specifications; demo defaults stay intact."""
    __tablename__ = 'product_presentations'
    product_id: Mapped[str] = mapped_column(ForeignKey('products.id'), primary_key=True)
    media: Mapped[list | None] = mapped_column(JSON, nullable=True)
    specifications: Mapped[list | None] = mapped_column(JSON, nullable=True)
    video: Mapped[dict | list | None] = mapped_column(JSON, nullable=True)
