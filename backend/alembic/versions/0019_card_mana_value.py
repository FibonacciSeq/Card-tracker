"""Store the mana value (CMC) on the global card catalog.

Revision ID: 0019_card_mana_value
Revises: 0018_drop_shop_address
Create Date: 2026-11-28

Cards imported without ``--store-raw`` have an empty raw object, so the
backfill only recovers CMC for catalogs that kept the full Scryfall payload.
The daily Scryfall refresh and later imports populate the column going forward.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0019_card_mana_value"
down_revision = "0018_drop_shop_address"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("cards") as batch_op:
        batch_op.add_column(sa.Column("cmc", sa.Float(), nullable=False, server_default="0"))

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        bind.execute(
            sa.text(
                r"""
                UPDATE cards
                SET cmc = CAST(raw->>'cmc' AS DOUBLE PRECISION)
                WHERE raw->>'cmc' IS NOT NULL
                  AND raw->>'cmc' ~ '^[0-9]+(\.[0-9]+)?$'
                """
            )
        )
    elif bind.dialect.name == "sqlite":
        bind.execute(
            sa.text(
                """
                UPDATE cards
                SET cmc = CAST(json_extract(raw, '$.cmc') AS REAL)
                WHERE json_valid(raw) AND json_extract(raw, '$.cmc') IS NOT NULL
                """
            )
        )


def downgrade() -> None:
    with op.batch_alter_table("cards") as batch_op:
        batch_op.drop_column("cmc")
