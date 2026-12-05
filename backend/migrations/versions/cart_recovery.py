"""Persist idempotency receipts for recovered cart drafts."""
from alembic import op
import sqlalchemy as sa

revision = 'cart_recovery'
down_revision = 'order_checkout'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('cart_recovery_receipts',
        sa.Column('customer_id', sa.Integer(), sa.ForeignKey('customers.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('operation_id', sa.String(36), primary_key=True),
        sa.Column('fingerprint', sa.String(64), nullable=False))


def downgrade():
    op.drop_table('cart_recovery_receipts')
