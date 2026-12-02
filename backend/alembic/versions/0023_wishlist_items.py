"""Account-backed card wishlists.

Revision ID: 0023_wishlist_items
Revises: 0022_audit_log_retention
Create Date: 2026-11-30

Wishlists follow a card across shops rather than one shop/variant. The stock
arrival service reads every wishlist row for a card, so a trusted worker context
may access rows across customers while account endpoints stay customer-scoped.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0023_wishlist_items"
down_revision = "0022_audit_log_retention"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "wishlist_items",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "card_id",
            sa.Uuid(),
            sa.ForeignKey("cards.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "last_notified_stock_id",
            sa.Uuid(),
            sa.ForeignKey("stock.id", ondelete="SET NULL"),
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("user_id", "card_id", name="uq_wishlist_items_card"),
    )
    op.create_index("ix_wishlist_items_user_id", "wishlist_items", ["user_id"])
    op.create_index("ix_wishlist_items_card_id", "wishlist_items", ["card_id"])
    op.create_index(
        "ix_wishlist_items_last_notified_stock_id",
        "wishlist_items",
        ["last_notified_stock_id"],
    )
    op.create_index(
        "ix_wishlist_items_user_created",
        "wishlist_items",
        ["user_id", "created_at"],
    )

    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute('ALTER TABLE "wishlist_items" ENABLE ROW LEVEL SECURITY')
        op.execute('ALTER TABLE "wishlist_items" FORCE ROW LEVEL SECURITY')
        op.execute(
            """
            CREATE POLICY "wishlist_items_customer_own"
            ON wishlist_items
            USING (
                user_id = NULLIF(current_setting('app.customer_id', true), '')::uuid
            )
            WITH CHECK (
                user_id = NULLIF(current_setting('app.customer_id', true), '')::uuid
            )
            """
        )
        op.execute(
            """
            CREATE POLICY "wishlist_items_worker"
            ON wishlist_items
            USING (current_setting('app.wishlist_worker', true) = 'on')
            WITH CHECK (current_setting('app.wishlist_worker', true) = 'on')
            """
        )


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute('DROP POLICY IF EXISTS "wishlist_items_worker" ON wishlist_items')
        op.execute('DROP POLICY IF EXISTS "wishlist_items_customer_own" ON wishlist_items')
        op.execute('ALTER TABLE "wishlist_items" DISABLE ROW LEVEL SECURITY')

    op.drop_index("ix_wishlist_items_user_created", table_name="wishlist_items")
    op.drop_index("ix_wishlist_items_last_notified_stock_id", table_name="wishlist_items")
    op.drop_index("ix_wishlist_items_card_id", table_name="wishlist_items")
    op.drop_index("ix_wishlist_items_user_id", table_name="wishlist_items")
    op.drop_table("wishlist_items")
