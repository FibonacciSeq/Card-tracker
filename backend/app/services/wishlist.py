"""Account-backed card wishlists and stock-arrival notifications."""

from __future__ import annotations

import uuid

from sqlalchemy import or_, select

from app import models
from app.constants import WISHLIST_STOCK
from app.db import set_wishlist_worker_context
from app.services import notifications


def add(db, customer: models.User, cards: list[models.Card]) -> list[models.WishlistItem]:
    """Save each card once for the customer, without duplicating rows."""
    seen: set[uuid.UUID] = set()
    rows: list[models.WishlistItem] = []
    for card in cards:
        if card.id in seen:
            continue
        seen.add(card.id)
        row = db.scalar(
            select(models.WishlistItem).where(
                models.WishlistItem.user_id == customer.id,
                models.WishlistItem.card_id == card.id,
            )
        )
        if row is None:
            row = models.WishlistItem(
                id=uuid.uuid4(),
                user_id=customer.id,
                card_id=card.id,
            )
            db.add(row)
        rows.append(row)
    db.commit()
    return rows


def remove(db, customer: models.User, card_id: uuid.UUID) -> None:
    """Remove a card from the wishlist. Removing an unknown card is a no-op."""
    row = db.scalar(
        select(models.WishlistItem).where(
            models.WishlistItem.user_id == customer.id,
            models.WishlistItem.card_id == card_id,
        )
    )
    if row is not None:
        db.delete(row)
        db.commit()


def notify_new_stock(db, tenant: models.Tenant, stock: models.Stock) -> int:
    """Queue in-app + push notices for customers wishing for an arriving card.

    Wishlists follow a card across shops, so every online stock row for the
    card can trigger a notice. Each customer receives at most one notice per
    stock row; a restock under a new stock id can notify again later.
    """
    if stock.archived_at is not None or not stock.is_online or stock.available <= 0:
        return 0

    set_wishlist_worker_context(db)
    waiters = list(
        db.scalars(
            select(models.WishlistItem)
            .where(
                models.WishlistItem.card_id == stock.card_id,
                or_(
                    models.WishlistItem.last_notified_stock_id.is_(None),
                    models.WishlistItem.last_notified_stock_id != stock.id,
                ),
            )
            .with_for_update(skip_locked=True)
        ).all()
    )
    told = notifications.recently_told_about(db, tenant.id, WISHLIST_STOCK, stock.id) if waiters else set()
    waiters = [waiter for waiter in waiters if waiter.user_id not in told]
    if not waiters:
        return 0

    card = stock.card
    payload = {
        "card_id": str(card.id),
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
    for waiter in waiters:
        notifications.enqueue(
            db,
            tenant.id,
            WISHLIST_STOCK,
            payload,
            user_id=waiter.user_id,
            push=True,
        )
        waiter.last_notified_stock_id = stock.id
    return len(waiters)
