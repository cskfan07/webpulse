"""Bounded versioned customer saved-product lists."""
from alembic import op
import sqlalchemy as sa
revision = 'saved_products'
down_revision = 'product_video_uploads'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('customer_saved_products',
        sa.Column('customer_id', sa.Integer(), sa.ForeignKey('customers.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('version', sa.Integer(), nullable=False),
        sa.Column('product_ids', sa.JSON(), nullable=False))


def downgrade():
    op.drop_table('customer_saved_products')
