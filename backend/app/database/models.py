"""Import all mapped models so migrations see the complete schema."""
from app.modules.categories.models import Category
from app.modules.products.models import ProductRecord
from app.modules.inventory.models import Inventory
from app.modules.users.models import Customer
from app.modules.cart.models import Cart, CartItem
from app.modules.orders.models import Order, OrderItem

__all__ = ["Category", "ProductRecord", "Inventory", "Customer", "Cart", "CartItem", "Order", "OrderItem"]
