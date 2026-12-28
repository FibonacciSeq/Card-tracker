"""Owner-controlled retention for the staff activity log."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import models, serializers
from app.security import create_access_token, hash_password
from app.services import audit


def _exists(db: Session, event_id: int) -> bool:
    count = db.scalar(select(func.count(models.AuditEvent.id)).where(models.AuditEvent.id == event_id))
    return bool(count)


def _event(
    db: Session,
    tenant_id: uuid.UUID,
    created_at: datetime,
    *,
    action: str = "settings.update",
) -> models.AuditEvent:
    row = models.AuditEvent(
        tenant_id=tenant_id,
        actor_id=None,
        action=action,
        entity_type="shop",
        entity_id="batch",
        summary="Test activity",
        data={},
        created_at=created_at,
    )
    db.add(row)
    db.commit()
    return row


def _shop_without_settings(db: Session) -> models.Tenant:
    tenant = models.Tenant(
        id=uuid.uuid4(),
        slug="no-settings-shop",
        name="No Settings Shop",
        status="active",
    )
    db.add(tenant)
    db.commit()
    db.refresh(tenant)
    return tenant


def test_audit_retention_setting_defaults_to_ninety_days_and_validates(client: TestClient, auth, db, tenant):
    response = client.get("/v1/staff/settings", headers=auth)
    assert response.status_code == 200
    assert response.json()["audit_log_retention_days"] == 90

    saved = client.patch("/v1/staff/settings", headers=auth, json={"audit_log_retention_days": 45})
    assert saved.status_code == 200
    assert saved.json()["audit_log_retention_days"] == 45

    assert client.patch("/v1/staff/settings", headers=auth, json={"audit_log_retention_days": -1}).status_code == 422
    assert client.patch("/v1/staff/settings", headers=auth, json={"audit_log_retention_days": 3651}).status_code == 422


def test_owner_clears_old_activity_but_keeps_recent_and_other_tenant_history(
    client: TestClient, auth, db, tenant, other_tenant
):
    saved = client.patch("/v1/staff/settings", headers=auth, json={"audit_log_retention_days": 30})
    assert saved.status_code == 200

    now = datetime.now(UTC)
    old_one = _event(db, tenant.id, now - timedelta(days=40))
    old_two = _event(db, tenant.id, now - timedelta(days=31), action="stock.update")
    recent = _event(db, tenant.id, now - timedelta(days=1))
    other_old = _event(db, other_tenant.id, now - timedelta(days=400))

    response = client.post("/v1/staff/settings/audit-cleanup", headers=auth)
    assert response.status_code == 200
    assert response.json() == {"deleted": 2, "retention_days": 30}

    assert not _exists(db, old_one.id)
    assert not _exists(db, old_two.id)
    assert _exists(db, recent.id)
    assert _exists(db, other_old.id)

    activity = client.get("/v1/staff/audit", headers=auth).json()
    actions = [event["action"] for event in activity]
    assert "audit.cleanup" in actions
    cleanup = next(event for event in activity if event["action"] == "audit.cleanup")
    assert cleanup["actor_email"] == "owner@example.com"
    assert cleanup["data"]["deleted"] == 2
    assert cleanup["data"]["retention_days"] == 30


def test_cleanup_is_a_noop_when_nothing_is_old_enough(client: TestClient, auth, db, tenant):
    _event(db, tenant.id, datetime.now(UTC) - timedelta(days=1))

    response = client.post("/v1/staff/settings/audit-cleanup", headers=auth)
    assert response.status_code == 200
    assert response.json() == {"deleted": 0, "retention_days": 90}


def test_cleanup_keeps_everything_when_retention_is_disabled(client: TestClient, auth, db, tenant):
    saved = client.patch("/v1/staff/settings", headers=auth, json={"audit_log_retention_days": 0})
    assert saved.status_code == 200
    old = _event(db, tenant.id, datetime.now(UTC) - timedelta(days=400))

    response = client.post("/v1/staff/settings/audit-cleanup", headers=auth)
    assert response.status_code == 200
    assert response.json() == {"deleted": 0, "retention_days": 0}
    assert _exists(db, old.id)


def test_staff_cannot_clear_activity(client: TestClient, db, tenant):
    staff = models.User(
        id=uuid.uuid4(),
        tenant_id=tenant.id,
        email="staff@example.com",
        password_hash=hash_password("secret-password"),
        role="staff",
        display_name="Staff",
    )
    db.add(staff)
    db.commit()
    token = create_access_token(staff.id, tenant.id, staff.role, staff.password_hash)
    headers = {"Authorization": f"Bearer {token}"}

    assert client.post("/v1/staff/settings/audit-cleanup", headers=headers).status_code == 403


def test_service_scans_all_tenants_and_uses_default_without_settings(db: Session, tenant):
    tenant.settings.audit_log_retention_days = 0
    now = datetime.now(UTC)
    disabled_old = _event(db, tenant.id, now - timedelta(days=400))
    shop = _shop_without_settings(db)
    old = _event(db, shop.id, now - timedelta(days=100))
    recent = _event(db, shop.id, now - timedelta(days=1))

    assert serializers.staff_shop_out(shop).audit_log_retention_days == 90
    assert audit.purge_expired_audit_events(db, now=now) == 1

    assert _exists(db, disabled_old.id)
    assert not _exists(db, old.id)
    assert _exists(db, recent.id)


def test_cleanup_works_for_shop_without_a_settings_row(client: TestClient, db):
    shop = _shop_without_settings(db)
    owner = models.User(
        id=uuid.uuid4(),
        tenant_id=shop.id,
        email="raw-owner@example.com",
        password_hash=hash_password("secret-password"),
        role="owner",
        display_name="Owner",
    )
    db.add(owner)
    db.commit()
    _event(db, shop.id, datetime.now(UTC) - timedelta(days=100))
    token = create_access_token(owner.id, shop.id, owner.role, owner.password_hash)

    response = client.post(
        "/v1/staff/settings/audit-cleanup",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert response.status_code == 200
    assert response.json() == {"deleted": 1, "retention_days": 90}
