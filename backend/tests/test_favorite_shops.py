from __future__ import annotations

from datetime import UTC, datetime

from app import models
from app.security import create_customer_access_token
from app.services import favorite_shops


def _customer(db, email: str = "reader@example.com") -> models.User:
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


def _favorite(client, customer: models.User, *slugs: str):
    return client.post(
        "/v1/me/favorite-shops",
        json={"slugs": [{"slug": slug} for slug in slugs]},
        headers=_headers(customer),
    )


def _notes(db) -> list[models.Notification]:
    return list(db.query(models.Notification).filter_by(kind="FAVORITE_SHOP_STOCK").all())


def _adjust(client, auth, stock, delta: int = 2):
    return client.post(
        f"/v1/staff/stock/{stock.id}/adjust",
        json={"delta": delta, "reason": "new arrival"},
        headers=auth,
    )


def test_subscriptions_are_idempotent_and_removable(client, db, tenant):
    customer = _customer(db)

    created = _favorite(client, customer, tenant.slug, tenant.slug)
    assert created.status_code == 201, created.text
    assert len(created.json()["items"]) == 1
    assert created.json()["items"][0]["slug"] == tenant.slug
    assert created.json()["items"][0]["name"] == tenant.name

    repeated = _favorite(client, customer, tenant.slug)
    assert repeated.status_code == 201
    assert [(item["slug"], item["name"]) for item in repeated.json()["items"]] == [
        (item["slug"], item["name"]) for item in created.json()["items"]
    ]

    listed = client.get("/v1/me/favorite-shops", headers=_headers(customer))
    assert listed.status_code == 200
    assert len(listed.json()["items"]) == 1

    unknown = _favorite(client, customer, "no-such-shop")
    assert unknown.status_code == 404

    missing = client.delete("/v1/me/favorite-shops/no-such-shop", headers=_headers(customer))
    assert missing.status_code == 204
    assert len(client.get("/v1/me/favorite-shops", headers=_headers(customer)).json()["items"]) == 1

    removed = client.delete(f"/v1/me/favorite-shops/{tenant.slug}", headers=_headers(customer))
    assert removed.status_code == 204
    assert client.get("/v1/me/favorite-shops", headers=_headers(customer)).json()["items"] == []


def test_new_stock_notifies_followers_once_with_in_app_and_push(client, auth, db, tenant, stock):
    customer = _customer(db)
    assert _favorite(client, customer, tenant.slug).status_code == 201

    response = _adjust(client, auth, stock)
    assert response.status_code == 200, response.text

    db.expire_all()
    notes = _notes(db)
    assert len(notes) == 2
    assert {note.channel for note in notes} == {"in_app", "push"}
    assert all(note.recipient is None for note in notes)
    assert all(note.user_id == customer.id for note in notes)
    in_app = next(note for note in notes if note.channel == "in_app")
    assert in_app.sent_at is not None
    assert in_app.payload["name"] == "Lightning Bolt"
    assert in_app.payload["stock_id"] == str(stock.id)

    feed = client.get("/v1/me/notifications", headers=_headers(customer))
    assert feed.status_code == 200
    assert any(
        item["title"] == "New stock at Bolt Shop: Lightning Bolt"
        for item in feed.json()["items"]
        if item["kind"] == "FAVORITE_SHOP_STOCK"
    )

    assert _adjust(client, auth, stock, delta=1).status_code == 200
    db.expire_all()
    assert len(_notes(db)) == 2
    assert db.query(models.FavoriteShop).one().last_notified_stock_id == stock.id


def test_invalid_stock_produces_no_favorite_notifications(db, tenant, stock):
    customer = _customer(db)
    db.add(models.FavoriteShop(tenant_id=tenant.id, user_id=customer.id))
    db.commit()

    stock.archived_at = datetime.now(UTC)
    db.commit()
    assert favorite_shops.notify_new_stock(db, tenant, stock) == 0

    stock.archived_at = None
    stock.is_online = False
    db.commit()
    assert favorite_shops.notify_new_stock(db, tenant, stock) == 0

    stock.is_online = True
    stock.quantity = 0
    stock.reserved = 0
    db.commit()
    assert favorite_shops.notify_new_stock(db, tenant, stock) == 0
    assert _notes(db) == []


def test_only_followers_of_the_arriving_shop_are_notified(client, auth, db, tenant, other_tenant, stock):
    follower = _customer(db, "follower@example.com")
    other = _customer(db, "other@example.com")
    assert _favorite(client, follower, tenant.slug, other_tenant.slug).status_code == 201
    assert _favorite(client, other, other_tenant.slug).status_code == 201

    assert _adjust(client, auth, stock).status_code == 200

    db.expire_all()
    notes = _notes(db)
    assert len(notes) == 2
    assert all(note.user_id == follower.id for note in notes)

    rows = {(row.tenant_id, row.user_id): row for row in db.query(models.FavoriteShop).all()}
    assert rows[(tenant.id, follower.id)].last_notified_stock_id == stock.id
    assert rows[(other_tenant.id, follower.id)].last_notified_stock_id is None
    assert rows[(other_tenant.id, other.id)].last_notified_stock_id is None
