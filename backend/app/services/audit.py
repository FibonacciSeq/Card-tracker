"""Audit trail helpers.

Events join the caller's transaction, so a rolled-back change leaves no
misleading record behind.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app import models
from app.constants import DEFAULT_AUDIT_LOG_RETENTION_DAYS
from app.db import set_tenant_context


def record(
    db: Session,
    *,
    tenant_id: uuid.UUID,
    actor_id: uuid.UUID | None,
    action: str,
    entity_type: str,
    entity_id: str | uuid.UUID,
    summary: str,
    data: dict | None = None,
) -> models.AuditEvent:
    event = models.AuditEvent(
        tenant_id=tenant_id,
        actor_id=actor_id,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        summary=summary[:500],
        data=data or {},
    )
    db.add(event)
    return event


def purge_expired_audit_events(
    db: Session,
    now: datetime | None = None,
    *,
    tenant_id: uuid.UUID | None = None,
    actor_id: uuid.UUID | None = None,
) -> int:
    """Delete activity-log rows older than each shop's retention setting.

    ``0`` keeps history forever. The cleanup event itself is written after the
    deletion, so the most recent activity always explains what happened.
    """
    current = now or datetime.now(UTC)
    tenant_ids = [tenant_id] if tenant_id is not None else list(db.scalars(select(models.Tenant.id)).all())
    deleted_total = 0
    for current_tenant in tenant_ids:
        set_tenant_context(db, current_tenant)
        settings_row = db.get(models.TenantSettings, current_tenant)
        retention_days = (
            settings_row.audit_log_retention_days if settings_row is not None else DEFAULT_AUDIT_LOG_RETENTION_DAYS
        )
        if retention_days <= 0:
            continue
        cutoff = current - timedelta(days=retention_days)
        old_events = (models.AuditEvent.tenant_id == current_tenant) & (models.AuditEvent.created_at < cutoff)
        deleted = int(db.scalar(select(func.count(models.AuditEvent.id)).where(old_events)) or 0)
        if deleted:
            db.execute(delete(models.AuditEvent).where(old_events))
            record(
                db,
                tenant_id=current_tenant,
                actor_id=actor_id,
                action="audit.cleanup",
                entity_type="audit",
                entity_id="batch",
                summary=(
                    f"Deleted {deleted} activity log entr{'y' if deleted == 1 else 'ies'} "
                    "older than the retention period"
                ),
                data={"deleted": deleted, "retention_days": retention_days, "cutoff": cutoff.isoformat()},
            )
            deleted_total += deleted
        db.commit()
    return deleted_total


def record_customer(
    db: Session,
    *,
    customer_id: uuid.UUID,
    action: str,
    summary: str,
    entity_type: str = "customer",
    entity_id: str | uuid.UUID | None = None,
    data: dict | None = None,
) -> models.CustomerAuditEvent:
    """Record a global customer account/session event.

    These rows are intentionally separate from the tenant audit trail: one
    customer can act across many shops, so a tenant-scoped audit row would
    either leak the event to a shop or lose it entirely.
    """
    event = models.CustomerAuditEvent(
        user_id=customer_id,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id or customer_id),
        summary=summary[:500],
        data=data or {},
    )
    db.add(event)
    return event
