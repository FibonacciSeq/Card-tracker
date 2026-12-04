from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from pydantic import ValidationError

from app import models, schemas
from app.security import create_customer_access_token
from app.services import customer_reliability, notifications
from app.services import reservations as reservation_service


def _customer(db, email: str) -> models.User:
    row = models.User(
        id=uuid.uuid4(),
        tenant_id=None,
        email=email,
        role="customer",
        is_active=True,
        email_verified_at=datetime.now(UTC),
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def _headers(customer: models.User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_customer_access_token(customer.id)}"}


def _create(client, tenant, reservation_payload):
    response = client.post(f"/v1/shops/{tenant.slug}/reservations", json=reservation_payload)
    assert response.status_code == 201, response.text
    return response.json()


def _guest_headers(tenant, reservation: dict) -> dict[str, str]:
    return {"X-Shop-Slug": tenant.slug, "X-Reservation-Token": reservation["access_token"]}


def _attach(db, reservation: dict, customer: models.User) -> models.Reservation:
    row = db.get(models.Reservation, uuid.UUID(reservation["id"]))
    assert row is not None
    row.customer_id = customer.id
    db.commit()
    return row


def _reliability_row(
    db,
    tenant: models.Tenant,
    customer: models.User | None,
    ref: str,
    status: str,
    *,
    created_at: datetime,
    cancel_source: str | None = None,
    confirmed_at: datetime | None = None,
) -> None:
    db.add(
        models.Reservation(
            id=uuid.uuid4(),
            tenant_id=tenant.id,
            public_ref=ref,
            customer_id=customer.id if customer is not None else None,
            customer_name=customer.email if customer is not None else "Guest",
            email=customer.email if customer is not None else "guest@example.com",
            phone="",
            note="",
            status=status,
            total_minor=1000,
            currency="RSD",
            expires_at=created_at + timedelta(hours=24),
            source="app",
            cancel_source=cancel_source,
            confirmed_at=confirmed_at,
            created_at=created_at,
            updated_at=created_at,
        )
    )
    db.commit()


def test_customer_cancel_requires_reason_note_for_other():
    with pytest.raises(ValidationError):
        schemas.ReservationCancelIn(reason="OTHER")
    assert schemas.ReservationCancelIn(reason="OTHER", note="Other issue").note == "Other issue"


def test_customer_cancel_stores_reason_and_notifies_shop(
    client, db, tenant, stock, reservation_payload, owner
):
    reservation = _create(client, tenant, reservation_payload)
    customer = _customer(db, "cancel-reason@example.com")
    _attach(db, reservation, customer)

    cancelled = client.post(
        f"/v1/me/reservations/{reservation['id']}/cancel",
        json={"reason": "CANNOT_PICK_UP", "note": "No transport"},
        headers=_headers(customer),
    )
    assert cancelled.status_code == 200, cancelled.text
    data = cancelled.json()
    assert data["status"] == "CANCELLED"
    assert data["can_cancel"] is False
    assert data["cancel_source"] == "CUSTOMER"
    assert data["cancel_reason_code"] == "CANNOT_PICK_UP"
    assert data["cancel_note"] == "No transport"

    db.expire_all()
    row = db.get(models.Reservation, uuid.UUID(reservation["id"]))
    assert row is not None
    assert row.cancel_reason == "Cannot pick it up — No transport"

    rows = (
        db.query(models.Notification)
        .filter_by(kind="RESERVATION_CANCELLED", user_id=customer.id, channel="in_app")
        .all()
    )
    assert len(rows) == 1
    title, body = notifications.render(rows[0], tenant)
    assert title.startswith("Reservation R-")
    assert "Cannot pick it up — No transport" in body

    staff_rows = (
        db.query(models.Notification)
        .filter(models.Notification.kind == "RESERVATION_CANCELLED")
        .filter(models.Notification.user_id != customer.id)
        .filter(models.Notification.channel == "in_app")
        .all()
    )
    assert len(staff_rows) == 1
    _, staff_body = notifications.render(staff_rows[0], tenant)
    assert "Cannot pick it up — No transport" in staff_body


def test_cancel_policy_blocks_confirmed_holds_but_staff_can_cancel(
    client, db, tenant, stock, reservation_payload, auth
):
    first = _create(client, tenant, reservation_payload)
    headers = _guest_headers(tenant, first)
    assert client.get(f"/v1/reservations/{first['id']}", headers=headers).json()["can_cancel"] is True

    before = datetime.now(UTC)
    confirmed = client.post(
        f"/v1/staff/reservations/{first['id']}/status",
        json={"status": "CONFIRMED"},
        headers=auth,
    )
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["confirmed_at"] is not None
    assert confirmed.json()["can_cancel"] is False
    exp = confirmed.json()["expires_at"]
    exp_dt = datetime.fromisoformat(exp.replace("Z", "+00:00")) if isinstance(exp, str) else exp
    if exp_dt.tzinfo is None:
        exp_dt = exp_dt.replace(tzinfo=UTC)
    assert exp_dt >= before + timedelta(hours=23, minutes=59)
    assert exp_dt <= datetime.now(UTC) + timedelta(hours=24, minutes=1)

    blocked = client.post(
        f"/v1/reservations/{first['id']}/cancel",
        json={"reason": "CHANGED_MIND"},
        headers=headers,
    )
    assert blocked.status_code == 409
    assert "shop has seen" in blocked.json()["detail"]

    cancelled = client.post(
        f"/v1/staff/reservations/{first['id']}/status",
        json={"status": "CANCELLED", "reason_code": "DUPLICATE", "note": "Two identical holds"},
        headers=auth,
    )
    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["cancel_source"] == "STAFF"
    assert cancelled.json()["cancel_reason_code"] == "DUPLICATE"

    second = _create(client, tenant, reservation_payload)
    confirmed = client.post(
        f"/v1/staff/reservations/{second['id']}/status",
        json={"status": "CONFIRMED"},
        headers=auth,
    )
    assert confirmed.status_code == 200, confirmed.text
    ready = client.post(
        f"/v1/staff/reservations/{second['id']}/status",
        json={"status": "READY"},
        headers=auth,
    )
    assert ready.status_code == 200, ready.text
    assert ready.json()["ready_at"] is not None
    assert ready.json()["can_cancel"] is False

    blocked_ready = client.post(
        f"/v1/reservations/{second['id']}/cancel",
        json={"reason": "CHANGED_MIND"},
        headers=_guest_headers(tenant, second),
    )
    assert blocked_ready.status_code == 409


def test_owner_can_restore_cancellation_after_confirmation(
    client, db, tenant, stock, reservation_payload, auth
):
    updated = client.patch(
        "/v1/staff/settings",
        json={"allow_customer_cancel_after_confirm": True},
        headers=auth,
    )
    assert updated.status_code == 200, updated.text
    assert updated.json()["allow_customer_cancel_after_confirm"] is True

    reservation = _create(client, tenant, reservation_payload)
    client.post(
        f"/v1/staff/reservations/{reservation['id']}/status",
        json={"status": "CONFIRMED"},
        headers=auth,
    )
    detail = client.get(
        f"/v1/reservations/{reservation['id']}",
        headers=_guest_headers(tenant, reservation),
    )
    assert detail.json()["can_cancel"] is True

    cancelled = client.post(
        f"/v1/reservations/{reservation['id']}/cancel",
        json={"reason": "FOUND_ELSEWHERE"},
        headers=_guest_headers(tenant, reservation),
    )
    assert cancelled.status_code == 200, cancelled.text
    db.expire_all()
    row = db.get(models.Reservation, uuid.UUID(reservation["id"]))
    assert row is not None
    assert row.cancel_source == "CUSTOMER"


def test_reliability_summarizes_and_exposes_staff_only_counts(client, db, tenant, auth):
    now = datetime.now(UTC)
    new = _customer(db, "reliability-new@example.com")
    reliable = _customer(db, "reliability-reliable@example.com")
    frequent = _customer(db, "reliability-frequent@example.com")
    some = _customer(db, "reliability-some@example.com")

    _reliability_row(db, tenant, new, "REL-N1", "COMPLETED", created_at=now)
    for index in range(3):
        _reliability_row(db, tenant, reliable, f"REL-R{index}", "COMPLETED", created_at=now)
    for index in range(3):
        _reliability_row(
            db, tenant, frequent, f"REL-F{index}", "CANCELLED", created_at=now, cancel_source="CUSTOMER"
        )
    _reliability_row(db, tenant, some, "REL-S1", "COMPLETED", created_at=now)
    _reliability_row(
        db, tenant, some, "REL-S2", "CANCELLED", created_at=now, cancel_source="CUSTOMER"
    )
    _reliability_row(db, tenant, some, "REL-S3", "CANCELLED", created_at=now, cancel_source="STAFF")
    _reliability_row(db, tenant, some, "REL-S4", "CANCELLED", created_at=now, cancel_source="SYSTEM")
    _reliability_row(db, tenant, some, "REL-S5", "EXPIRED", created_at=now, confirmed_at=now)
    _reliability_row(db, tenant, some, "REL-S6", "EXPIRED", created_at=now)
    _reliability_row(db, tenant, some, "REL-S7", "REQUESTED", created_at=now)
    _reliability_row(db, tenant, None, "REL-G1", "COMPLETED", created_at=now)

    assert customer_reliability.summarize(
        db, tenant_id=tenant.id, customer_id=new.id, now=now
    ).label == "NEW"
    assert customer_reliability.summarize(
        db, tenant_id=tenant.id, customer_id=reliable.id, now=now
    ).label == "RELIABLE"

    frequent_summary = customer_reliability.summarize(
        db, tenant_id=tenant.id, customer_id=frequent.id, now=now
    )
    assert frequent_summary.label == "FREQUENT_CANCELLATIONS"
    assert frequent_summary.customer_cancelled == 3

    some_summary = customer_reliability.summarize(
        db, tenant_id=tenant.id, customer_id=some.id, now=now
    )
    assert some_summary.label == "SOME_CANCELLATIONS"
    assert some_summary.completed == 1
    assert some_summary.customer_cancelled == 1
    assert some_summary.staff_cancelled == 1
    assert some_summary.confirmed_then_expired == 1
    assert some_summary.expired_before_confirm == 1

    guest_summary = customer_reliability.summarize(
        db, tenant_id=tenant.id, customer_id=None, now=now
    )
    assert guest_summary.label == "NEW"
    assert guest_summary.total == 0

    row = (
        db.query(models.Reservation)
        .filter(models.Reservation.customer_id == some.id)
        .order_by(models.Reservation.public_ref)
        .first()
    )
    assert row is not None
    endpoint = client.get(
        f"/v1/staff/reservations/{row.id}/customer-reliability",
        headers=auth,
    )
    assert endpoint.status_code == 200, endpoint.text
    assert endpoint.json()["label"] == "SOME_CANCELLATIONS"

    missing = client.get(
        f"/v1/staff/reservations/{uuid.uuid4()}/customer-reliability",
        headers=auth,
    )
    assert missing.status_code == 404

    guest_row = (
        db.query(models.Reservation)
        .filter(models.Reservation.customer_id.is_(None))
        .first()
    )
    assert guest_row is not None
    guest_endpoint = client.get(
        f"/v1/staff/reservations/{guest_row.id}/customer-reliability",
        headers=auth,
    )
    assert guest_endpoint.status_code == 200
    assert guest_endpoint.json()["total"] == 0


def test_service_cancels_unknown_reservation_and_handles_missing_customer(
    db, tenant, stock, reservation_payload
):
    from app.services import reservations as service

    phantom = models.Reservation(
        id=uuid.uuid4(),
        tenant_id=tenant.id,
        public_ref="PHANTOM",
        customer_name="Nobody",
        email="nobody@example.com",
        phone="",
        note="",
        status="REQUESTED",
        total_minor=0,
        currency="RSD",
        expires_at=datetime.now(UTC) + timedelta(hours=1),
        source="app",
    )
    with pytest.raises(service.ReservationError) as exc:
        service.cancel_reservation(db, phantom, reason="x", actor_id=uuid.uuid4())
    assert exc.value.status_code == 404
