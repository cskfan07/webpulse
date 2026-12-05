"""Add COD payment records and fulfillment state without reclassifying demo orders."""
from alembic import op
import sqlalchemy as sa

revision = 'order_fulfillment'
down_revision = 'authentication_hardening'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('orders', sa.Column('payment_method', sa.String(16), nullable=False, server_default='demo'))
    op.add_column('orders', sa.Column('payment_status', sa.String(16), nullable=False, server_default='not_applicable'))
    op.add_column('orders', sa.Column('version', sa.Integer(), nullable=False, server_default='1'))
    op.add_column('orders', sa.Column('created_at', sa.BigInteger(), nullable=True))
    op.add_column('orders', sa.Column('updated_at', sa.BigInteger(), nullable=True))
    op.add_column('orders', sa.Column('cancellation_reason', sa.String(300), nullable=True))


def downgrade():
    # Dropping payment state after COD orders exist would lose financial records.
    bind = op.get_bind()
    if bind.execute(sa.text("SELECT COUNT(*) FROM orders WHERE payment_method = 'cod'")).scalar():
        raise RuntimeError('COD orders exist; restore a database backup instead of dropping payment records.')
    for column in ('cancellation_reason', 'updated_at', 'created_at', 'version', 'payment_status', 'payment_method'):
        op.drop_column('orders', column)
