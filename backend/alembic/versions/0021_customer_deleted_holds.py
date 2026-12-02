"""Customer-side delete marker for finished holds.

Revision ID: 0021_customer_deleted_holds
Revises: 0020_favorite_shops
Create Date: 2026-11-30

A deleted hold is hidden from the customer app but stays in the tenant's
reservation history, so the shop's sale and release records remain intact.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0021_customer_deleted_holds"
down_revision = "0020_favorite_shops"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("reservations", sa.Column("customer_deleted_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("reservations", "customer_deleted_at")
