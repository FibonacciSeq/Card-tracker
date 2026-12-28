"""Shared helpers for staff routes."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from fastapi import HTTPException, status
from sqlalchemy import ColumnElement, func, select
from sqlalchemy.orm import InstrumentedAttribute, Session, joinedload

from app import models, schemas
from app.config import settings
from app.constants import (
    MAX_STOCK_IMPORT_BYTES,
    SALE_MOVEMENT_KINDS,
    STAFF_ROLES,
    STATUS_GROUP_FINISHED,
    STATUS_GROUP_OPEN,
)
from app.services import (
    notifications,
)
from app.timeutils import shop_zone

MAX_IMPORT_BYTES = MAX_STOCK_IMPORT_BYTES


def _day_start(timezone_name: str) -> datetime:
    local_now = datetime.now(shop_zone(timezone_name))
    return local_now.replace(hour=0, minute=0, second=0, microsecond=0).astimezone(UTC)


def _staff_tenant(account: models.User) -> uuid.UUID:
    if account.tenant_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Staff account has no shop")
    return account.tenant_id


def _tenant(db: Session, account: models.User) -> models.Tenant:
    tenant = db.get(models.Tenant, _staff_tenant(account))
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shop not found")
    return tenant


def _status_filter(
    column: InstrumentedAttribute[str],
    requested: str,
    open_statuses: tuple[str, ...],
) -> ColumnElement[bool]:
    """Match one status, or every open or finished one."""
    wanted = requested.upper()
    if wanted == STATUS_GROUP_OPEN:
        return column.in_(open_statuses)
    if wanted == STATUS_GROUP_FINISHED:
        return column.not_in(open_statuses)
    return column == wanted


def _staff_notification_out(
    row: models.Notification,
    tenant: models.Tenant,
) -> schemas.StaffNotificationOut:
    title, body = notifications.render_staff(row, tenant)
    return schemas.StaffNotificationOut(
        id=row.id,
        kind=row.kind,
        title=title,
        body=body,
        link=notifications.staff_link(row.kind, (row.payload or {}).get("public_ref", "")),
        read_at=row.read_at,
        created_at=row.created_at,
    )


def _user_out(row: models.User) -> schemas.StaffUserOut:
    return schemas.StaffUserOut(
        id=row.id,
        email=row.email,
        display_name=row.display_name,
        role=row.role,
        is_active=row.is_active,
        created_at=row.created_at,
    )


def _get_shop_user(db: Session, tenant_id: uuid.UUID, user_id: uuid.UUID) -> models.User:
    row = db.scalar(
        select(models.User).where(
            models.User.id == user_id,
            models.User.tenant_id == tenant_id,
            models.User.role.in_(STAFF_ROLES),
        )
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Team member not found")
    return row


def _active_owner_count(db: Session, tenant_id: uuid.UUID, *, excluding: uuid.UUID | None = None) -> int:
    stmt = (
        select(func.count())
        .select_from(models.User)
        .where(
            models.User.tenant_id == tenant_id,
            models.User.role == "owner",
            models.User.is_active.is_(True),
        )
    )
    if excluding is not None:
        stmt = stmt.where(models.User.id != excluding)
    return int(db.scalar(stmt) or 0)


def _sold_in_window(db: Session, tenant_id: uuid.UUID) -> dict[uuid.UUID, int]:
    since = models.utcnow() - timedelta(days=settings.dashboard_sold_window_days)
    rows = db.execute(
        select(
            models.StockMovement.stock_id,
            func.coalesce(func.sum(-models.StockMovement.on_hand_delta), 0),
        )
        .where(
            models.StockMovement.tenant_id == tenant_id,
            models.StockMovement.kind.in_(SALE_MOVEMENT_KINDS),
            models.StockMovement.created_at >= since,
        )
        .group_by(models.StockMovement.stock_id)
    ).all()
    # Sales of permanently deleted stock have no row left to show them on.
    return {stock_id: int(total) for stock_id, total in rows if stock_id is not None}


def _stock_import_pricing(tenant: models.Tenant) -> dict[str, int] | None:
    rules = tenant.settings.stock_import_pricing if tenant.settings else None
    fields = ("threshold_minor", "fixed_price_minor", "markup_percent")
    if not isinstance(rules, dict) or not all(type(rules.get(field)) is int for field in fields):
        return None
    return {field: rules[field] for field in fields}


def _stock_import_pricing_out(tenant: models.Tenant) -> schemas.StockImportPricingOut:
    rules = _stock_import_pricing(tenant)
    return schemas.StockImportPricingOut(
        currency=tenant.currency,
        configured=rules is not None,
        threshold_minor=rules.get("threshold_minor") if rules else None,
        fixed_price_minor=rules.get("fixed_price_minor") if rules else None,
        markup_percent=rules.get("markup_percent") if rules else None,
    )


def _get_stock(
    db: Session,
    tenant_id: uuid.UUID,
    stock_id: uuid.UUID,
    *,
    allow_archived: bool = False,
) -> models.Stock:
    stock = db.scalar(
        select(models.Stock)
        .where(
            models.Stock.id == stock_id,
            models.Stock.tenant_id == tenant_id,
        )
        .with_for_update(of=models.Stock)
    )
    if stock is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stock item not found")
    if stock.archived_at is not None and not allow_archived:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Archived stock must be restored before it can be changed",
        )
    return stock


def _normalize_stock_language(value: str) -> str:
    language = value.strip().lower()
    if not (2 <= len(language) <= 5 and language.isascii() and language.isalpha()):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="language must be a 2–5 letter code such as 'en' or 'ja'",
        )
    return language


def _stock_currency(value: str | None, tenant: models.Tenant) -> str:
    currency = (value or tenant.currency).strip().upper()
    if currency != tenant.currency.upper():
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Stock currency must match the shop currency ({tenant.currency})",
        )
    return currency


def _get_card_request(db: Session, tenant_id: uuid.UUID, request_id: uuid.UUID) -> models.CardRequest:
    row = db.scalar(
        select(models.CardRequest)
        .options(joinedload(models.CardRequest.reservation), joinedload(models.CardRequest.card))
        .where(
            models.CardRequest.id == request_id,
            models.CardRequest.tenant_id == tenant_id,
        )
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found")
    return row
