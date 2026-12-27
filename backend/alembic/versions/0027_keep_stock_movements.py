"""Keep stock movements after their stock row is deleted.

Revision ID: 0027_keep_stock_movements
Revises: 0026_staff_otp_challenges
Create Date: 2026-12-27

Deleting archived stock used to delete its movements, and with them the shop's
sales figures. Movements now survive with an empty stock reference, and in-store
sales remember their own price. Both changes only relax or add to the table, so
the previous API version keeps working after this migration.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0027_keep_stock_movements"
down_revision = "0026_staff_otp_challenges"
branch_labels = None
depends_on = None

_NAMING = {"fk": "fk_%(table_name)s_%(column_0_name)s"}
_SQLITE_FK = "fk_stock_movements_stock_id"
_POSTGRES_FK = "stock_movements_stock_id_fkey"


def _set_foreign_key(ondelete: str, *, nullable: bool) -> None:
    if op.get_bind().dialect.name == "sqlite":
        with op.batch_alter_table("stock_movements", naming_convention=_NAMING) as batch_op:
            batch_op.drop_constraint(_SQLITE_FK, type_="foreignkey")
            batch_op.alter_column("stock_id", existing_type=sa.Uuid(), nullable=nullable)
            batch_op.create_foreign_key(_SQLITE_FK, "stock", ["stock_id"], ["id"], ondelete=ondelete)
        return
    op.drop_constraint(_POSTGRES_FK, "stock_movements", type_="foreignkey")
    op.alter_column("stock_movements", "stock_id", existing_type=sa.Uuid(), nullable=nullable)
    op.create_foreign_key(_POSTGRES_FK, "stock_movements", "stock", ["stock_id"], ["id"], ondelete=ondelete)


def upgrade() -> None:
    op.add_column("stock_movements", sa.Column("unit_price_minor", sa.Integer(), nullable=True))
    _set_foreign_key("SET NULL", nullable=True)


def downgrade() -> None:
    # The older schema cannot hold a movement without stock.
    op.execute("DELETE FROM stock_movements WHERE stock_id IS NULL")
    _set_foreign_key("CASCADE", nullable=False)
    op.drop_column("stock_movements", "unit_price_minor")
