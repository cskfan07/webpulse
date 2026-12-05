"""Email ownership, short-lived challenges and persistent security counters."""
from alembic import op
import sqlalchemy as sa
revision = 'authentication_hardening'
down_revision = 'account_action_receipts'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('customers', sa.Column('email_verified_at', sa.BigInteger(), nullable=True))
    op.add_column('customer_sessions', sa.Column('otp_verified', sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_table('auth_challenges',
        sa.Column('id', sa.String(64), primary_key=True),
        sa.Column('purpose', sa.String(12), nullable=False),
        sa.Column('email', sa.String(254), nullable=False),
        sa.Column('customer_id', sa.Integer(), nullable=True),
        sa.Column('password_hash', sa.String(512), nullable=True),
        sa.Column('display_name', sa.String(120), nullable=True),
        sa.Column('code_hash', sa.String(64), nullable=False),
        sa.Column('expires_at', sa.BigInteger(), nullable=False),
        sa.Column('attempts', sa.Integer(), nullable=False))
    op.create_index('ix_auth_challenges_expires_at', 'auth_challenges', ['expires_at'])
    op.create_table('security_counters',
        sa.Column('key', sa.String(64), primary_key=True),
        sa.Column('window', sa.BigInteger(), primary_key=True),
        sa.Column('count', sa.Integer(), nullable=False),
        sa.Column('expires_at', sa.BigInteger(), nullable=False))
    op.create_index('ix_security_counters_expires_at', 'security_counters', ['expires_at'])


def downgrade():
    op.drop_table('security_counters')
    op.drop_table('auth_challenges')
    op.drop_column('customer_sessions', 'otp_verified')
    op.drop_column('customers', 'email_verified_at')
