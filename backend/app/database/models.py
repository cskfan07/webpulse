"""Import all mapped models so migrations see the complete schema."""
from app.modules.categories.models import Category
from app.modules.products.models import ProductRecord, ProductPresentation
from app.modules.inventory.models import Inventory
from app.modules.users.models import Customer
from app.modules.cart.models import Cart, CartItem, CartRecoveryReceipt
from app.modules.orders.models import Order, OrderItem

from app.modules.accounts.models import CustomerSession, CustomerAddress

__all__ = ["Category", "ProductRecord", "Inventory", "Customer", "Cart", "CartItem", "CartRecoveryReceipt", "Order", "OrderItem", "CustomerSession", "CustomerAddress"]

from app.modules.admin.models import AdminSession
__all__ += ["ProductPresentation", "AdminSession"]

from app.modules.accounts.models import SavedProducts, AccountActionReceipt
__all__ += ['SavedProducts', 'AccountActionReceipt']

from app.modules.accounts.models import AuthChallenge, SecurityCounter
__all__ += ["AuthChallenge", "SecurityCounter"]
