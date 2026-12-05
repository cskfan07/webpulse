from pydantic import BaseModel, Field


class CheckoutInput(BaseModel):
    cart_version: int = Field(ge=1, strict=True)
    expected_total_inr: int = Field(ge=0, strict=True)
    address_id: int = Field(gt=0, strict=True)
    idempotency_key: str = Field(min_length=16, max_length=128, pattern=r'^[A-Za-z0-9_-]+$')


class OrderLine(BaseModel):
    product_id: str
    quantity: int
    unit_price_inr: int


class OrderOutput(BaseModel):
    id: int
    status: str
    total_inr: int
    items: list[OrderLine]
    delivery_address: dict[str, str] | None
