"""Move a shop to another currency without changing what its cards are worth."""

from __future__ import annotations

from collections.abc import Callable
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app import models
from app.constants import (
    MAX_PRICE_MINOR,
    MAX_ROUNDING_INCREMENT_MINOR,
    MINOR_UNITS_PER_MAJOR,
    WHOLE_PRICE_CURRENCIES,
)
from app.services import exchange_rates


def convert(amount_minor: int, rate: Decimal, currency: str) -> int:
    """The same value in ``currency``; a price above zero never becomes free."""
    if amount_minor == 0:
        return 0
    step = MINOR_UNITS_PER_MAJOR if currency in WHOLE_PRICE_CURRENCIES else 1
    steps = (Decimal(amount_minor) * rate / step).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    converted = max(1, int(steps)) * step
    if converted > MAX_PRICE_MINOR:
        raise ValueError(f"A price is too large to convert to {currency}.")
    return converted


def convert_rounding(increment_minor: int, rate: Decimal) -> int:
    """The nearest of 1, 2, 5, 10, 20, 50… so that prices keep ending in round numbers."""
    wanted = Decimal(increment_minor) * rate / MINOR_UNITS_PER_MAJOR
    largest = MAX_ROUNDING_INCREMENT_MINOR // MINOR_UNITS_PER_MAJOR
    choices = [digit * 10**power for power in range(len(str(largest))) for digit in (1, 2, 5)]
    nearest = min((choice for choice in choices if choice <= largest), key=lambda choice: abs(choice - wanted))
    return nearest * MINOR_UNITS_PER_MAJOR


def _convert_fields(rules: dict | None, fields: tuple[str, ...], change: Callable[[int], int]) -> dict | None:
    if not isinstance(rules, dict):
        return rules
    return {key: change(value) if key in fields and type(value) is int else value for key, value in rules.items()}


def change_currency(db: Session, tenant: models.Tenant, settings_row: models.TenantSettings, currency: str) -> bool:
    """Convert stock prices and price rules at the daily rate. Does not commit.

    Holds, special orders and past sales keep the currency they were agreed in.
    Returns False when the shop already uses ``currency``.
    """
    # Two changes at once must not convert the same prices twice.
    db.flush()
    db.refresh(tenant, with_for_update=True)
    previous = tenant.currency.upper()
    if previous == currency:
        return False
    db.refresh(settings_row)
    rate = exchange_rates.get_latest_rate(previous, currency).rate

    # In the same order as holds lock them. Archived cards can come back, so they count too.
    rows = db.scalars(
        select(models.Stock)
        .where(models.Stock.tenant_id == tenant.id)
        .order_by(models.Stock.id)
        .with_for_update(of=models.Stock)
        .execution_options(populate_existing=True)
    ).all()
    for stock in rows:
        stock.price_minor = convert(stock.price_minor, rate, currency)
        stock.currency = currency

    def price(amount_minor: int) -> int:
        return convert(amount_minor, rate, currency)

    settings_row.stock_import_pricing = _convert_fields(
        settings_row.stock_import_pricing, ("threshold_minor", "fixed_price_minor"), price
    )
    settings_row.scryfall_pricing = _convert_fields(
        _convert_fields(settings_row.scryfall_pricing, ("minimum_price_minor",), price),
        ("rounding_increment_minor",),
        lambda increment: convert_rounding(increment, rate),
    )

    # Counter sales name no currency until the shop changes it.
    db.execute(
        update(models.StockMovement)
        .where(
            models.StockMovement.tenant_id == tenant.id,
            models.StockMovement.unit_price_minor.is_not(None),
            models.StockMovement.currency.is_(None),
        )
        .values(currency=previous)
    )
    tenant.currency = currency
    return True
