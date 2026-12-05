"""Store the checkout request identity and immutable delivery snapshot."""
from alembic import op
import sqlalchemy as sa

revision = 'order_checkout'
down_revision = 'customer_accounts'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('orders', sa.Column('checkout_fingerprint', sa.String(64), nullable=True))
    op.add_column('orders', sa.Column('delivery_address', sa.JSON(), nullable=True))


def downgrade():
    with op.batch_alter_table('orders') as batch:
        batch.drop_column('delivery_address')
        batch.drop_column('checkout_fingerprint')
