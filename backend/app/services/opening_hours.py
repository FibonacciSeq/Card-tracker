"""A shop's usual week, and when a hold ends because of it."""

from __future__ import annotations

from datetime import UTC, datetime, time, timedelta

from pydantic import ValidationError

from app import models, schemas
from app.config import settings
from app.timeutils import shop_zone

WEEK = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")


def opening_hours(shop: models.TenantSettings | None) -> schemas.OpeningHours | None:
    """The saved week, or None when unset or saved before the format was fixed."""
    if shop is None or not shop.hours:
        return None
    try:
        return schemas.OpeningHours.model_validate(shop.hours)
    except ValidationError:
        return None


def hold_end(tenant: models.Tenant, start: datetime) -> datetime:
    """When a hold ends, counted from the shop's confirmation.

    A hold never ends while the shop is closed: it then lasts until closing time
    on the next day the shop opens. Shops open 24/7, or without hours, keep the
    plain duration.
    """
    hold_hours = tenant.settings.hold_hours if tenant.settings else settings.default_hold_hours
    end = start + timedelta(hours=hold_hours)
    week = opening_hours(tenant.settings)
    if week is None or week.always_open:
        return end

    zone = shop_zone(tenant.timezone)
    end_day = end.astimezone(zone).date()
    # From the day before, which may close after midnight, to the same day next week.
    for offset in range(-1, 8):
        day = end_day + timedelta(days=offset)
        hours: schemas.DayHours | None = getattr(week, WEEK[day.weekday()])
        if hours is None:
            continue
        close_day = day + timedelta(days=1) if hours.close < hours.open else day
        opens = datetime.combine(day, time.fromisoformat(hours.open), zone).astimezone(UTC)
        closes = datetime.combine(close_day, time.fromisoformat(hours.close), zone).astimezone(UTC)
        if end <= closes:
            return end if end > opens else closes
    return end
