"""Bind staff OTP challenges to a shop slug.

Revision ID: 0026_staff_otp_challenges
Revises: 0025_restock_alert_manage_tokens
Create Date: 2026-12-27

Staff signup and password-reset codes are scoped to a tenant slug so a code
issued for one shop cannot be redeemed for another.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0026_staff_otp_challenges"
down_revision = "0025_restock_alert_manage_tokens"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    sqlite = bind.dialect.name == "sqlite"

    if sqlite:
        with op.batch_alter_table("customer_otp_challenges", recreate="always") as batch_op:
            batch_op.add_column(sa.Column("tenant_slug", sa.String(80), nullable=True))
            batch_op.create_index("ix_otp_tenant_slug", ["tenant_slug"])
        return

    op.add_column("customer_otp_challenges", sa.Column("tenant_slug", sa.String(80), nullable=True))
    op.create_index("ix_otp_tenant_slug", "customer_otp_challenges", ["tenant_slug"])


def downgrade() -> None:
    bind = op.get_bind()
    sqlite = bind.dialect.name == "sqlite"

    if sqlite:
        with op.batch_alter_table("customer_otp_challenges", recreate="always") as batch_op:
            batch_op.drop_index("ix_otp_tenant_slug")
            batch_op.drop_column("tenant_slug")
        return

    op.drop_index("ix_otp_tenant_slug", table_name="customer_otp_challenges")
    op.drop_column("customer_otp_challenges", "tenant_slug")
