"""Persist optional uploaded adaptive video manifests."""
from alembic import op
import sqlalchemy as sa
revision = 'product_video_uploads'
down_revision = 'catalog_administration'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('product_presentations', sa.Column('video', sa.JSON(), nullable=True))


def downgrade():
    op.drop_column('product_presentations', 'video')
