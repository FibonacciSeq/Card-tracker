"""Random manage tokens for restock alerts.

Revision ID: 0025_restock_alert_manage_tokens
Revises: 0024_cancellation_policy
Create Date: 2026-12-09

Stores a hashed, expiring management token for new restock alerts. Legacy
deterministic HMAC links remain accepted for backward compatibility.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0025_restock_alert_manage_tokens"
down_revision = "0024_cancellation_policy"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    sqlite = bind.dialect.name == "sqlite"

    if sqlite:
        with op.batch_alter_table("restock_alerts", recreate="always") as batch_op:
            batch_op.add_column(sa.Column("manage_token_hash", sa.String(64), nullable=True))
            batch_op.add_column(sa.Column("manage_token_expires_at", sa.DateTime(timezone=True), nullable=True))
        return

    op.add_column("restock_alerts", sa.Column("manage_token_hash", sa.String(64), nullable=True))
    op.add_column("restock_alerts", sa.Column("manage_token_expires_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    bind = op.get_bind()
    sqlite = bind.dialect.name == "sqlite"

    if sqlite:
        with op.batch_alter_table("restock_alerts", recreate="always") as batch_op:
            batch_op.drop_column("manage_token_expires_at")
            batch_op.drop_column("manage_token_hash")
        return

    op.drop_column("restock_alerts", "manage_token_expires_at")
    op.drop_column("restock_alerts", "manage_token_hash")
