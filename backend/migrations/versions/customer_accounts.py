"""Customer sessions and saved addresses."""
from alembic import op
import sqlalchemy as sa

revision = 'customer_accounts'
down_revision = '0001_store_schema'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('customer_sessions',
        sa.Column('token_hash', sa.String(64), primary_key=True),
        sa.Column('customer_id', sa.Integer(), sa.ForeignKey('customers.id', ondelete='CASCADE'), nullable=False),
        sa.Column('expires_at', sa.BigInteger(), nullable=False))
    op.create_index('ix_customer_sessions_customer_id', 'customer_sessions', ['customer_id'])
    op.create_table('customer_addresses',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('customer_id', sa.Integer(), sa.ForeignKey('customers.id', ondelete='CASCADE'), nullable=False),
        sa.Column('recipient', sa.String(120), nullable=False),
        sa.Column('street', sa.String(240), nullable=False),
        sa.Column('city', sa.String(100), nullable=False),
        sa.Column('postal_code', sa.String(20), nullable=False))
    op.create_index('ix_customer_addresses_customer_id', 'customer_addresses', ['customer_id'])


def downgrade():
    op.drop_table('customer_addresses')
    op.drop_table('customer_sessions')
