"""Persist operator sessions and product presentation overrides."""
from alembic import op
import sqlalchemy as sa

revision = 'catalog_administration'
down_revision = 'cart_recovery'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('admin_sessions',
        sa.Column('token_hash', sa.String(64), primary_key=True),
        sa.Column('credential_version', sa.String(64), nullable=False),
        sa.Column('expires_at', sa.BigInteger(), nullable=False))
    op.create_index('ix_admin_sessions_expires_at', 'admin_sessions', ['expires_at'])
    op.create_table('product_presentations',
        sa.Column('product_id', sa.String(64), sa.ForeignKey('products.id'), primary_key=True),
        sa.Column('media', sa.JSON(), nullable=True),
        sa.Column('specifications', sa.JSON(), nullable=True))


def downgrade():
    op.drop_table('product_presentations')
    op.drop_index('ix_admin_sessions_expires_at', table_name='admin_sessions')
    op.drop_table('admin_sessions')
