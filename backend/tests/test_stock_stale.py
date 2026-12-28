from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from app import models
from app.services import scryfall_pricing


def _ids(response) -> list[str]:
    return [item["stock_id"] for item in response.json()["items"]]


def test_stale_filter_only_returns_untouched_online_stock(client, tenant, stock, second_stock, auth, db):
    stock.updated_at = datetime.now(UTC) - timedelta(days=8)
    second_stock.updated_at = datetime.now(UTC)
    db.commit()

    stale = client.get("/v1/staff/stock?stale=true", headers=auth)
    assert stale.status_code == 200
    assert _ids(stale) == [str(stock.id)]

    # Offline rows never count as stale, even when they are old.
    stock.is_online = False
    db.commit()
    assert _ids(client.get("/v1/staff/stock?stale=true", headers=auth)) == []

    # The archived view ignores the stale switch.
    stock.is_online = True
    stock.archived_at = datetime.now(UTC)
    db.commit()
    archived = client.get("/v1/staff/stock?stale=true&archived=true", headers=auth)
    assert _ids(archived) == [str(stock.id)]


def test_confirm_stock_refreshes_updated_at_and_is_audited(client, stock, auth, db):
    old = datetime.now(UTC) - timedelta(days=8)
    stock.updated_at = old
    db.commit()

    response = client.post(f"/v1/staff/stock/{stock.id}/confirm", headers=auth)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["on_hand"] == 3
    assert body["reserved"] == 0
    assert body["available"] == 3
    confirmed = datetime.fromisoformat(body["updated_at"])
    if confirmed.tzinfo is None:
        confirmed = confirmed.replace(tzinfo=UTC)
    assert confirmed > old

    db.expire_all()
    row = db.get(models.Stock, stock.id)
    assert row is not None
    refreshed = row.updated_at if row.updated_at.tzinfo else row.updated_at.replace(tzinfo=UTC)
    assert refreshed > old

    events = client.get("/v1/staff/audit?action=stock.confirm", headers=auth).json()
    assert len(events) == 1
    assert events[0]["action"] == "stock.confirm"
    assert events[0]["data"] == {"on_hand": 3, "reserved": 0, "available": 3}

    assert client.get("/v1/staff/stock?stale=true", headers=auth).json()["items"] == []


def test_confirm_rejects_archived_stock(client, stock, auth, db):
    stock.archived_at = datetime.now(UTC)
    db.commit()

    response = client.post(f"/v1/staff/stock/{stock.id}/confirm", headers=auth)
    assert response.status_code == 409
    assert "Archived stock" in response.json()["detail"]


def test_confirm_is_tenant_scoped(client, stock, auth, db, other_tenant):
    other_stock = models.Stock(
        id=uuid.uuid4(),
        tenant_id=other_tenant.id,
        card_id=stock.card_id,
        finish="foil",
        condition="NM",
        language="en",
        quantity=1,
        price_minor=100,
        currency=other_tenant.currency,
        is_online=True,
    )
    db.add(other_stock)
    db.commit()

    response = client.post(f"/v1/staff/stock/{other_stock.id}/confirm", headers=auth)
    assert response.status_code == 404


def test_holds_and_price_updates_do_not_count_as_checking(client, tenant, stock, card, auth, db, reservation_payload):
    old = datetime.now(UTC) - timedelta(days=30)
    stock.updated_at = old
    tenant.currency = stock.currency = "EUR"
    card.scryfall_prices = {"eur": "3.00"}
    db.commit()

    def waiting() -> int:
        return len(client.get("/v1/staff/stock?stale=true", headers=auth).json()["items"])

    rules = {"minimum_price_minor": 0, "markup_percent": 0, "rounding_increment_minor": 100}
    assert scryfall_pricing.reprice_tenant_stock(db, tenant, rules) == (1, 0)
    db.commit()
    assert waiting() == 1

    hold = client.post(f"/v1/shops/{tenant.slug}/reservations", json=reservation_payload).json()
    assert waiting() == 1
    client.post(
        f"/v1/staff/reservations/{hold['id']}/complete",
        json={"lines": [{"line_id": hold["lines"][0]["line_id"], "complete_quantity": 1, "cancel_quantity": 0}]},
        headers=auth,
    )
    client.post(f"/v1/staff/reservations/{hold['id']}/status", json={"status": "CANCELLED"}, headers=auth)
    db.expire_all()
    assert (stock.quantity, stock.reserved) == (2, 0)
    assert waiting() == 1

    client.post(f"/v1/staff/stock/{stock.id}/confirm", headers=auth)
    assert waiting() == 0
