"""Create persistent store schema

Revision ID: 0001_store_schema
Revises: none
Create Date: 2026-12-04 08:59:42.756192

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '0001_store_schema'
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.create_table('categories',
        sa.Column('id', sa.String(length=64), nullable=False),
        sa.Column('name', sa.String(length=100), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('name')
    )
    op.create_table('customers',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('email', sa.String(length=254), nullable=False),
        sa.Column('display_name', sa.String(length=120), nullable=False),
        sa.Column('password_hash', sa.String(length=512), nullable=False),
        sa.Column('is_active', sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('email')
    )
    op.create_table('carts',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('customer_id', sa.Integer(), nullable=False),
        sa.Column('version', sa.Integer(), server_default='1', nullable=False),
        sa.CheckConstraint('version >= 1', name='ck_carts_version'),
        sa.ForeignKeyConstraint(['customer_id'], ['customers.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('customer_id')
    )
    op.create_table('orders',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('customer_id', sa.Integer(), nullable=False),
        sa.Column('idempotency_key', sa.String(length=128), nullable=False),
        sa.Column('status', sa.String(length=32), server_default='pending', nullable=False),
        sa.Column('total_inr', sa.Integer(), nullable=False),
        sa.CheckConstraint('total_inr >= 0', name='ck_orders_total'),
        sa.ForeignKeyConstraint(['customer_id'], ['customers.id'], ),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('customer_id', 'idempotency_key', name='uq_orders_customer_key')
    )
    op.create_index(op.f('ix_orders_customer_id'), 'orders', ['customer_id'], unique=False)
    op.create_table('products',
        sa.Column('id', sa.String(length=64), nullable=False),
        sa.Column('name', sa.String(length=200), nullable=False),
        sa.Column('category_id', sa.String(length=64), nullable=False),
        sa.Column('description', sa.Text(), nullable=False),
        sa.Column('price_inr', sa.Integer(), nullable=False),
        sa.Column('high_image', sa.String(length=512), nullable=False),
        sa.Column('low_image', sa.String(length=512), nullable=False),
        sa.Column('sort_order', sa.Integer(), server_default='0', nullable=False),
        sa.Column('is_active', sa.Boolean(), server_default=sa.true(), nullable=False),
        sa.CheckConstraint('price_inr >= 0', name='ck_products_price'),
        sa.ForeignKeyConstraint(['category_id'], ['categories.id'], ),
        sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_products_category_id'), 'products', ['category_id'], unique=False)
    op.create_table('cart_items',
        sa.Column('cart_id', sa.Integer(), nullable=False),
        sa.Column('product_id', sa.String(length=64), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.CheckConstraint('quantity > 0', name='ck_cart_items_quantity'),
        sa.ForeignKeyConstraint(['cart_id'], ['carts.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['product_id'], ['products.id'], ),
        sa.PrimaryKeyConstraint('cart_id', 'product_id')
    )
    op.create_table('inventory',
        sa.Column('product_id', sa.String(length=64), nullable=False),
        sa.Column('stock', sa.Integer(), server_default='0', nullable=False),
        sa.Column('version', sa.Integer(), server_default='1', nullable=False),
        sa.CheckConstraint('stock >= 0', name='ck_inventory_stock'),
        sa.CheckConstraint('version >= 1', name='ck_inventory_version'),
        sa.ForeignKeyConstraint(['product_id'], ['products.id'], ),
        sa.PrimaryKeyConstraint('product_id')
    )
    op.create_table('order_items',
        sa.Column('order_id', sa.Integer(), nullable=False),
        sa.Column('product_id', sa.String(length=64), nullable=False),
        sa.Column('quantity', sa.Integer(), nullable=False),
        sa.Column('unit_price_inr', sa.Integer(), nullable=False),
        sa.CheckConstraint('quantity > 0', name='ck_order_items_quantity'),
        sa.CheckConstraint('unit_price_inr >= 0', name='ck_order_items_price'),
        sa.ForeignKeyConstraint(['order_id'], ['orders.id'], ),
        sa.ForeignKeyConstraint(['product_id'], ['products.id'], ),
        sa.PrimaryKeyConstraint('order_id', 'product_id')
    )


    # Preserve the four foundation products and their public image URLs.
    categories = sa.table("categories", sa.column("id", sa.String), sa.column("name", sa.String))
    op.bulk_insert(categories, [
        {"id": "laptops", "name": "Laptops"},
        {"id": "audio", "name": "Audio"},
        {"id": "displays", "name": "Displays"},
        {"id": "accessories", "name": "Accessories"},
    ])
    products = sa.table(
        "products", sa.column("id", sa.String), sa.column("name", sa.String),
        sa.column("category_id", sa.String), sa.column("description", sa.String),
        sa.column("price_inr", sa.Integer), sa.column("high_image", sa.String),
        sa.column("low_image", sa.String), sa.column("sort_order", sa.Integer),
    )
    demo_products = [
        ("laptop", "PulseBook Pro", "laptops", "14-inch everyday performance laptop", 54999),
        ("headphones", "Sonic Wireless", "audio", "Comfortable wireless over-ear headphones", 3499),
        ("monitor", "Vision 27", "displays", "27-inch productivity monitor", 12999),
        ("keyboard", "Type Mechanical", "accessories", "Compact mechanical keyboard", 2799),
    ]
    op.bulk_insert(products, [
        {"id": key, "name": name, "category_id": category, "description": description,
         "price_inr": price, "high_image": f"/media/{key}-high.webp",
         "low_image": f"/media/{key}-low.webp", "sort_order": position}
        for position, (key, name, category, description, price) in enumerate(demo_products)
    ])
    inventory = sa.table("inventory", sa.column("product_id", sa.String), sa.column("stock", sa.Integer))
    op.bulk_insert(inventory, [{"product_id": item[0], "stock": 20} for item in demo_products])


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_table('order_items')
    op.drop_table('inventory')
    op.drop_table('cart_items')
    op.drop_index(op.f('ix_products_category_id'), table_name='products')
    op.drop_table('products')
    op.drop_index(op.f('ix_orders_customer_id'), table_name='orders')
    op.drop_table('orders')
    op.drop_table('carts')
    op.drop_table('customers')
    op.drop_table('categories')
