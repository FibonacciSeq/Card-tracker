"""Account-backed favorite shop subscriptions and stock-arrival notifications."""

from __future__ import annotations

import uuid

from sqlalchemy import or_, select

from app import models
from app.constants import FAVORITE_SHOP_STOCK
from app.services import notifications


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

    Called inside the same stock-increasing transaction as restock alerts. One
    follower receives one notice per stock row unless that row is restocked
    under a different stock id.
    """
    if stock.archived_at is not None or not stock.is_online or stock.available <= 0:
        return 0

    followers = list(
        db.scalars(
            select(models.FavoriteShop)
            .where(
                models.FavoriteShop.tenant_id == tenant.id,
                or_(
                    models.FavoriteShop.last_notified_stock_id.is_(None),
                    models.FavoriteShop.last_notified_stock_id != stock.id,
                ),
            )
            .with_for_update(skip_locked=True)
        ).all()
    )
    if not followers:
        return 0

    card = stock.card
    payload = {
        "name": card.name,
        "set_code": card.set_code,
        "collector_number": card.collector_number,
        "finish": stock.finish,
        "condition": stock.condition,
        "language": stock.language,
        "price_minor": stock.price_minor,
        "currency": stock.currency,
        "stock_id": str(stock.id),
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
        follower.last_notified_stock_id = stock.id
    return len(followers)
