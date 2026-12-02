"""Audit log retention setting.

Revision ID: 0022_audit_log_retention
Revises: 0021_customer_deleted_holds
Create Date: 2026-11-30

Existing shops start with a 90-day retention period. Setting it to 0 keeps the
activity log forever.
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import op

revision = "0022_audit_log_retention"
down_revision = "0021_customer_deleted_holds"
branch_labels = None
depends_on = None

COLUMN = "audit_log_retention_days"
CHECK = "ck_settings_audit_log_retention_days"
DEFAULT = "90"
CONDITION = "audit_log_retention_days >= 0 AND audit_log_retention_days <= 3650"


def upgrade() -> None:
    dialect = op.get_bind().dialect.name
    if dialect == "sqlite":
        with op.batch_alter_table("tenant_settings", recreate="always") as batch_op:
            batch_op.add_column(sa.Column(COLUMN, sa.Integer(), nullable=False, server_default=DEFAULT))
            batch_op.create_check_constraint(CHECK, CONDITION)
    else:
        op.add_column("tenant_settings", sa.Column(COLUMN, sa.Integer(), nullable=False, server_default=DEFAULT))
        op.create_check_constraint(CHECK, "tenant_settings", CONDITION)


def downgrade() -> None:
    dialect = op.get_bind().dialect.name
    if dialect == "sqlite":
        with op.batch_alter_table("tenant_settings", recreate="always") as batch_op:
            batch_op.drop_constraint(CHECK, type_="check")
            batch_op.drop_column(COLUMN)
    else:
        op.drop_constraint(CHECK, "tenant_settings", type_="check")
        op.drop_column("tenant_settings", COLUMN)
