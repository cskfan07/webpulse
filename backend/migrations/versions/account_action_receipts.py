"""Idempotent private account action receipts."""
from alembic import op
import sqlalchemy as sa
revision = 'account_action_receipts'
down_revision = 'saved_products'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('account_action_receipts',
        sa.Column('customer_id', sa.Integer(), sa.ForeignKey('customers.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('operation_id', sa.String(36), primary_key=True),
        sa.Column('fingerprint', sa.String(64), nullable=False))


def downgrade():
    op.drop_table('account_action_receipts')
