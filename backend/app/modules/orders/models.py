from sqlalchemy import CheckConstraint, ForeignKey, Integer, String, UniqueConstraint, JSON
from sqlalchemy.orm import Mapped, mapped_column
from app.database.base import Base


class Order(Base):
    __tablename__ = "orders"
    __table_args__ = (
        CheckConstraint("total_inr >= 0", name="ck_orders_total"),
        UniqueConstraint("customer_id", "idempotency_key", name="uq_orders_customer_key"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    customer_id: Mapped[int] = mapped_column(ForeignKey("customers.id"), index=True)
    idempotency_key: Mapped[str] = mapped_column(String(128))
    status: Mapped[str] = mapped_column(String(32), default="pending", server_default="pending")
    total_inr: Mapped[int] = mapped_column(Integer)
    checkout_fingerprint: Mapped[str | None] = mapped_column(String(64), nullable=True)
    delivery_address: Mapped[dict[str, str] | None] = mapped_column(JSON, nullable=True)


class OrderItem(Base):
    __tablename__ = "order_items"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_order_items_quantity"),
        CheckConstraint("unit_price_inr >= 0", name="ck_order_items_price"),
    )

    order_id: Mapped[int] = mapped_column(ForeignKey("orders.id"), primary_key=True)
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id"), primary_key=True)
    quantity: Mapped[int] = mapped_column(Integer)
    unit_price_inr: Mapped[int] = mapped_column(Integer)
