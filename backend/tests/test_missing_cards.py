"""What a hold costs and says once the shop takes missing cards off it."""

from __future__ import annotations

import uuid
from datetime import timedelta

import pytest

from app import models
from app.config import settings
from app.security import create_customer_access_token
from app.services import notifications, reservations


@pytest.fixture
def customer(db):
    row = models.User(id=uuid.uuid4(), email="marko@example.com", role="customer", display_name="Marko")
    db.add(row)
    db.commit()
    return row


def _reserve(client, tenant, payload, customer):
    headers = {"Authorization": f"Bearer {create_customer_access_token(customer.id)}"}
    response = client.post(f"/v1/shops/{tenant.slug}/reservations", json=payload, headers=headers)
    assert response.status_code == 201, response.text
    return response.json(), headers


def _take(client, auth, hold, line, *, collected=0, missing=0):
    response = client.post(
        f"/v1/staff/reservations/{hold['id']}/complete",
        json={"lines": [{"line_id": line, "complete_quantity": collected, "cancel_quantity": missing}]},
        headers=auth,
    )
    assert response.status_code == 200, response.text
    return response.json()


def _latest(db, kind, channel="in_app"):
    return (
        db.query(models.Notification)
        .filter_by(kind=kind, channel=channel)
        .filter(models.Notification.user_id.is_not(None))
        .all()
    )


def test_missing_card_lowers_the_total_and_is_named(client, tenant, stock, reservation_payload, auth, db, customer):
    hold, headers = _reserve(client, tenant, reservation_payload, customer)
    assert hold["total"]["amount_minor"] == 250000

    changed = _take(client, auth, hold, hold["lines"][0]["line_id"], missing=1)
    assert changed["total"]["amount_minor"] == 125000
    assert client.get("/v1/me/reservations", headers=headers).json()["items"][0]["total"]["amount_minor"] == 125000

    (push,) = _latest(db, "RESERVATION_UPDATED", "push")
    subject, body = notifications.render(push, tenant)
    assert subject == f"Cards taken off reservation {hold['public_ref']}"
    assert "1 x Lightning Bolt" in body
    assert notifications.push_url(push, tenant) == f"{settings.public_app_url}/reservation/{hold['id']}"

    client.post(f"/v1/staff/reservations/{hold['id']}/complete", json={}, headers=auth)
    done = client.get(f"/v1/staff/reservations/{hold['id']}", headers=auth).json()
    assert (done["status"], done["total"]["amount_minor"]) == ("COMPLETED", 125000)


def test_collecting_some_cards_sends_no_push(client, tenant, stock, reservation_payload, auth, db, customer):
    hold, _ = _reserve(client, tenant, reservation_payload, customer)
    changed = _take(client, auth, hold, hold["lines"][0]["line_id"], collected=1)
    assert changed["total"]["amount_minor"] == 250000
    assert _latest(db, "RESERVATION_UPDATED", "push") == []


def test_last_card_missing_names_it_and_keeps_the_asked_total(
    client, tenant, stock, reservation_payload, auth, db, customer
):
    hold, _ = _reserve(client, tenant, reservation_payload, customer)
    closed = _take(client, auth, hold, hold["lines"][0]["line_id"], missing=2)
    assert (closed["status"], closed["total"]["amount_minor"]) == ("CANCELLED", 250000)
    (note,) = [row for row in _latest(db, "RESERVATION_CANCELLED") if row.user_id == customer.id]
    assert "2 x Lightning Bolt" in notifications.render(note, tenant)[1]


def test_collecting_with_a_missing_card_says_what_was_left_out(
    client, tenant, stock, reservation_payload, auth, db, customer
):
    hold, _ = _reserve(client, tenant, reservation_payload, customer)
    done = _take(client, auth, hold, hold["lines"][0]["line_id"], collected=1, missing=1)
    assert (done["status"], done["total"]["amount_minor"]) == ("COMPLETED", 125000)
    (note,) = _latest(db, "RESERVATION_COMPLETED")
    assert "Not included: 1 x Lightning Bolt" in notifications.render(note, tenant)[1]


def test_releasing_the_rest_of_a_partly_collected_hold_leaves_the_sale(
    client, tenant, stock, reservation_payload, auth, db, customer
):
    hold, _ = _reserve(client, tenant, reservation_payload, customer)
    _take(client, auth, hold, hold["lines"][0]["line_id"], collected=1)
    closed = client.post(f"/v1/staff/reservations/{hold['id']}/status", json={"status": "CANCELLED"}, headers=auth)
    assert (closed.json()["status"], closed.json()["total"]["amount_minor"]) == ("COMPLETED", 125000)


def test_special_order_notification_opens_the_order(tenant):
    row = models.Notification(tenant_id=tenant.id, kind="CARD_REQUEST_QUOTED", payload={"request_id": "r1"})
    assert notifications.push_url(row, tenant) == f"{settings.public_app_url}/requests/r1"
    row.payload = {"stock_id": "s1"}
    assert notifications.push_url(row, tenant) == notifications.app_card_url(tenant, row.payload)


def test_order_for_a_typed_name_uses_the_card_the_shop_picks(client, tenant, stock, second_stock, auth, db, customer):
    created = client.post(
        f"/v1/shops/{tenant.slug}/card-requests",
        json={
            "customer": {"name": "Marko", "email": "marko@example.com", "phone": "+381601234567"},
            "requested_name": "Bolt of lightning",
        },
        headers={"Authorization": f"Bearer {create_customer_access_token(customer.id)}"},
    ).json()
    base = f"/v1/staff/card-requests/{created['id']}"
    assert client.post(f"{base}/quote", json={"quote_price_minor": 1000}, headers=auth).status_code == 200
    accepted = client.post(
        f"/v1/card-requests/{created['id']}/accept",
        headers={"X-Shop-Slug": tenant.slug, "X-Card-Request-Token": created["access_token"]},
    )
    assert accepted.status_code == 200, accepted.text

    unnamed = client.post(f"{base}/convert", json={}, headers=auth)
    assert unnamed.status_code == 409
    assert "Choose the card in your stock" in str(unnamed.json())
    # The foil copy is not what the customer asked for.
    wrong = client.post(f"{base}/convert", json={"stock_id": str(second_stock.id)}, headers=auth)
    assert wrong.status_code == 409

    done = client.post(f"{base}/convert", json={"stock_id": str(stock.id)}, headers=auth)
    assert done.status_code == 200, done.text
    assert (done.json()["status"], done.json()["set_code"]) == ("CONVERTED", "LEB")
    assert done.json()["card_id"] == str(stock.card_id)

    (push,) = _latest(db, "CARD_REQUEST_CONVERTED", "push")
    assert notifications.push_url(push, tenant).endswith(f"/reservation/{done.json()['reservation_id']}")


@pytest.mark.parametrize("ending", ["expired", "cancelled"])
def test_customer_hears_which_cards_of_a_partly_collected_hold_went_back(
    client, tenant, stock, reservation_payload, auth, db, customer, ending
):
    hold, _ = _reserve(client, tenant, reservation_payload, customer)
    client.post(f"/v1/staff/reservations/{hold['id']}/status", json={"status": "CONFIRMED"}, headers=auth)
    _take(client, auth, hold, hold["lines"][0]["line_id"], collected=1)
    if ending == "expired":
        assert reservations.expire_due_reservations(db, now=models.utcnow() + timedelta(days=60)) == 1
    else:
        client.post(f"/v1/staff/reservations/{hold['id']}/status", json={"status": "CANCELLED"}, headers=auth)

    (push,) = _latest(db, "RESERVATION_COMPLETED", "push")
    assert "Not included: 1 x Lightning Bolt" in notifications.render(push, tenant)[1]


def test_hold_that_ends_untouched_names_no_missing_cards(
    client, tenant, stock, reservation_payload, auth, db, customer
):
    hold, _ = _reserve(client, tenant, reservation_payload, customer)
    client.post(f"/v1/staff/reservations/{hold['id']}/status", json={"status": "CANCELLED"}, headers=auth)
    (note,) = _latest(db, "RESERVATION_CANCELLED")
    assert "took these off" not in notifications.render(note, tenant)[1]
