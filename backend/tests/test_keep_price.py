"""A price the shop types itself stays when prices follow Scryfall."""

from __future__ import annotations

import pytest

from app import models
from app.services import scryfall_pricing

RULES = {"minimum_price_minor": 50, "markup_percent": 0, "rounding_increment_minor": 100}
CSV = "card_name,set_code,collector_number,finish,condition,language,quantity,price,currency,is_online\n"


@pytest.fixture
def market(db, tenant, card, stock):
    """The shop follows Scryfall, where the card costs 1.00, so it sells for 2.00."""
    card.scryfall_prices = {"eur": "1.00"}
    tenant.currency = stock.currency = "EUR"
    tenant.settings.scryfall_pricing = {"enabled": True, **RULES}
    db.commit()


def _reprice(db, tenant, stock) -> int:
    db.expire_all()
    scryfall_pricing.reprice_tenant_stock(db, db.get(models.Tenant, tenant.id), RULES)
    db.commit()
    return db.get(models.Stock, stock.id).price_minor


def test_typed_price_is_kept_until_the_shop_lets_it_go(client, auth, db, tenant, stock, market):
    url = f"/v1/staff/stock/{stock.id}"
    assert client.patch(url, json={"quantity": 4}, headers=auth).json()["keep_price"] is False
    saved = client.patch(url, json={"price_minor": 99900}, headers=auth).json()
    assert saved["keep_price"] is True
    assert _reprice(db, tenant, stock) == 99900

    assert client.patch(url, json={"keep_price": False}, headers=auth).json()["keep_price"] is False
    assert _reprice(db, tenant, stock) == 200


def test_typed_price_can_follow_at_once(client, auth, db, tenant, stock, market):
    body = {"price_minor": 99900, "keep_price": False}
    assert client.patch(f"/v1/staff/stock/{stock.id}", json=body, headers=auth).json()["keep_price"] is False
    assert _reprice(db, tenant, stock) == 200


def test_shops_that_set_every_price_do_not_mark_them(client, auth, stock):
    saved = client.patch(f"/v1/staff/stock/{stock.id}", json={"price_minor": 99900}, headers=auth).json()
    assert saved["keep_price"] is False


@pytest.mark.parametrize(("sent", "kept"), [({}, True), ({"keep_price": False}, False)])
def test_added_card_keeps_its_typed_price(client, auth, card, market, sent, kept):
    body = {"card_id": str(card.id), "condition": "LP", "quantity": 1, "price_minor": 500, **sent}
    assert client.post("/v1/staff/stock", json=body, headers=auth).json()["keep_price"] is kept


def test_card_added_back_from_the_archive_keeps_its_new_price(client, auth, card, stock, market):
    client.post(f"/v1/staff/stock/{stock.id}/sell", json={"quantity": 3}, headers=auth)
    body = {"card_id": str(card.id), "quantity": 1, "price_minor": 500}
    added = client.post("/v1/staff/stock", json=body, headers=auth).json()
    assert (added["stock_id"], added["keep_price"]) == (str(stock.id), True)


def test_import_leaves_a_kept_price_alone(client, auth, db, stock, market):
    client.patch(f"/v1/staff/stock/{stock.id}", json={"price_minor": 99900}, headers=auth)
    response = client.post(
        "/v1/staff/stock/import",
        files={
            "file": ("stock.csv", f"{CSV}Lightning Bolt,LEB,161,nonfoil,NM,en,5,3.00,EUR,true\n".encode(), "text/csv")
        },
        data={"dry_run": "false"},
        headers=auth,
    )
    assert response.json()["updated"] == 1, response.text
    db.expire_all()
    row = db.get(models.Stock, stock.id)
    assert (row.quantity, row.price_minor) == (5, 99900)
