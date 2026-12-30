"""A shop can change the currency it works in without changing what cards are worth."""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

import pytest

from app import models
from app.services import exchange_rates, shop_currency

RATES = {("RSD", "EUR"): "0.0085", ("EUR", "RSD"): "117.2", ("USD", "EUR"): "0.9"}


@pytest.fixture(autouse=True)
def rates(monkeypatch):
    def rate(source, target):
        if source == target:
            return exchange_rates.ExchangeRate(source, target, Decimal(1), date(2026, 12, 30))
        if (source, target) not in RATES:
            raise exchange_rates.ExchangeRateError("no rate")
        return exchange_rates.ExchangeRate(source, target, Decimal(RATES[source, target]), date(2026, 12, 30))

    monkeypatch.setattr(exchange_rates, "get_latest_rate", rate)


def _change(client, auth, currency, **more):
    return client.patch("/v1/staff/settings", json={"currency": currency, **more}, headers=auth)


@pytest.mark.parametrize(
    ("amount", "rate", "currency", "expected"),
    [
        (0, "117.2", "RSD", 0),
        (150, "117.2", "RSD", 17_600),
        (125_000, "0.0085", "EUR", 1_063),
        (1, "0.0085", "EUR", 1),
        (1, "0.5", "RSD", 100),
    ],
)
def test_amounts_keep_their_value(amount, rate, currency, expected):
    assert shop_currency.convert(amount, Decimal(rate), currency) == expected


@pytest.mark.parametrize(
    ("increment", "rate", "expected"), [(500, "0.0085", 100), (100, "117.2", 10_000), (500, "117.2", 50_000)]
)
def test_rounding_stays_a_round_number(increment, rate, expected):
    assert shop_currency.convert_rounding(increment, Decimal(rate)) == expected


def test_change_converts_prices_and_rules(client, auth, db, tenant, other_tenant, card, stock):
    archived = models.Stock(
        tenant_id=tenant.id,
        card_id=card.id,
        finish="foil",
        price_minor=20_000,
        currency="RSD",
        archived_at=models.utcnow(),
    )
    foreign = models.Stock(tenant_id=other_tenant.id, card_id=card.id, price_minor=20_000, currency="RSD")
    db.add_all([archived, foreign])
    tenant.settings.stock_import_pricing = {"threshold_minor": 10_000, "fixed_price_minor": 5_000, "markup_percent": 20}
    db.commit()

    response = _change(client, auth, "EUR")
    assert response.status_code == 200
    assert response.json()["currency"] == "EUR"
    assert client.get(f"/v1/shops/{tenant.slug}").json()["currency"] == "EUR"
    db.expire_all()
    assert (stock.price_minor, stock.currency) == (1_063, "EUR")
    assert (archived.price_minor, archived.currency) == (170, "EUR")
    assert (foreign.price_minor, foreign.currency) == (20_000, "RSD")
    assert tenant.settings.stock_import_pricing == {
        "threshold_minor": 85,
        "fixed_price_minor": 43,
        "markup_percent": 20,
    }
    event = db.query(models.AuditEvent).filter_by(action="settings.update").one()
    assert event.summary == "Changed the shop currency from RSD to EUR"


def test_market_prices_are_worked_out_again_but_kept_ones_converted(client, auth, db, tenant, card, stock):
    card.scryfall_prices = {"eur": "3.20", "usd": "4.00"}
    kept = models.Stock(
        tenant_id=tenant.id, card_id=card.id, condition="LP", price_minor=100_000, currency="RSD", keep_price=True
    )
    db.add(kept)
    tenant.settings.scryfall_pricing = {
        "enabled": True,
        "minimum_price_minor": 10_000,
        "markup_percent": 0,
        "rounding_increment_minor": 500,
    }
    db.commit()

    body = _change(client, auth, "EUR").json()
    assert body["scryfall_min_price_minor"] == 85
    assert body["scryfall_rounding_increment"] == 1
    assert body["repriced_stock"] == 1
    db.expire_all()
    assert stock.price_minor == 400
    assert kept.price_minor == 850


def test_same_currency_or_none_changes_nothing(client, auth, db, stock):
    assert _change(client, auth, "RSD").status_code == 200
    assert _change(client, auth, None).status_code == 200
    db.expire_all()
    assert stock.price_minor == 125_000
    assert db.query(models.AuditEvent).filter_by(action="settings.update").count() == 0


def test_a_failed_change_leaves_everything(client, auth, db, tenant, stock):
    assert _change(client, auth, "XXX").status_code == 422
    missing = _change(client, auth, "GBP", hold_hours=5)
    assert missing.status_code == 503
    assert "Nothing was changed" in missing.json()["detail"]

    tenant.currency = stock.currency = "EUR"
    stock.price_minor = 2_000_000_000
    db.commit()
    assert _change(client, auth, "RSD").status_code == 422
    db.expire_all()
    assert (tenant.currency, stock.currency, stock.price_minor) == ("EUR", "EUR", 2_000_000_000)
    assert tenant.settings.hold_hours == 24


def test_holds_keep_their_currency_and_new_ones_use_the_new(client, auth, tenant, stock, reservation_payload):
    url = f"/v1/shops/{tenant.slug}/reservations"
    old = client.post(url, json=reservation_payload, headers={"Idempotency-Key": str(uuid.uuid4())}).json()
    assert _change(client, auth, "EUR").status_code == 200
    held = client.get(f"/v1/staff/reservations/{old['id']}", headers=auth).json()
    assert held["total"] == old["total"]
    assert held["total"]["currency"] == "RSD"

    reservation_payload["items"][0]["quantity"] = 1
    new = client.post(url, json=reservation_payload, headers={"Idempotency-Key": str(uuid.uuid4())})
    assert new.status_code == 201
    assert new.json()["total"] == {"amount_minor": 1_063, "currency": "EUR"}


def test_todays_total_counts_sales_from_before_the_change(client, auth, db, tenant, stock):
    def total():
        return client.get("/v1/staff/dashboard", headers=auth).json()["today_sales_total_minor"]

    def sell():
        assert client.post(f"/v1/staff/stock/{stock.id}/sell", json={"quantity": 1}, headers=auth).status_code == 200

    sell()
    assert total() == 125_000
    assert _change(client, auth, "EUR").status_code == 200
    assert total() == 1_063
    sell()
    assert total() == 2_126

    # Without a rate, only the part that needs one is left out.
    db.query(models.StockMovement).filter_by(currency="RSD").update({"currency": "CHF"})
    db.commit()
    assert total() == 1_063
