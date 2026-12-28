from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app import models
from app.security import create_customer_access_token
from app.services import notifications
from app.services.reservations import expire_due_reservations, remind_about_waiting_requests


def _create(client: TestClient, tenant, payload, headers=None):
    return client.post(f"/v1/shops/{tenant.slug}/reservations", json=payload, headers=headers or {})


def _signed_in_customer(db) -> models.User:
    user = models.User(
        tenant_id=None,
        email="marko@example.com",
        role="customer",
        is_active=True,
        email_verified_at=datetime.now(UTC),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _customer_headers(user: models.User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_customer_access_token(user.id)}"}


def test_create_reservation_holds_stock(client, tenant, stock, reservation_payload):
    response = _create(client, tenant, reservation_payload)
    assert response.status_code == 201, response.text

    data = response.json()
    assert data["status"] == "REQUESTED"
    assert data["public_ref"].startswith("R-")
    assert data["total"] == {"amount_minor": 250000, "currency": "RSD"}
    assert data["access_token"]
    assert data["shop"]["slug"] == tenant.slug
    assert data["lines"][0]["quantity"] == 2

    stock_response = client.get(f"/v1/shops/{tenant.slug}/stock").json()
    assert stock_response["items"][0]["available"] == 1


def test_hold_times_carry_their_time_zone(client, tenant, stock, reservation_payload, auth):
    created = _create(client, tenant, reservation_payload).json()
    path = f"/v1/staff/reservations/{created['id']}/status"
    data = client.post(path, headers=auth, json={"status": "CONFIRMED"}).json()
    for field in ("created_at", "expires_at"):
        assert datetime.fromisoformat(data[field]).utcoffset() == timedelta(0)


def test_phone_is_required_for_holds(client, tenant, stock, reservation_payload):
    for phone in ("", "   "):
        payload = {
            **reservation_payload,
            "customer": {**reservation_payload["customer"], "phone": phone},
        }
        response = _create(client, tenant, payload)
        assert response.status_code == 422, response.text
        assert any(error["loc"][-1] == "phone" for error in response.json()["detail"])

    payload = {
        **reservation_payload,
        "customer": {key: value for key, value in reservation_payload["customer"].items() if key != "phone"},
    }
    response = _create(client, tenant, payload)
    assert response.status_code == 422, response.text
    assert any(error["loc"][-1] == "phone" for error in response.json()["detail"])


def test_phone_must_be_valid_for_holds(client, tenant, stock, reservation_payload):
    for phone in ("123", "not-a-phone", "abc12345"):
        payload = {
            **reservation_payload,
            "customer": {**reservation_payload["customer"], "phone": phone},
        }
        response = _create(client, tenant, payload)
        assert response.status_code == 422, response.text
        assert any(error["loc"][-1] == "phone" for error in response.json()["detail"])


def test_rejects_more_than_available(client, tenant, stock, reservation_payload):
    reservation_payload["items"][0]["quantity"] = 4
    response = _create(client, tenant, reservation_payload)
    assert response.status_code == 409
    assert response.json()["code"] == "stock_changed"
    assert response.json()["lines"][0]["available"] == 3


def test_owner_backorder_flag_does_not_allow_overselling(client, tenant, stock, reservation_payload, db):
    tenant.settings.allow_backorders = True
    db.commit()

    reservation_payload["items"][0]["quantity"] = 4
    response = _create(client, tenant, reservation_payload)
    assert response.status_code == 409
    assert response.json()["code"] == "stock_changed"


def test_all_or_nothing(client, tenant, stock, second_stock, reservation_payload):
    reservation_payload["items"] = [
        {"stock_id": str(stock.id), "quantity": 1},
        {"stock_id": str(second_stock.id), "quantity": 2},
    ]
    response = _create(client, tenant, reservation_payload)
    assert response.status_code == 409
    assert response.json()["code"] == "stock_changed"

    # Nothing was reserved, including the line that was available.
    stock_response = client.get(f"/v1/shops/{tenant.slug}/stock").json()
    by_id = {item["stock_id"]: item for item in stock_response["items"]}
    assert by_id[str(stock.id)]["available"] == 3
    assert by_id[str(second_stock.id)]["available"] == 1


def test_idempotency_key_prevents_double_hold(client, tenant, stock, reservation_payload, db):
    headers = {"Idempotency-Key": "test-key-1"}
    first = _create(client, tenant, reservation_payload, headers=headers)
    second = _create(client, tenant, reservation_payload, headers=headers)

    assert first.status_code == 201
    assert second.status_code == 201
    assert first.json()["id"] == second.json()["id"]
    # The replay returns the same derived token, not a newly generated one.
    assert first.json()["access_token"] == second.json()["access_token"]
    assert first.json()["access_token"]

    stock_response = client.get(f"/v1/shops/{tenant.slug}/stock").json()
    assert stock_response["items"][0]["available"] == 1

    db.expire_all()
    key = db.get(models.IdempotencyKey, "test-key-1")
    assert key is not None
    assert "access_token" not in key.response


def test_lookup_by_public_ref(client, tenant, stock, reservation_payload):
    created = _create(client, tenant, reservation_payload).json()
    response = client.get(
        f"/v1/shops/{tenant.slug}/reservations/{created['public_ref']}",
        headers={"X-Reservation-Token": created["access_token"]},
    )
    assert response.status_code == 200, response.text
    assert response.json()["id"] == created["id"]

    bad = client.get(
        f"/v1/shops/{tenant.slug}/reservations/{created['public_ref']}",
        headers={"X-Reservation-Token": "wrong"},
    )
    assert bad.status_code == 403


def test_cancel_releases_stock(client, tenant, stock, reservation_payload):
    created = _create(client, tenant, reservation_payload).json()
    token = created["access_token"]

    response = client.post(
        f"/v1/reservations/{created['id']}/cancel",
        json={"reason": "CHANGED_MIND"},
        headers={"X-Reservation-Token": token, "X-Shop-Slug": tenant.slug},
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "CANCELLED"

    stock_response = client.get(f"/v1/shops/{tenant.slug}/stock").json()
    assert stock_response["items"][0]["available"] == 3


def test_cancel_requires_token(client, tenant, stock, reservation_payload):
    created = _create(client, tenant, reservation_payload).json()
    response = client.post(
        f"/v1/reservations/{created['id']}/cancel",
        json={"reason": "CHANGED_MIND"},
        headers={"X-Shop-Slug": tenant.slug},
    )
    assert response.status_code == 403


def test_expiry_releases_stock(client, tenant, stock, reservation_payload, db):
    customer = models.User(
        tenant_id=None,
        email="marko@example.com",
        role="customer",
        is_active=True,
        email_verified_at=datetime.now(UTC),
    )
    db.add(customer)
    db.commit()
    headers = {"Authorization": f"Bearer {create_customer_access_token(customer.id)}"}
    created = _create(client, tenant, reservation_payload, headers=headers).json()

    reservation = db.get(models.Reservation, uuid.UUID(created["id"]))
    assert reservation is not None
    reservation.status = "CONFIRMED"
    reservation.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    db.commit()

    assert expire_due_reservations(db) == 1

    db.expire_all()
    reservation = db.get(models.Reservation, uuid.UUID(created["id"]))
    stock_row = db.get(models.Stock, stock.id)
    assert reservation is not None and reservation.status == "EXPIRED"
    assert stock_row is not None and stock_row.reserved == 0
    assert stock_row.available == 3

    notes = list(db.query(models.Notification).filter_by(kind="RESERVATION_EXPIRED").all())
    assert {note.channel for note in notes} == {"in_app", "push"}
    assert all(note.recipient is None for note in notes)
    assert all(note.user_id == customer.id for note in notes)
    assert next(n for n in notes if n.channel == "in_app").sent_at is not None


def test_hold_time_starts_when_the_shop_confirms(client, tenant, stock, reservation_payload, db, auth):
    created = _create(client, tenant, reservation_payload).json()
    path = f"/v1/staff/reservations/{created['id']}"
    assert created["expires_at"] is None
    assert client.get("/v1/staff/reservations", headers=auth).json()[0]["expires_at"] is None

    # The request keeps its cards for the days the shop has to answer.
    assert expire_due_reservations(db, datetime.now(UTC) + timedelta(days=2, hours=23)) == 0
    assert client.get(path, headers=auth).json()["status"] == "REQUESTED"

    confirmed = client.post(f"{path}/status", headers=auth, json={"status": "CONFIRMED"}).json()
    started = datetime.fromisoformat(confirmed["confirmed_at"])
    assert datetime.fromisoformat(confirmed["expires_at"]) == started + timedelta(hours=24)
    ready = client.post(f"{path}/status", headers=auth, json={"status": "READY"}).json()
    assert ready["expires_at"] == confirmed["expires_at"]

    assert expire_due_reservations(db, datetime.now(UTC) + timedelta(hours=23)) == 0
    assert expire_due_reservations(db, datetime.now(UTC) + timedelta(hours=25)) == 1


def test_unanswered_request_is_released_after_three_days(client, tenant, owner, stock, reservation_payload, db, auth):
    customer = models.User(
        role="customer", email="marko@example.com", is_active=True, email_verified_at=models.utcnow()
    )
    db.add(customer)
    db.commit()
    headers = {"Authorization": f"Bearer {create_customer_access_token(customer.id)}"}
    created = _create(client, tenant, reservation_payload, headers=headers).json()
    placed = datetime.fromisoformat(created["created_at"])
    assert datetime.fromisoformat(created["confirm_by"]) == placed + timedelta(days=3)
    # A request from before the hold time started on confirmation has an end time.
    reservation = db.get(models.Reservation, uuid.UUID(created["id"]))
    reservation.expires_at = placed + timedelta(days=1)
    db.commit()

    assert expire_due_reservations(db, placed + timedelta(days=3)) == 1
    seen = client.get(f"/v1/staff/reservations/{created['id']}", headers=auth).json()
    assert (seen["status"], seen["expires_at"], seen["confirm_by"]) == ("EXPIRED", None, None)
    db.expire_all()
    assert db.get(models.Stock, stock.id).reserved == 0

    rows = db.query(models.Notification).filter_by(kind="RESERVATION_EXPIRED", channel="in_app").all()
    by_user = {row.user_id: row for row in rows}
    assert "was not confirmed in time" in notifications.render(by_user[customer.id], tenant)[1]
    title, body = notifications.render_staff(by_user[owner.id], tenant)
    assert title == f"Request {created['public_ref']} was released"
    assert body == "Marko Petrovic waited 3 days for an answer. The cards are back in stock."


def test_shop_is_reminded_once_a_day_about_waiting_requests(
    client, tenant, owner, stock, reservation_payload, db, auth
):
    first = _create(client, tenant, reservation_payload).json()
    placed = datetime.fromisoformat(first["created_at"])

    def reminders():
        items = client.get("/v1/staff/notifications", headers=auth).json()["items"]
        return [(item["title"], item["link"]) for item in items if item["kind"] == "RESERVATION_REMINDER"]

    def remind_after(**wait):
        """The clock moves by making everything older."""
        shift = timedelta(**wait)
        for row in db.query(models.Reservation).all() + db.query(models.Notification).all():
            row.created_at = row.created_at - shift
        db.commit()
        return remind_about_waiting_requests(db)

    assert remind_about_waiting_requests(db, placed + timedelta(hours=23)) == 0
    assert remind_after(hours=24) == 1
    assert reminders() == [("1 request is waiting for you", "/reservations?status=REQUESTED")]
    assert remind_after(hours=23) == 0

    reservation_payload["items"][0]["quantity"] = 1
    _create(client, tenant, reservation_payload)
    assert remind_after(hours=1) == 1
    assert reminders()[0][0] == "2 requests are waiting for you"
    newest = client.get("/v1/staff/notifications", headers=auth).json()["items"][0]
    assert f"has waited longest, for an answer to {first['public_ref']}" in newest["body"]

    # Once the shop answers, only what still waits counts.
    for row in client.get("/v1/staff/reservations", headers=auth).json():
        client.post(f"/v1/staff/reservations/{row['id']}/status", headers=auth, json={"status": "CONFIRMED"})
    assert remind_after(hours=24) == 0


def test_requests_from_before_this_rule_also_wait_for_the_shop(client, tenant, stock, reservation_payload, db):
    created = _create(client, tenant, reservation_payload).json()
    reservation = db.get(models.Reservation, uuid.UUID(created["id"]))
    reservation.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    db.commit()

    assert expire_due_reservations(db) == 0
    headers = {"X-Shop-Slug": tenant.slug, "X-Reservation-Token": created["access_token"]}
    seen = client.get(f"/v1/reservations/{created['id']}", headers=headers)
    assert seen.status_code == 200, seen.text
    assert (seen.json()["status"], seen.json()["expires_at"]) == ("REQUESTED", None)


def test_guest_reservations_get_no_event_notifications(client, tenant, stock, reservation_payload, db):
    created = _create(client, tenant, reservation_payload).json()

    reservation = db.get(models.Reservation, uuid.UUID(created["id"]))
    assert reservation is not None
    reservation.status = "CONFIRMED"
    reservation.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    db.commit()

    assert expire_due_reservations(db) == 1
    db.expire_all()
    assert db.query(models.Notification).count() == 0


def test_movement_ledger_created(client, tenant, stock, reservation_payload, db):
    _create(client, tenant, reservation_payload)
    db.expire_all()
    count = db.scalar(
        select(func.count()).select_from(models.StockMovement).where(models.StockMovement.tenant_id == tenant.id)
    )
    assert count == 1
    movement = db.scalar(select(models.StockMovement))
    assert movement is not None
    assert movement.kind == "RESERVE"
    assert movement.reserved_delta == 2
    assert movement.on_hand_delta == 0


def test_guest_can_delete_cancelled_hold(client, tenant, stock, reservation_payload, db):
    created = _create(client, tenant, reservation_payload).json()
    headers = {"X-Shop-Slug": tenant.slug, "X-Reservation-Token": created["access_token"]}
    cancelled = client.post(
        f"/v1/reservations/{created['id']}/cancel",
        json={"reason": "CHANGED_MIND"},
        headers=headers,
    )
    assert cancelled.status_code == 200, cancelled.text

    deleted = client.delete(f"/v1/reservations/{created['id']}", headers=headers)
    assert deleted.status_code == 204, deleted.text

    db.expire_all()
    row = db.get(models.Reservation, uuid.UUID(created["id"]))
    assert row is not None
    assert row.status == "CANCELLED"
    assert row.customer_deleted_at is not None
    assert client.get(f"/v1/reservations/{created['id']}", headers=headers).status_code == 404
    assert (
        client.get(
            f"/v1/shops/{tenant.slug}/reservations/{created['public_ref']}",
            headers={"X-Reservation-Token": created["access_token"]},
        ).status_code
        == 404
    )

    # A repeat delete is harmless: the hold is already hidden from this customer.
    assert client.delete(f"/v1/reservations/{created['id']}", headers=headers).status_code == 204


def test_active_hold_cannot_be_deleted(client, tenant, stock, reservation_payload, db):
    created = _create(client, tenant, reservation_payload).json()
    headers = {"X-Shop-Slug": tenant.slug, "X-Reservation-Token": created["access_token"]}

    response = client.delete(f"/v1/reservations/{created['id']}", headers=headers)
    assert response.status_code == 409
    assert response.json()["code"] == "invalid_state"

    db.expire_all()
    row = db.get(models.Reservation, uuid.UUID(created["id"]))
    assert row is not None
    assert row.customer_deleted_at is None


def test_account_delete_hides_hold_but_keeps_shop_history(client, tenant, stock, reservation_payload, auth, db):
    created = _create(client, tenant, reservation_payload).json()
    customer = _signed_in_customer(db)
    headers = _customer_headers(customer)

    row = db.get(models.Reservation, uuid.UUID(created["id"]))
    assert row is not None
    row.customer_id = customer.id
    db.commit()

    cancelled = client.post(
        f"/v1/me/reservations/{created['id']}/cancel",
        json={"reason": "CHANGED_MIND"},
        headers=headers,
    )
    assert cancelled.status_code == 200, cancelled.text
    assert len(client.get("/v1/me/reservations", headers=headers).json()["items"]) == 1

    deleted = client.delete(f"/v1/me/reservations/{created['id']}", headers=headers)
    assert deleted.status_code == 204, deleted.text
    assert client.get("/v1/me/reservations", headers=headers).json()["items"] == []
    assert client.get(f"/v1/me/reservations/{created['id']}", headers=headers).status_code == 404

    db.expire_all()
    row = db.get(models.Reservation, uuid.UUID(created["id"]))
    assert row is not None
    assert row.customer_deleted_at is not None
    assert row.customer_id == customer.id
    assert any(item["id"] == created["id"] for item in client.get("/v1/staff/reservations", headers=auth).json())


def test_completed_hold_can_be_deleted(client, tenant, stock, reservation_payload, auth, db):
    created = _create(client, tenant, reservation_payload).json()
    completed = client.post(
        f"/v1/staff/reservations/{created['id']}/complete",
        json={},
        headers=auth,
    )
    assert completed.status_code == 200, completed.text
    assert completed.json()["status"] == "COMPLETED"

    headers = {"X-Shop-Slug": tenant.slug, "X-Reservation-Token": created["access_token"]}
    deleted = client.delete(f"/v1/reservations/{created['id']}", headers=headers)
    assert deleted.status_code == 204, deleted.text

    db.expire_all()
    row = db.get(models.Reservation, uuid.UUID(created["id"]))
    assert row is not None
    assert row.status == "COMPLETED"
    assert row.customer_deleted_at is not None
