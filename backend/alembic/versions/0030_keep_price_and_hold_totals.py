"""Let a shop keep its own price, and correct the totals of finished holds.

Revision ID: 0030_keep_price_and_hold_totals
Revises: 0029_hold_time_starts_on_confirm
Create Date: 2026-12-28

``stock.keep_price`` marks a price that following Scryfall must not change. It
has a default, so the previous API version keeps working after this migration.

Totals did not change when a shop took missing cards off a hold. They now count
the copies that stayed on it, and this corrects the ones saved before.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0030_keep_price_and_hold_totals"
down_revision = "0029_hold_time_starts_on_confirm"
branch_labels = None
depends_on = None

KEPT = """
    SELECT SUM(line.unit_price_minor * (line.quantity - line.cancelled_quantity))
    FROM reservation_lines AS line
    WHERE line.reservation_id = reservations.id
"""


def upgrade() -> None:
    op.add_column("stock", sa.Column("keep_price", sa.Boolean(), nullable=False, server_default=sa.false()))

    # Row-level security also binds the owner of these tables, who would see no
    # holds at all here. It is back on before the migration's transaction ends.
    postgres = op.get_bind().dialect.name == "postgresql"
    if postgres:
        op.execute("ALTER TABLE reservations NO FORCE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE reservation_lines NO FORCE ROW LEVEL SECURITY")
    # A hold with nothing left on it keeps the total the customer asked for.
    op.execute(f"UPDATE reservations SET total_minor = ({KEPT}) WHERE ({KEPT}) > 0 AND total_minor <> ({KEPT})")
    if postgres:
        op.execute("ALTER TABLE reservations FORCE ROW LEVEL SECURITY")
        op.execute("ALTER TABLE reservation_lines FORCE ROW LEVEL SECURITY")


def downgrade() -> None:
    op.drop_column("stock", "keep_price")
