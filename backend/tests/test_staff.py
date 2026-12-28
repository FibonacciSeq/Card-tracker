from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import select

from app import models
from app.security import create_customer_access_token


def _create(client, tenant, payload, headers=None):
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


def test_staff_login(client, tenant, owner):
    response = client.post(
        "/v1/staff/auth/login",
        json={
            "tenant_slug": tenant.slug,
            "email": owner.email,
            "password": "secret-password",
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["access_token"]


def test_staff_login_rejects_bad_password(client, tenant, owner):
    response = client.post(
        "/v1/staff/auth/login",
        json={
            "tenant_slug": tenant.slug,
            "email": owner.email,
            "password": "wrong",
        },
    )
    assert response.status_code == 401


def test_staff_sees_reserved_and_available(client, tenant, stock, reservation_payload, auth):
    _create(client, tenant, reservation_payload)
    response = client.get("/v1/staff/stock", headers=auth)
    assert response.status_code == 200
    item = response.json()["items"][0]
    assert item["on_hand"] == 3
    assert item["reserved"] == 2
    assert item["available"] == 1


def test_staff_cannot_reduce_below_reserved(client, tenant, stock, reservation_payload, auth):
    _create(client, tenant, reservation_payload)

    response = client.patch(
        f"/v1/staff/stock/{stock.id}",
        json={"quantity": 1},
        headers=auth,
    )
    assert response.status_code == 409

    response = client.post(
        f"/v1/staff/stock/{stock.id}/adjust",
        json={"delta": -3, "reason": "test"},
        headers=auth,
    )
    assert response.status_code == 409


def test_complete_reservation_sells_stock(client, tenant, stock, reservation_payload, auth, db):
    customer = _signed_in_customer(db)
    created = _create(client, tenant, reservation_payload, headers=_customer_headers(customer)).json()

    response = client.post(
        f"/v1/staff/reservations/{created['id']}/complete",
        json={},
        headers=auth,
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "COMPLETED"

    db.expire_all()
    stock_row = db.get(models.Stock, stock.id)
    assert stock_row is not None
    assert stock_row.quantity == 1
    assert stock_row.reserved == 0

    movements = db.query(models.StockMovement).filter_by(stock_id=stock.id).all()
    assert any(m.kind == "SELL" for m in movements)

    notes = list(db.query(models.Notification).filter_by(kind="RESERVATION_COMPLETED").all())
    assert {note.channel for note in notes} == {"in_app", "push"}
    assert all(note.recipient is None for note in notes)
    assert all(note.user_id == customer.id for note in notes)


def test_partial_completion_releases_the_rest(client, tenant, stock, reservation_payload, auth, db):
    created = _create(client, tenant, reservation_payload).json()
    line_id = created["lines"][0]["line_id"]

    response = client.post(
        f"/v1/staff/reservations/{created['id']}/complete",
        json={"lines": [{"line_id": line_id, "complete_quantity": 1, "cancel_quantity": 1}]},
        headers=auth,
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "COMPLETED"

    db.expire_all()
    stock_row = db.get(models.Stock, stock.id)
    assert stock_row is not None
    assert stock_row.quantity == 2
    assert stock_row.reserved == 0


def test_cancel_after_partial_completion_keeps_completed_status(client, tenant, stock, reservation_payload, auth, db):
    created = _create(client, tenant, reservation_payload).json()
    line_id = created["lines"][0]["line_id"]

    response = client.post(
        f"/v1/staff/reservations/{created['id']}/complete",
        json={"lines": [{"line_id": line_id, "complete_quantity": 1, "cancel_quantity": 0}]},
        headers=auth,
    )
    assert response.status_code == 200, response.text

    response = client.post(
        f"/v1/staff/reservations/{created['id']}/status",
        json={"status": "CANCELLED", "reason": "customer changed their mind"},
        headers=auth,
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "COMPLETED"

    db.expire_all()
    stock_row = db.get(models.Stock, stock.id)
    assert stock_row is not None
    assert stock_row.quantity == 2
    assert stock_row.reserved == 0


def test_record_in_store_sale(client, tenant, stock, auth, db):
    response = client.post(
        f"/v1/staff/stock/{stock.id}/sell",
        json={"quantity": 2},
        headers=auth,
    )
    assert response.status_code == 200, response.text
    assert response.json()["on_hand"] == 1

    db.expire_all()
    stock_row = db.get(models.Stock, stock.id)
    assert stock_row is not None and stock_row.quantity == 1


def test_dashboard(client, tenant, stock, reservation_payload, auth):
    _create(client, tenant, reservation_payload)
    response = client.get("/v1/staff/dashboard", headers=auth)
    assert response.status_code == 200
    data = response.json()
    assert data["pending_reservations"] == 1
    assert data["active_reservations"] == 1
    assert data["today_sales_minor"] == 0
    assert data["today_sales_total_minor"] == 0


def test_dashboard_sums_in_store_sales(client, stock, auth):
    sold = client.post(
        f"/v1/staff/stock/{stock.id}/sell",
        headers=auth,
        json={"quantity": 2, "reason": "dashboard total"},
    )
    assert sold.status_code == 200

    data = client.get("/v1/staff/dashboard", headers=auth).json()
    assert data["today_sales_minor"] == 2
    assert data["today_sales_total_minor"] == 250000


def test_dashboard_uses_reservation_line_price_for_app_sales(client, tenant, stock, reservation_payload, auth, db):
    created = _create(client, tenant, reservation_payload).json()
    db.expire_all()
    line = db.scalar(
        select(models.ReservationLine).where(models.ReservationLine.reservation_id == uuid.UUID(created["id"]))
    )
    assert line is not None
    line.unit_price_minor = 999
    db.add(
        models.StockMovement(
            tenant_id=tenant.id,
            stock_id=stock.id,
            reservation_id=uuid.UUID(created["id"]),
            line_id=line.id,
            kind="SELL",
            on_hand_delta=-1,
            reserved_delta=-1,
            on_hand_after=stock.quantity - 1,
            reserved_after=stock.reserved - 1,
            reason="reservation completed",
        )
    )
    db.commit()

    data = client.get("/v1/staff/dashboard", headers=auth).json()
    assert data["today_sales_minor"] == 1
    assert data["today_sales_total_minor"] == 999


def test_confirm_then_ready(client, tenant, stock, reservation_payload, auth):
    created = _create(client, tenant, reservation_payload).json()

    response = client.post(
        f"/v1/staff/reservations/{created['id']}/status",
        json={"status": "CONFIRMED"},
        headers=auth,
    )
    assert response.status_code == 200
    assert response.json()["status"] == "CONFIRMED"

    response = client.post(
        f"/v1/staff/reservations/{created['id']}/status",
        json={"status": "READY"},
        headers=auth,
    )
    assert response.status_code == 200
    assert response.json()["status"] == "READY"


def test_status_updates_notify_the_customer_in_app(client, tenant, stock, reservation_payload, auth, db):
    customer = _signed_in_customer(db)
    created = _create(client, tenant, reservation_payload, headers=_customer_headers(customer)).json()

    response = client.post(
        f"/v1/staff/reservations/{created['id']}/status",
        json={"status": "CONFIRMED"},
        headers=auth,
    )
    assert response.status_code == 200, response.text

    notes = list(db.query(models.Notification).filter_by(kind="RESERVATION_CONFIRMED").all())
    assert {note.channel for note in notes} == {"in_app", "push"}
    assert all(note.recipient is None for note in notes)
    assert all(note.user_id == customer.id for note in notes)


def test_staff_cannot_read_other_reservation(client, tenant, other_tenant, stock, reservation_payload, owner, db):
    created = _create(client, tenant, reservation_payload).json()

    other_owner = models.User(
        id=uuid.uuid4(),
        tenant_id=other_tenant.id,
        email="other@example.com",
        role="owner",
    )
    db.add(other_owner)
    db.commit()

    from app.security import create_access_token

    token = create_access_token(other_owner.id, other_tenant.id, "owner", other_owner.password_hash)
    headers = {"Authorization": f"Bearer {token}"}
    response = client.get(f"/v1/staff/reservations/{created['id']}", headers=headers)
    assert response.status_code == 404


def test_staff_reservation_view_includes_contact_details(client, tenant, stock, reservation_payload, auth):
    """Staff need contact details and the note; the public view must not add them."""
    created = _create(client, tenant, reservation_payload)
    assert created.status_code == 201, created.text
    public = created.json()
    assert "customer_email" not in public
    assert "customer_phone" not in public
    assert "note" not in public

    listing = client.get("/v1/staff/reservations", headers=auth)
    assert listing.status_code == 200
    assert listing.json()[0]["customer_name"] == reservation_payload["customer"]["name"]

    detail = client.get(f"/v1/staff/reservations/{public['id']}", headers=auth)
    assert detail.status_code == 200
    data = detail.json()
    assert data["customer_name"] == reservation_payload["customer"]["name"]
    assert data["customer_email"] == reservation_payload["customer"]["email"]
    assert data["customer_phone"] == reservation_payload["customer"]["phone"]
    assert data["note"] == reservation_payload["note"]
    assert data["lines"][0]["image_small"] == "https://example.test/bolt-small.jpg"
    assert data["lines"][0]["image_normal"] == "https://example.test/bolt-normal.jpg"


def test_settings_do_not_leak_staff_only_fields_to_the_public_profile(client, tenant, auth):
    staff = client.get("/v1/staff/settings", headers=auth)
    assert staff.status_code == 200
    assert "notification_email" not in staff.json()

    public = client.get(f"/v1/shops/{tenant.slug}")
    assert public.status_code == 200
    assert "notification_email" not in public.json()


def test_contact_address_is_hidden_from_customers_until_enabled(client, tenant, auth):
    hidden = client.patch(
        "/v1/staff/settings",
        headers=auth,
        json={
            "contact": {"email": "owner@example.com", "address": "Knez Mihailova 10, Belgrade"},
            "show_address": False,
        },
    )
    assert hidden.status_code == 200, hidden.text
    assert hidden.json()["contact"]["address"] == "Knez Mihailova 10, Belgrade"
    assert hidden.json()["show_address"] is False

    public = client.get(f"/v1/shops/{tenant.slug}")
    assert public.json()["contact"] == {"email": "owner@example.com"}
    directory = client.get("/v1/shops")
    assert "address" not in directory.json()[0]["contact"]

    shown = client.patch("/v1/staff/settings", headers=auth, json={"show_address": True})
    assert shown.status_code == 200
    assert shown.json()["contact"]["address"] == "Knez Mihailova 10, Belgrade"
    assert shown.json()["show_address"] is True

    public = client.get(f"/v1/shops/{tenant.slug}")
    assert public.json()["contact"]["address"] == "Knez Mihailova 10, Belgrade"
    directory = client.get("/v1/shops")
    assert directory.json()[0]["contact"]["address"] == "Knez Mihailova 10, Belgrade"


def test_public_shop_without_settings_has_no_contact_address(client, tenant, db):
    tenant.settings = None
    db.commit()

    public = client.get(f"/v1/shops/{tenant.slug}")
    assert public.status_code == 200
    assert public.json()["contact"] == {}


def test_staff_get_an_in_app_alert_when_a_reservation_is_created(client, tenant, stock, reservation_payload, db, owner):
    created = _create(client, tenant, reservation_payload)
    assert created.status_code == 201, created.text

    db.expire_all()
    # Shop-side events no longer send email: the owner's admin inbox is the
    # delivery, so there is one in-app row per active staff account.
    notes = list(db.query(models.Notification).filter_by(kind="RESERVATION_CREATED").all())
    assert len(notes) == 1
    assert notes[0].user_id == owner.id
    assert notes[0].channel == "in_app"
    assert notes[0].recipient is None
    assert notes[0].sent_at is not None


def test_new_stock_rejects_a_mismatched_currency(client, tenant, card, auth):
    response = client.post(
        "/v1/staff/stock",
        headers=auth,
        json={
            "card_id": str(card.id),
            "finish": "foil",
            "condition": "NM",
            "language": "en",
            "quantity": 1,
            "price_minor": 1000,
            "currency": "EUR",
        },
    )
    assert response.status_code == 422
    assert "shop currency" in response.json()["detail"]


def test_new_stock_rejects_an_invalid_language(client, tenant, card, auth):
    response = client.post(
        "/v1/staff/stock",
        headers=auth,
        json={
            "card_id": str(card.id),
            "finish": "etched",
            "condition": "NM",
            "language": "english",
            "quantity": 1,
            "price_minor": 1000,
        },
    )
    assert response.status_code == 422
    assert "language" in response.json()["detail"]


def test_reservations_can_be_listed_as_open_or_finished(client, tenant, stock, reservation_payload, auth):
    first = _create(client, tenant, reservation_payload).json()["id"]
    client.post(f"/v1/staff/reservations/{first}/complete", json={}, headers=auth)
    second = _create(client, tenant, {**reservation_payload, "items": [{"stock_id": str(stock.id), "quantity": 1}]})
    assert second.status_code == 201, second.text

    def listed(status):
        response = client.get(f"/v1/staff/reservations?status={status}", headers=auth)
        return [row["id"] for row in response.json()]

    assert listed("OPEN") == [second.json()["id"]]
    [row] = client.get("/v1/staff/reservations?status=OPEN", headers=auth).json()
    assert (row["line_count"], row["copy_count"]) == (1, 1)
    assert listed("finished") == [first]
    assert listed("COMPLETED") == [first]


def test_marking_cards_missing_is_not_logged_as_a_completed_reservation(
    client, tenant, stock, reservation_payload, auth
):
    created = _create(client, tenant, reservation_payload).json()
    line_id = created["lines"][0]["line_id"]
    response = client.post(
        f"/v1/staff/reservations/{created['id']}/complete",
        json={"lines": [{"line_id": line_id, "cancel_quantity": 1}]},
        headers=auth,
    )
    assert response.status_code == 200, response.text
    assert response.json()["status"] == "REQUESTED"

    [event] = client.get("/v1/staff/audit?action=reservation.missing", headers=auth).json()
    assert event["summary"] == f"Marked cards in hold {created['public_ref']} as missing"
    assert client.get("/v1/staff/audit?action=reservation.complete", headers=auth).json() == []
