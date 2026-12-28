"""Let a hold have no end time until the shop confirms it.

Revision ID: 0029_hold_time_starts_on_confirm
Revises: 0028_rate_limits
Create Date: 2026-12-28

The hold time starts when the shop confirms the request, so a waiting request
has no end time. This only relaxes the column, so the previous API version keeps
working after this migration. It cannot show requests made by the new version
until they are confirmed.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0029_hold_time_starts_on_confirm"
down_revision = "0028_rate_limits"
branch_labels = None
depends_on = None


def _set_nullable(nullable: bool) -> None:
    with op.batch_alter_table("reservations") as batch_op:
        batch_op.alter_column("expires_at", existing_type=sa.DateTime(timezone=True), nullable=nullable)


def upgrade() -> None:
    _set_nullable(True)


def downgrade() -> None:
    # The older schema needs an end time: a day from now, the default hold.
    later = "datetime('now', '+1 day')" if op.get_bind().dialect.name == "sqlite" else "now() + interval '1 day'"
    op.execute(f"UPDATE reservations SET expires_at = {later} WHERE expires_at IS NULL")
    _set_nullable(False)
