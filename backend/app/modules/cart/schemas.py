from pydantic import BaseModel, Field


class CartUpdate(BaseModel):
    customer_id: int | None = Field(default=None, gt=0, strict=True)
    product_id: str = Field(min_length=1, max_length=64)
    quantity: int = Field(ge=0, le=25, strict=True)
    version: int = Field(ge=0, strict=True)


class CartLine(BaseModel):
    product_id: str
    name: str
    quantity: int
    unit_price_inr: int
    available: bool


class CartOutput(BaseModel):
    version: int
    items: list[CartLine]
    total_inr: int


class RecoveryEdit(BaseModel):
    product_id: str = Field(min_length=1, max_length=64)
    quantity: int = Field(ge=0, le=25, strict=True)


class CartRecoveryInput(BaseModel):
    customer_id: int = Field(gt=0, strict=True)
    operation_id: str = Field(pattern=r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
    version: int = Field(ge=0, strict=True)
    edits: list[RecoveryEdit] = Field(min_length=1, max_length=50)
