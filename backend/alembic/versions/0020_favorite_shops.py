"""Account-backed favorite shop notification subscriptions.

Revision ID: 0020_favorite_shops
Revises: 0019_card_mana_value
Create Date: 2026-11-29

The customer app keeps its visible favorites on the device. These rows are the
account-linked subscriptions used to notify customers when a favorite shop
receives new stock.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0020_favorite_shops"
down_revision = "0019_card_mana_value"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "favorite_shops",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "tenant_id",
            sa.Uuid(),
            sa.ForeignKey("tenants.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "last_notified_stock_id",
            sa.Uuid(),
            sa.ForeignKey("stock.id", ondelete="SET NULL"),
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("tenant_id", "user_id", name="uq_favorite_shops_subscription"),
    )
    op.create_index("ix_favorite_shops_tenant_id", "favorite_shops", ["tenant_id"])
    op.create_index("ix_favorite_shops_user_id", "favorite_shops", ["user_id"])
    op.create_index(
        "ix_favorite_shops_last_notified_stock_id",
        "favorite_shops",
        ["last_notified_stock_id"],
    )
    op.create_index(
        "ix_favorite_shops_user_created",
        "favorite_shops",
        ["user_id", "created_at"],
    )

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute('ALTER TABLE "favorite_shops" ENABLE ROW LEVEL SECURITY')
        op.execute('ALTER TABLE "favorite_shops" FORCE ROW LEVEL SECURITY')
        # Staff stock writes run with tenant context; account reads and writes
        # run with customer context. Either context may access its own rows.
        op.execute(
            """
            CREATE POLICY "favorite_shops_customer_or_tenant"
            ON favorite_shops
            USING (
                tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                OR user_id = NULLIF(current_setting('app.customer_id', true), '')::uuid
            )
            WITH CHECK (
                tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid
                OR user_id = NULLIF(current_setting('app.customer_id', true), '')::uuid
            )
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute('DROP POLICY IF EXISTS "favorite_shops_customer_or_tenant" ON favorite_shops')
        op.execute('ALTER TABLE "favorite_shops" DISABLE ROW LEVEL SECURITY')

    op.drop_index("ix_favorite_shops_user_created", table_name="favorite_shops")
    op.drop_index("ix_favorite_shops_last_notified_stock_id", table_name="favorite_shops")
    op.drop_index("ix_favorite_shops_user_id", table_name="favorite_shops")
    op.drop_index("ix_favorite_shops_tenant_id", table_name="favorite_shops")
    op.drop_table("favorite_shops")
