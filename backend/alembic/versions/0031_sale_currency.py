"""Remember the currency of counter sales, so a shop can change its own.

Revision ID: 0031_sale_currency
Revises: 0030_keep_price_and_hold_totals
Create Date: 2026-12-30

Empty means the shop's present currency. Changing the currency fills it in on
the sales made before, so nothing needs correcting here, and the previous API
version keeps working after this migration.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0031_sale_currency"
down_revision = "0030_keep_price_and_hold_totals"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("stock_movements", sa.Column("currency", sa.String(length=3), nullable=True))


def downgrade() -> None:
    op.drop_column("stock_movements", "currency")
