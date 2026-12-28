"""Regressions found in the December 2026 project review."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from app import models
from app.config import settings
from app.security import create_access_token, create_customer_access_token, hash_password
from app.services import accounts, favorite_shops, want_list
from app.workers import expiry
from app.workers import notifications as worker

HEADER = "name,set_code,collector_number,finish,condition,language,quantity,price,currency,is_online\n"


def _customer(db, email="follower@example.com", **values) -> models.User:
    row = models.User(tenant_id=None, email=email, role="customer", is_active=True, **values)
    db.add(row)
    db.commit()
    return row


def _staff_auth(db, tenant) -> dict[str, str]:
    row = models.User(tenant_id=tenant.id, email="clerk@example.com", role="staff", is_active=True)
    db.add(row)
    db.commit()
    return {"Authorization": f"Bearer {create_access_token(row.id, tenant.id, 'staff', None)}"}


def _catalog(db, count: int, *, name: str | None = None) -> list[models.Card]:
    cards = [
        models.Card(
            provider_card_id=uuid.uuid4().hex,
            name=name or f"Card {index:02}",
            set_code=f"S{index:02}",
            set_name=f"Set {index:02}",
            collector_number="1",
        )
        for index in range(count)
    ]
    db.add_all(cards)
    db.commit()
    return cards


def _import(client, auth, cards, quantity=1, price="100.00", online="true"):
    rows = "".join(f"{c.name},{c.set_code},1,nonfoil,NM,en,{quantity},{price},RSD,{online}\n" for c in cards)
    response = client.post(
        "/v1/staff/stock/import",
        files={"file": ("stock.csv", (HEADER + rows).encode(), "text/csv")},
        data={"dry_run": "false"},
        headers=auth,
    )
    assert response.status_code == 200, response.text
    assert response.json()["errors"] == []


def _notes(db, kind="FAVORITE_SHOP_STOCK", channel="in_app") -> list[models.Notification]:
    return db.query(models.Notification).filter_by(kind=kind, channel=channel).order_by(models.Notification.id).all()


def _adjust(client, auth, stock_id, delta=1):
    body = {"delta": delta, "reason": "count"}
    assert client.post(f"/v1/staff/stock/{stock_id}/adjust", json=body, headers=auth).status_code == 200


# --- Stock notices -----------------------------------------------------------


def test_an_import_sends_each_follower_one_summary(client, auth, db, tenant):
    follower = _customer(db)
    db.add(models.FavoriteShop(tenant_id=tenant.id, user_id=follower.id))
    cards = _catalog(db, 40)
    db.commit()

    _import(client, auth, cards)

    (note,) = _notes(db)
    assert note.payload["count"] == 40
    assert len(_notes(db, channel="push")) == 1
    feed = client.get(
        "/v1/me/notifications",
        headers={"Authorization": f"Bearer {create_customer_access_token(follower.id)}"},
    ).json()
    assert feed["items"][0]["title"] == "40 new cards at Bolt Shop"

    # Neither a price change nor a later recount of an announced card is news.
    _import(client, auth, cards, price="200.00")
    for stock_id in db.query(models.Stock.id).limit(3):
        _adjust(client, auth, stock_id[0])
    assert len(_notes(db)) == 1

    # Putting hidden cards back online is.
    _import(client, auth, cards[:2], online="false", price="200.00", quantity=2)
    _import(client, auth, cards[:2], online="true", price="200.00", quantity=2)
    assert [note.payload["count"] for note in _notes(db)] == [40, 2]


def test_restocking_cards_in_turn_does_not_repeat_notices(client, auth, db, tenant, card, stock, second_stock):
    follower = _customer(db)
    db.add(models.FavoriteShop(tenant_id=tenant.id, user_id=follower.id))
    db.add(models.WishlistItem(user_id=follower.id, card_id=card.id))
    db.commit()

    for row in (stock, second_stock, stock, second_stock):
        _adjust(client, auth, row.id)

    expected = [str(stock.id), str(second_stock.id)]
    assert [note.payload["stock_id"] for note in _notes(db)] == expected
    assert [note.payload["stock_id"] for note in _notes(db, "WISHLIST_STOCK")] == expected


def test_a_released_hold_is_not_new_stock(client, auth, db, tenant, stock, reservation_payload):
    db.add(models.FavoriteShop(tenant_id=tenant.id, user_id=_customer(db).id))
    db.commit()
    hold = client.post(f"/v1/shops/{tenant.slug}/reservations", json=reservation_payload).json()
    body = {"status": "CANCELLED"}
    assert client.post(f"/v1/staff/reservations/{hold['id']}/status", json=body, headers=auth).status_code == 200
    assert _notes(db) == []


def test_arrivals_without_followers_are_silent(db, tenant, stock, second_stock):
    assert favorite_shops.notify_arrivals(db, tenant, [stock, second_stock]) == 0


# --- Push --------------------------------------------------------------------


def test_signing_out_everywhere_stops_push(client, db):
    customer = _customer(db)
    db.add(models.PushToken(user_id=customer.id, token="t", token_hash="h", platform="ios"))
    db.commit()
    accounts.revoke_customer_refresh_tokens(db, customer.id)
    db.expire_all()
    assert db.query(models.PushToken).one().revoked_at is not None


def test_quiet_hours_delay_push_until_morning(db, tenant):
    tenant.timezone = "Europe/Belgrade"
    customer = _customer(db, quiet_hours_enabled=True)
    db.add(models.PushToken(user_id=customer.id, token="t", token_hash="h", platform="ios"))
    row = models.Notification(
        tenant_id=tenant.id, user_id=customer.id, kind="RESERVATION_READY", payload={}, channel="push"
    )
    email = models.Notification(
        tenant_id=tenant.id,
        user_id=customer.id,
        kind="RESERVATION_READY",
        payload={},
        channel="email",
        recipient="follower@example.com",
    )
    db.add_all([row, email])
    db.commit()
    sent: list[str] = []
    sender = SimpleNamespace(send=lambda **values: sent.append(values.get("token") or values["recipient"]))

    night = datetime(2026, 1, 1, 23, tzinfo=UTC)
    morning = datetime(2026, 1, 2, 7, tzinfo=UTC)
    for now, expected in ((night, []), (morning, ["follower@example.com", "t"])):
        worker.deliver_tenant(db, tenant, sender, now=now)
        worker.deliver_push(db, tenant, sender, now=now)
        assert sent == expected
    assert row.sent_at is not None and row.error is None


# --- Stock archive -----------------------------------------------------------


def test_only_owners_can_archive_or_delete_everything(client, db, tenant, stock):
    clerk = _staff_auth(db, tenant)
    assert client.post("/v1/staff/stock/archive", headers=clerk).status_code == 403
    assert client.delete("/v1/staff/stock/archive", headers=clerk).status_code == 403
    assert client.delete(f"/v1/staff/stock/{stock.id}", headers=clerk).status_code == 403


def test_deleting_stock_keeps_todays_sales(client, auth, db, stock):
    sale = {"quantity": 2, "reason": "in store"}
    assert client.post(f"/v1/staff/stock/{stock.id}/sell", json=sale, headers=auth).status_code == 200
    # The figure is what the card was sold for, not what it costs now.
    db.query(models.Stock).update({"price_minor": 1})
    db.commit()
    before = client.get("/v1/staff/dashboard", headers=auth).json()

    assert client.post("/v1/staff/stock/archive", headers=auth).status_code == 200
    assert client.delete("/v1/staff/stock/archive", headers=auth).json()["deleted"] == 1

    after = client.get("/v1/staff/dashboard", headers=auth).json()
    assert "250000" in str(before) and "250000" in str(after)
    movement = db.query(models.StockMovement).filter_by(kind="SALE").one()
    assert movement.stock_id is None
    assert client.get("/v1/staff/stock", headers=auth).status_code == 200


# --- Expiry ------------------------------------------------------------------


def test_one_failing_cleanup_step_does_not_skip_the_rest(db, monkeypatch):
    ran: list[str] = []

    def fail(_db):
        raise RuntimeError("boom")

    def step(name: str):
        def run(_db) -> int:
            ran.append(name)
            return 0

        return run

    class FakeSession:
        def __enter__(self):
            return db

        def __exit__(self, *args):
            return None

    monkeypatch.setattr(expiry, "SessionLocal", FakeSession)
    monkeypatch.setattr(expiry, "expire_due_reservations", fail)
    monkeypatch.setattr(expiry, "remind_about_waiting_requests", step("reminders"))
    monkeypatch.setattr(expiry, "expire_due_quotes", step("quotes"))
    monkeypatch.setattr(expiry, "purge_expired_archived_stock", step("archive"))
    monkeypatch.setattr(expiry, "purge_expired_audit_events", step("log"))
    assert expiry.run_once() == 0
    assert ran == ["reminders", "quotes", "archive", "log"]


def test_a_hold_handled_meanwhile_is_skipped(db, tenant, stock, monkeypatch):
    from app.services import reservations

    row = models.Reservation(
        tenant_id=tenant.id,
        public_ref="R-1",
        customer_name="Ana",
        email="ana@example.com",
        status="CONFIRMED",
        total_minor=0,
        currency="RSD",
        expires_at=datetime.now(UTC) - timedelta(hours=1),
    )
    db.add(row)
    db.commit()
    original = db.scalar
    monkeypatch.setattr(db, "scalar", lambda *args, **kwargs: None)
    assert reservations.expire_due_reservations(db) == 0
    monkeypatch.setattr(db, "scalar", original)
    db.refresh(row)
    assert row.status == "CONFIRMED"


# --- Sign-in -----------------------------------------------------------------


@pytest.mark.parametrize("area", ["customer", "staff"])
def test_password_guessing_is_stopped_across_addresses(client, db, tenant, monkeypatch, area):
    monkeypatch.setattr(settings, "login_failure_limit", 3)
    password = hash_password("right-password")
    if area == "customer":
        url, body = "/v1/auth/login", {"email": "ana@example.com"}
        _customer(db, "ana@example.com", password_hash=password, email_verified_at=datetime.now(UTC))
    else:
        url, body = "/v1/staff/auth/login", {"email": "ana@example.com", "tenant_slug": tenant.slug}
        db.add(models.User(tenant_id=tenant.id, email="ana@example.com", role="owner", password_hash=password))
        db.commit()

    def attempt(address: str, guess: str) -> int:
        client._transport.client = (address, 1)
        return client.post(url, json={**body, "password": guess}).status_code

    # Correct sign-ins never use up the allowance.
    assert [attempt("10.0.0.1", "right-password") for _ in range(4)] == [200] * 4
    assert [attempt(f"10.0.1.{index}", "wrong-password") for index in range(4)] == [401, 401, 401, 429]
    assert attempt("10.0.2.1", "right-password") == 429

    monkeypatch.setattr(settings, "login_failure_limit", 0)
    assert attempt("10.0.3.1", "right-password") == 200


# --- Want list ---------------------------------------------------------------


def test_a_set_picks_the_right_printing_of_a_popular_card(db):
    cards = _catalog(db, 8, name="Sol Ring")
    rows = want_list.parse_want_list("name,set_code\n" + "".join(f"Sol Ring,{c.set_code}\n" for c in cards))
    results = want_list.match_rows(db, rows)
    assert [result.selected_card_id for result in results] == [str(card.id) for card in cards]

    unknown_set = want_list.parse_want_list("name,set_code\nSol Ring,ZZZ\n")
    assert want_list.match_rows(db, unknown_set)[0].status == "ambiguous"


@pytest.mark.parametrize("text", ["name,set_code\rOpt,DOM\rOpt,DOM\r", "name,set_code\nO\x00pt,DOM\r\nOpt,DOM"])
def test_unusual_characters_in_a_list_are_accepted(client, text):
    response = client.post("/v1/cards/want-list/match", json={"text": text, "format": "csv"})
    assert response.status_code == 200, response.text
    assert response.json()["summary"]["total"] == 2


def test_an_unreadable_csv_is_reported_on_the_row():
    (row,) = want_list.parse_want_list("name,set_code\n" + "x" * 200_000, "csv")
    assert row.error == "This CSV could not be read. Check the file and try again."


def test_trial_shops_appear_in_list_availability(client, db, tenant, card, stock):
    tenant.status = "trialing"
    db.commit()
    body = {"items": [{"card_id": str(card.id), "quantity": 1}]}
    result = client.post("/v1/want-list/availability", json=body).json()
    assert result["items"][0]["total_available"] == 3


def test_a_recount_does_not_undo_a_sale_made_meanwhile(client, auth, db, stock):
    url = f"/v1/staff/stock/{stock.id}"
    seen = stock.quantity
    assert client.post(f"{url}/sell", json={"quantity": 1}, headers=auth).status_code == 200
    refused = client.patch(url, json={"quantity": seen, "expected_quantity": seen}, headers=auth)
    assert refused.status_code == 409
    saved = client.patch(url, json={"quantity": seen, "expected_quantity": seen - 1}, headers=auth)
    assert saved.status_code == 200 and saved.json()["on_hand"] == seen


def test_long_lists_can_be_read_page_by_page(client, auth, db, tenant):
    _import(client, auth, _catalog(db, 5))
    pages = [
        client.get(f"/v1/staff/stock?limit=2&offset={offset}", headers=auth).json()["items"] for offset in (0, 2, 4)
    ]
    assert [len(page) for page in pages] == [2, 2, 1]
    assert [row["card"]["name"] for page in pages for row in page] == [f"Card {index:02}" for index in range(5)]
    for path in ("reservations", "card-requests", "audit"):
        assert client.get(f"/v1/staff/{path}?offset=50", headers=auth).json() == []


def test_card_search_puts_the_exact_name_first(client, auth, db):
    for name in ("Adoption 100%", "Optical Illusion", "Opt", "Concoption"):
        _catalog(db, 1, name=name)
    wanted = ["Opt", "Optical Illusion", "Adoption 100%", "Concoption"]
    for url, headers in (("/v1/staff/cards", auth), ("/v1/cards", {})):
        response = client.get(url, params={"query": " opt "}, headers=headers)
        assert [card["name"] for card in response.json()] == wanted, url
