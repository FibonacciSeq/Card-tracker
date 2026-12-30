"""Staff dashboard route."""

from __future__ import annotations

from datetime import timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func, literal_column, select
from sqlalchemy.orm import Session

from app import models, schemas
from app.api.staff.common import (
    _day_start,
    _staff_tenant,
    _tenant,
)
from app.config import settings
from app.constants import (
    CARD_REQUEST_ACTIVE_STATUSES,
    DEFAULT_CURRENCY,
    RESERVATION_ACTIVE_STATUSES,
    SALE_MOVEMENT_KINDS,
)
from app.db import get_db
from app.deps import get_current_staff
from app.services import exchange_rates, shop_currency

router = APIRouter()


def _in_currency(amount_minor: int, source: str, target: str) -> int:
    """Holds made before the shop changed its currency are still paid in the old one."""
    if source == target:
        return amount_minor
    try:
        return shop_currency.convert(amount_minor, exchange_rates.get_latest_rate(source, target).rate, target)
    except (exchange_rates.ExchangeRateError, ValueError):
        # The rest of the page matters more than this part of one total.
        return 0


@router.get("/dashboard", response_model=schemas.DashboardOut)
def dashboard(
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    tenant = _tenant(db, user)
    now = models.utcnow()
    today_start = _day_start(tenant.timezone)

    pending = db.scalar(
        select(func.count())
        .select_from(models.Reservation)
        .where(
            models.Reservation.tenant_id == _staff_tenant(user),
            models.Reservation.status == "REQUESTED",
        )
    )
    active = db.scalar(
        select(func.count())
        .select_from(models.Reservation)
        .where(
            models.Reservation.tenant_id == _staff_tenant(user),
            models.Reservation.status.in_(RESERVATION_ACTIVE_STATUSES),
        )
    )
    today_sales = db.scalar(
        select(func.coalesce(func.sum(-models.StockMovement.on_hand_delta), 0)).where(
            models.StockMovement.tenant_id == _staff_tenant(user),
            models.StockMovement.kind.in_(SALE_MOVEMENT_KINDS),
            models.StockMovement.created_at >= today_start,
        )
    )
    # App sales keep the price on the reservation line and in-store sales on the
    # movement; in-store sales from before that column use the stock price.
    sale_price = func.coalesce(
        models.ReservationLine.unit_price_minor,
        models.StockMovement.unit_price_minor,
        models.Stock.price_minor,
        0,
    )
    sale_currency = func.coalesce(models.ReservationLine.currency, models.StockMovement.currency, tenant.currency)
    today_sales_totals = db.execute(
        select(sale_currency, func.sum(sale_price * -models.StockMovement.on_hand_delta))
        .select_from(models.StockMovement)
        .outerjoin(models.Stock, models.Stock.id == models.StockMovement.stock_id)
        .outerjoin(models.ReservationLine, models.ReservationLine.id == models.StockMovement.line_id)
        .where(
            models.StockMovement.tenant_id == _staff_tenant(user),
            models.StockMovement.kind.in_(SALE_MOVEMENT_KINDS),
            models.StockMovement.created_at >= today_start,
        )
        # By position: PostgreSQL does not see two uses of the parameter as the same expression.
        .group_by(literal_column("1"))
    ).all()
    low_stock = db.scalar(
        select(func.count())
        .select_from(models.Stock)
        .where(
            models.Stock.tenant_id == _staff_tenant(user),
            models.Stock.archived_at.is_(None),
            models.Stock.is_online.is_(True),
            (models.Stock.quantity - models.Stock.reserved) <= settings.dashboard_low_stock_threshold,
        )
    )
    open_requests = db.scalar(
        select(func.count())
        .select_from(models.CardRequest)
        .where(
            models.CardRequest.tenant_id == _staff_tenant(user),
            models.CardRequest.status.in_(CARD_REQUEST_ACTIVE_STATUSES),
        )
    )
    stale = db.scalar(
        select(func.count())
        .select_from(models.Stock)
        .where(
            models.Stock.tenant_id == _staff_tenant(user),
            models.Stock.archived_at.is_(None),
            models.Stock.is_online.is_(True),
            models.Stock.quantity > 0,
            models.Stock.updated_at < now - timedelta(days=settings.dashboard_stale_stock_days),
        )
    )

    return schemas.DashboardOut(
        pending_reservations=int(pending or 0),
        active_reservations=int(active or 0),
        open_requests=int(open_requests or 0),
        today_sales_minor=int(today_sales or 0),
        today_sales_total_minor=sum(
            _in_currency(int(total), sold_in, tenant.currency) for sold_in, total in today_sales_totals
        ),
        currency=tenant.currency if tenant else DEFAULT_CURRENCY,
        low_stock=int(low_stock or 0),
        stale_stock=int(stale or 0),
    )
