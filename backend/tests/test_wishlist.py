from __future__ import annotations

import uuid
from datetime import UTC, datetime

from app import models
from app.security import create_customer_access_token
from app.services import wishlist


def _customer(db, email: str = "wishlist@example.com") -> models.User:
    user = models.User(
        tenant_id=None,
        email=email,
        role="customer",
        is_active=True,
        email_verified_at=datetime.now(UTC),
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _headers(user: models.User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_customer_access_token(user.id)}"}


def _add(client, customer: models.User, *cards: models.Card):
    return client.post(
        "/v1/me/wishlist",
        json={"card_ids": [str(card.id) for card in cards]},
        headers=_headers(customer),
    )


def _notes(db) -> list[models.Notification]:
    return list(db.query(models.Notification).filter_by(kind="WISHLIST_STOCK").all())


def _adjust(client, auth, stock, delta: int = 1):
    return client.post(
        f"/v1/staff/stock/{stock.id}/adjust",
        json={"delta": delta, "reason": "new arrival"},
        headers=auth,
    )


def test_wishlist_is_idempotent_listed_and_removable(client, db, tenant, card):
    customer = _customer(db)
    second = models.Card(
        id=uuid.uuid4(),
        provider_card_id=f"second-{uuid.uuid4().hex}",
        name="Counterspell",
        set_code="LEB",
        set_name="Limited Edition Beta",
        collector_number="60",
        rarity="uncommon",
        image_small="https://example.test/counterspell.jpg",
    )
    db.add(second)
    db.commit()

    created = _add(client, customer, card, card, second)
    assert created.status_code == 201, created.text
    assert [item["name"] for item in created.json()["items"]] == ["Lightning Bolt", "Counterspell"]
    assert created.json()["items"][0]["card_id"] == str(card.id)
    assert created.json()["items"][0]["set_name"] == "Limited Edition Beta"
    assert created.json()["items"][0]["image_small"] == card.image_small

    repeated = _add(client, customer, card)
    assert repeated.status_code == 201
    assert len(repeated.json()["items"]) == 1
    assert db.query(models.WishlistItem).count() == 2
    assert len(wishlist.add(db, customer, [card, card])) == 1

    listed = client.get("/v1/me/wishlist", headers=_headers(customer))
    assert listed.status_code == 200
    assert {item["card_id"] for item in listed.json()["items"]} == {str(card.id), str(second.id)}

    unknown = uuid.uuid4()
    missing_card = client.post(
        "/v1/me/wishlist",
        json={"card_ids": [str(card.id), str(unknown)]},
        headers=_headers(customer),
    )
    assert missing_card.status_code == 404
    assert db.query(models.WishlistItem).count() == 2

    empty = client.post("/v1/me/wishlist", json={"card_ids": []}, headers=_headers(customer))
    assert empty.status_code == 201
    assert empty.json()["items"] == []

    removed = client.delete(f"/v1/me/wishlist/{card.id}", headers=_headers(customer))
    assert removed.status_code == 204
    assert db.query(models.WishlistItem).count() == 1

    noop = client.delete(f"/v1/me/wishlist/{card.id}", headers=_headers(customer))
    assert noop.status_code == 204
    assert db.query(models.WishlistItem).count() == 1


def test_stock_arrival_notifies_wishlist_once_per_stock_row(client, auth, db, tenant, card, stock):
    customer = _customer(db)
    assert _add(client, customer, card).status_code == 201

    assert _adjust(client, auth, stock).status_code == 200

    db.expire_all()
    notes = _notes(db)
    assert len(notes) == 2
    assert {note.channel for note in notes} == {"in_app", "push"}
    assert all(note.user_id == customer.id for note in notes)
    in_app = next(note for note in notes if note.channel == "in_app")
    assert in_app.sent_at is not None
    assert in_app.payload["name"] == "Lightning Bolt"
    assert in_app.payload["card_id"] == str(card.id)
    assert in_app.payload["stock_id"] == str(stock.id)
    assert db.query(models.WishlistItem).one().last_notified_stock_id == stock.id

    feed = client.get("/v1/me/notifications", headers=_headers(customer))
    assert feed.status_code == 200
    assert any(
        item["title"] == "Wishlist card in stock at Bolt Shop: Lightning Bolt"
        for item in feed.json()["items"]
        if item["kind"] == "WISHLIST_STOCK"
    )

    assert _adjust(client, auth, stock, delta=2).status_code == 200
    db.expire_all()
    assert len(_notes(db)) == 2

    second_stock = models.Stock(
        id=uuid.uuid4(),
        tenant_id=tenant.id,
        card_id=card.id,
        finish="foil",
        condition="NM",
        language="en",
        quantity=1,
        price_minor=450000,
        currency="RSD",
        is_online=True,
    )
    db.add(second_stock)
    db.commit()
    assert _adjust(client, auth, second_stock).status_code == 200
    db.expire_all()
    assert len(_notes(db)) == 4
    assert db.query(models.WishlistItem).one().last_notified_stock_id == second_stock.id


def test_wishlist_ignores_other_cards_and_unavailable_stock(db, tenant, card, stock):
    customer = _customer(db)
    other = models.Card(
        id=uuid.uuid4(),
        provider_card_id=f"other-{uuid.uuid4().hex}",
        name="Dark Ritual",
        set_code="LEB",
        collector_number="107",
    )
    db.add(other)
    db.add(models.WishlistItem(user_id=customer.id, card_id=other.id))
    db.commit()

    assert wishlist.notify_new_stock(db, tenant, stock) == 0

    stock.archived_at = datetime.now(UTC)
    db.commit()
    assert wishlist.notify_new_stock(db, tenant, stock) == 0

    stock.archived_at = None
    stock.is_online = False
    db.commit()
    assert wishlist.notify_new_stock(db, tenant, stock) == 0

    stock.is_online = True
    stock.quantity = 0
    stock.reserved = 0
    db.commit()
    assert wishlist.notify_new_stock(db, tenant, stock) == 0
    assert _notes(db) == []

    # No rows for this card exercises the empty-waiter path.
    db.query(models.WishlistItem).delete()
    db.commit()
    stock.quantity = 1
    db.commit()
    assert wishlist.notify_new_stock(db, tenant, stock) == 0
