"""Share rate limits between API instances.

Revision ID: 0028_rate_limits
Revises: 0027_keep_stock_movements
Create Date: 2026-12-27

The table holds hashed limiter keys only, so it needs no row-level security.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0028_rate_limits"
down_revision = "0027_keep_stock_movements"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "rate_limits",
        sa.Column("key", sa.String(64), primary_key=True),
        sa.Column("hits", sa.Integer(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_rate_limits_expires_at", "rate_limits", ["expires_at"])


def downgrade() -> None:
    op.drop_index("ix_rate_limits_expires_at", table_name="rate_limits")
    op.drop_table("rate_limits")
