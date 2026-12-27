"""Account-backed favorite shop subscriptions and stock-arrival notifications."""

from __future__ import annotations

import uuid

from sqlalchemy import select

from app import models
from app.constants import FAVORITE_SHOP_STOCK
from app.services import notifications

_NAMES_IN_SUMMARY = 3
_IDS_IN_SUMMARY = 200


def add(db, customer: models.User, tenants: list[models.Tenant]) -> list[models.FavoriteShop]:
    """Subscribe the customer to each shop once, without duplicating rows."""
    seen: set[uuid.UUID] = set()
    rows: list[models.FavoriteShop] = []
    for tenant in tenants:
        if tenant.id in seen:
            continue
        seen.add(tenant.id)
        row = db.scalar(
            select(models.FavoriteShop).where(
                models.FavoriteShop.user_id == customer.id,
                models.FavoriteShop.tenant_id == tenant.id,
            )
        )
        if row is None:
            row = models.FavoriteShop(
                id=uuid.uuid4(),
                tenant_id=tenant.id,
                user_id=customer.id,
            )
            db.add(row)
        rows.append(row)
    db.commit()
    return rows


def remove(db, customer: models.User, slug: str) -> None:
    """Remove a subscription. Removing an unknown shop is a safe no-op."""
    row = db.scalar(
        select(models.FavoriteShop)
        .join(models.Tenant, models.Tenant.id == models.FavoriteShop.tenant_id)
        .where(
            models.FavoriteShop.user_id == customer.id,
            models.Tenant.slug == slug,
        )
    )
    if row is not None:
        db.delete(row)
        db.commit()


def notify_new_stock(db, tenant: models.Tenant, stock: models.Stock) -> int:
    """Queue in-app + push notices for followers of a shop with new stock.

    Called inside the same stock-increasing transaction as restock alerts. A
    follower who was recently told about this stock row is not told again.
    """
    return notify_arrivals(db, tenant, [stock])


def notify_arrivals(db, tenant: models.Tenant, stocks: list[models.Stock]) -> int:
    """Tell followers about stock that arrived together, in one notice each."""
    arrived = [stock for stock in stocks if stock.archived_at is None and stock.is_online and stock.available > 0]
    if not arrived:
        return 0

    followers = list(
        db.scalars(
            select(models.FavoriteShop).where(models.FavoriteShop.tenant_id == tenant.id).with_for_update()
        ).all()
    )
    if not followers:
        return 0

    first = arrived[0]
    if len(arrived) == 1:
        told = notifications.recently_told_about(db, tenant.id, FAVORITE_SHOP_STOCK, first.id)
        followers = [
            follower
            for follower in followers
            if follower.last_notified_stock_id != first.id and follower.user_id not in told
        ]
        payload = {
            "name": first.card.name,
            "set_code": first.card.set_code,
            "collector_number": first.card.collector_number,
            "finish": first.finish,
            "condition": first.condition,
            "language": first.language,
            "price_minor": first.price_minor,
            "currency": first.currency,
            "stock_id": str(first.id),
            "shop_slug": tenant.slug,
        }
    else:
        payload = {
            "count": len(arrived),
            "names": list(dict.fromkeys(stock.card.name for stock in arrived[:_NAMES_IN_SUMMARY])),
            # Lets later single-card changes see that these were announced.
            "stock_ids": [str(stock.id) for stock in arrived[:_IDS_IN_SUMMARY]],
            "shop_slug": tenant.slug,
        }

    for follower in followers:
        notifications.enqueue(
            db,
            tenant.id,
            FAVORITE_SHOP_STOCK,
            payload,
            user_id=follower.user_id,
            push=True,
        )
        follower.last_notified_stock_id = first.id
    return len(followers)
