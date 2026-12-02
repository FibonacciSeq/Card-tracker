"""Cancellation reasons and staff-only reliability inputs.

Revision ID: 0024_cancellation_policy
Revises: 0023_wishlist_items
Create Date: 2026-12-01

Customers may cancel only while a hold is still REQUESTED unless the shop
opts into the old behavior. Cancellation reasons, confirmation timestamps, and
per-shop reliability inputs are stored on the reservation so staff can see why
a hold was released without a separate rating table.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0024_cancellation_policy"
down_revision = "0023_wishlist_items"
branch_labels = None
depends_on = None

SOURCE_CHECK = "cancel_source IN ('CUSTOMER', 'STAFF', 'SYSTEM') OR cancel_source IS NULL"
REASON_CHECK = (
    "cancel_reason_code IN "
    "('CHANGED_MIND', 'FOUND_ELSEWHERE', 'CANNOT_PICK_UP', 'WRONG_ITEM', 'DUPLICATE', 'OTHER') "
    "OR cancel_reason_code IS NULL"
)


def upgrade() -> None:
    bind = op.get_bind()
    sqlite = bind.dialect.name == "sqlite"

    if sqlite:
        with op.batch_alter_table("reservations", recreate="always") as batch_op:
            batch_op.add_column(sa.Column("cancel_source", sa.String(20), nullable=True))
            batch_op.add_column(sa.Column("cancel_reason_code", sa.String(30), nullable=True))
            batch_op.add_column(sa.Column("cancel_note", sa.Text(), nullable=True))
            batch_op.add_column(sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True))
            batch_op.add_column(sa.Column("ready_at", sa.DateTime(timezone=True), nullable=True))
            batch_op.create_check_constraint("ck_reservations_cancel_source", SOURCE_CHECK)
            batch_op.create_check_constraint("ck_reservations_cancel_reason_code", REASON_CHECK)
            batch_op.create_index(
                "ix_reservations_tenant_customer", ["tenant_id", "customer_id", "created_at"]
            )
        with op.batch_alter_table("tenant_settings", recreate="always") as batch_op:
            batch_op.add_column(
                sa.Column(
                    "allow_customer_cancel_after_confirm",
                    sa.Boolean(),
                    nullable=False,
                    server_default="false",
                )
            )
        return

    op.add_column("reservations", sa.Column("cancel_source", sa.String(20), nullable=True))
    op.add_column("reservations", sa.Column("cancel_reason_code", sa.String(30), nullable=True))
    op.add_column("reservations", sa.Column("cancel_note", sa.Text(), nullable=True))
    op.add_column("reservations", sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("reservations", sa.Column("ready_at", sa.DateTime(timezone=True), nullable=True))
    op.create_check_constraint("ck_reservations_cancel_source", "reservations", SOURCE_CHECK)
    op.create_check_constraint("ck_reservations_cancel_reason_code", "reservations", REASON_CHECK)
    op.create_index(
        "ix_reservations_tenant_customer", "reservations", ["tenant_id", "customer_id", "created_at"]
    )
    op.add_column(
        "tenant_settings",
        sa.Column(
            "allow_customer_cancel_after_confirm",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
    )


def downgrade() -> None:
    bind = op.get_bind()
    sqlite = bind.dialect.name == "sqlite"

    if sqlite:
        with op.batch_alter_table("tenant_settings", recreate="always") as batch_op:
            batch_op.drop_column("allow_customer_cancel_after_confirm")
        with op.batch_alter_table("reservations", recreate="always") as batch_op:
            batch_op.drop_index("ix_reservations_tenant_customer")
            batch_op.drop_constraint("ck_reservations_cancel_reason_code", type_="check")
            batch_op.drop_constraint("ck_reservations_cancel_source", type_="check")
            batch_op.drop_column("ready_at")
            batch_op.drop_column("confirmed_at")
            batch_op.drop_column("cancel_note")
            batch_op.drop_column("cancel_reason_code")
            batch_op.drop_column("cancel_source")
        return

    op.drop_column("tenant_settings", "allow_customer_cancel_after_confirm")
    op.drop_index("ix_reservations_tenant_customer", table_name="reservations")
    op.drop_constraint("ck_reservations_cancel_reason_code", "reservations", type_="check")
    op.drop_constraint("ck_reservations_cancel_source", "reservations", type_="check")
    op.drop_column("reservations", "ready_at")
    op.drop_column("reservations", "confirmed_at")
    op.drop_column("reservations", "cancel_note")
    op.drop_column("reservations", "cancel_reason_code")
    op.drop_column("reservations", "cancel_source")
