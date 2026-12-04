from .schemas import Product

# Seed catalog only. Database persistence belongs to the next development task.
_SEED = (
    ("laptop", "PulseBook Pro", "Laptops", "14-inch everyday performance laptop", 54999),
    ("headphones", "Sonic Wireless", "Audio", "Comfortable wireless over-ear headphones", 3499),
    ("monitor", "Vision 27", "Displays", "27-inch productivity monitor", 12999),
    ("keyboard", "Type Mechanical", "Accessories", "Compact mechanical keyboard", 2799),
)

def list_products() -> list[Product]:
    return [Product(id=key, name=name, category=category, description=description,
                    price_inr=price, high_image=f"/media/{key}-high.webp",
                    low_image=f"/media/{key}-low.webp")
            for key, name, category, description, price in _SEED]
