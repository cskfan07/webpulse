from pydantic import BaseModel

class Product(BaseModel):
    id: str
    name: str
    category: str
    description: str
    price_inr: int
    high_image: str
    low_image: str
