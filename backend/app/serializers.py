"""Convert ORM objects into API response schemas."""

from __future__ import annotations

from datetime import datetime
from typing import cast

from app import models, schemas
from app.constants import (
    DEFAULT_AUDIT_LOG_RETENTION_DAYS,
    DEFAULT_HOLD_HOURS,
    DEFAULT_ROUNDING_INCREMENT_MINOR,
    MAX_ROUNDING_INCREMENT_MINOR,
    MIN_ROUNDING_INCREMENT_MINOR,
    MINOR_UNITS_PER_MAJOR,
    RESERVATION_ACTIVE_STATUSES,
)
from app.services.opening_hours import opening_hours
from app.services.reservations import confirm_by


def _public_contact(settings: models.TenantSettings | None) -> dict:
    contact = settings.contact if settings else {}
    if settings is None or not settings.show_address:
        return {key: value for key, value in contact.items() if key != "address"}
    return contact


def _hold_end(reservation: models.Reservation) -> datetime | None:
    """None while the request waits: older ones still carry an end time."""
    return None if reservation.status == "REQUESTED" else reservation.expires_at


def shop_out(tenant: models.Tenant) -> schemas.ShopOut:
    settings = tenant.settings
    return schemas.ShopOut(
        slug=tenant.slug,
        name=tenant.name,
        locale=tenant.locale,
        currency=tenant.currency,
        timezone=tenant.timezone,
        brand_name=settings.brand_name if settings else None,
        logo_url=settings.logo_url if settings else None,
        colors=settings.colors if settings else {},
        hero=settings.hero if settings else {},
        contact=_public_contact(settings),
        hours=opening_hours(settings),
        payment_instructions=settings.payment_instructions if settings else "",
        hold_hours=settings.hold_hours if settings else DEFAULT_HOLD_HOURS,
        allow_backorders=settings.allow_backorders if settings else False,
        directory_opt_in=settings.directory_opt_in if settings else False,
    )


def shop_search_out(
    tenant: models.Tenant,
    *,
    product_variant_count: int = 0,
    product_available: int = 0,
    product_from_price_minor: int | None = None,
) -> schemas.ShopSearchOut:
    base = shop_out(tenant)
    return schemas.ShopSearchOut(
        **base.model_dump(),
        product_variant_count=product_variant_count,
        product_available=product_available,
        product_from_price=(
            schemas.Money(amount_minor=product_from_price_minor, currency=tenant.currency)
            if product_from_price_minor is not None
            else None
        ),
    )


def staff_shop_out(
    tenant: models.Tenant,
    repriced_stock: int | None = None,
    stock_without_scryfall_prices: int | None = None,
) -> schemas.StaffShopOut:
    """Public shop profile plus settings only staff may see."""
    base = shop_out(tenant).model_dump(exclude={"contact"})
    pricing = tenant.settings.scryfall_pricing if tenant.settings else {}
    if not isinstance(pricing, dict):
        pricing = {}
    minimum_price = pricing.get("minimum_price_minor", 0)
    markup_percent = pricing.get("markup_percent", 0)
    rounding_increment_minor = pricing.get("rounding_increment_minor", DEFAULT_ROUNDING_INCREMENT_MINOR)
    return schemas.StaffShopOut(
        **base,
        contact=tenant.settings.contact if tenant.settings else {},
        show_address=tenant.settings.show_address if tenant.settings else False,
        scryfall_pricing_enabled=pricing.get("enabled") is True,
        scryfall_min_price_minor=minimum_price if type(minimum_price) is int else 0,
        scryfall_markup_percent=markup_percent if type(markup_percent) is int else 0,
        scryfall_rounding_increment=(
            rounding_increment_minor // MINOR_UNITS_PER_MAJOR
            if type(rounding_increment_minor) is int
            and MIN_ROUNDING_INCREMENT_MINOR <= rounding_increment_minor <= MAX_ROUNDING_INCREMENT_MINOR
            and rounding_increment_minor % MINOR_UNITS_PER_MAJOR == 0
            else DEFAULT_ROUNDING_INCREMENT_MINOR // MINOR_UNITS_PER_MAJOR
        ),
        repriced_stock=repriced_stock,
        stock_without_scryfall_prices=stock_without_scryfall_prices,
        archive_retention_days=(tenant.settings.archive_retention_days if tenant.settings is not None else 0),
        audit_log_retention_days=(
            tenant.settings.audit_log_retention_days
            if tenant.settings is not None
            else DEFAULT_AUDIT_LOG_RETENTION_DAYS
        ),
        allow_customer_cancel_after_confirm=(
            tenant.settings.allow_customer_cancel_after_confirm if tenant.settings is not None else False
        ),
    )


def card_out(card: models.Card) -> schemas.CardOut:
    raw = card.raw if isinstance(card.raw, dict) else {}
    raw_finishes = raw.get("finishes")
    finishes = [f for f in (raw_finishes or []) if f in {"nonfoil", "foil", "etched"}]
    if not finishes:
        # Unknown finish data: keep a conservative default rather than offering
        # finishes that may not exist. Imported Scryfall cards have real data.
        finishes = ["nonfoil"]
    return schemas.CardOut(
        id=card.id,
        name=card.name,
        set_code=card.set_code,
        set_name=card.set_name,
        collector_number=card.collector_number,
        rarity=card.rarity,
        type_line=card.type_line,
        cmc=card.cmc,
        colors=card.colors or [],
        image_small=card.image_small,
        image_normal=card.image_normal,
        image_large=card.image_large,
        finishes=finishes,
    )


def stock_item_out(stock: models.Stock, card: models.Card | None = None) -> schemas.StockItemOut:
    return schemas.StockItemOut(
        stock_id=stock.id,
        card=card_out(card or stock.card),
        finish=stock.finish,
        condition=stock.condition,
        language=stock.language,
        price=schemas.Money(amount_minor=stock.price_minor, currency=stock.currency),
        available=stock.available,
        is_online=stock.is_online,
        updated_at=stock.updated_at,
    )


def staff_stock_out(stock: models.Stock, sold_30d: int = 0, restock_waiting: int = 0) -> schemas.StaffStockOut:
    return schemas.StaffStockOut(
        stock_id=stock.id,
        card=card_out(stock.card),
        finish=stock.finish,
        condition=stock.condition,
        language=stock.language,
        on_hand=stock.quantity,
        reserved=stock.reserved,
        available=stock.available,
        sold_30d=sold_30d,
        restock_waiting=restock_waiting,
        price=schemas.Money(amount_minor=stock.price_minor, currency=stock.currency),
        keep_price=stock.keep_price,
        is_online=stock.is_online,
        archived_at=stock.archived_at,
        updated_at=stock.updated_at,
    )


def line_out(line: models.ReservationLine) -> schemas.ReservationLineOut:
    card = line.card
    return schemas.ReservationLineOut(
        line_id=line.id,
        stock_id=line.stock_id,
        name=line.name,
        set_code=line.set_code,
        collector_number=line.collector_number,
        finish=line.finish,
        condition=line.condition,
        language=line.language,
        quantity=line.quantity,
        completed_quantity=line.completed_quantity,
        cancelled_quantity=line.cancelled_quantity,
        unit_price=schemas.Money(amount_minor=line.unit_price_minor, currency=line.currency),
        image_small=card.image_small,
        image_normal=card.image_normal,
    )


def reservation_out(
    reservation: models.Reservation,
    tenant: models.Tenant,
    access_token: str | None = None,
) -> schemas.ReservationOut:
    allow_late_cancel = tenant.settings is not None and tenant.settings.allow_customer_cancel_after_confirm
    can_cancel = reservation.status == "REQUESTED" or (
        allow_late_cancel and reservation.status in RESERVATION_ACTIVE_STATUSES
    )
    return schemas.ReservationOut(
        id=reservation.id,
        public_ref=reservation.public_ref,
        status=reservation.status,
        expires_at=_hold_end(reservation),
        confirm_by=confirm_by(reservation),
        created_at=reservation.created_at,
        total=schemas.Money(amount_minor=reservation.total_minor, currency=reservation.currency),
        shop={"slug": tenant.slug, "name": tenant.name},
        customer_name=reservation.customer_name,
        lines=[line_out(line) for line in reservation.lines],
        access_token=access_token,
        can_cancel=can_cancel,
        cancel_source=cast(schemas.CancelSource | None, reservation.cancel_source),
        cancel_reason_code=cast(schemas.CancellationReason | None, reservation.cancel_reason_code),
        cancel_note=reservation.cancel_note,
        confirmed_at=reservation.confirmed_at,
        ready_at=reservation.ready_at,
    )


def staff_reservation_out(reservation: models.Reservation, tenant: models.Tenant) -> schemas.StaffReservationOut:
    """Same shape as the public view plus the details staff need to respond."""
    base = reservation_out(reservation, tenant)
    return schemas.StaffReservationOut(
        **base.model_dump(),
        customer_email=reservation.email,
        customer_phone=reservation.phone,
        note=reservation.note,
    )


def reservation_summary_out(
    reservation: models.Reservation,
    *,
    line_count: int | None = None,
) -> schemas.ReservationSummaryOut:
    return schemas.ReservationSummaryOut(
        id=reservation.id,
        public_ref=reservation.public_ref,
        customer_name=reservation.customer_name,
        status=reservation.status,
        expires_at=_hold_end(reservation),
        confirm_by=confirm_by(reservation),
        created_at=reservation.created_at,
        total=schemas.Money(amount_minor=reservation.total_minor, currency=reservation.currency),
        line_count=len(reservation.lines) if line_count is None else line_count,
    )


def staff_reservation_summary_out(reservation: models.Reservation) -> schemas.StaffReservationSummaryOut:
    return schemas.StaffReservationSummaryOut(
        **reservation_summary_out(reservation).model_dump(),
        copy_count=sum(line.quantity - line.cancelled_quantity for line in reservation.lines),
    )


def card_request_out(
    row: models.CardRequest,
    tenant: models.Tenant,
    access_token: str | None = None,
) -> schemas.CardRequestOut:
    target = (
        schemas.Money(amount_minor=row.target_price_minor, currency=row.currency)
        if row.target_price_minor is not None
        else None
    )
    quote = (
        schemas.Money(amount_minor=row.quote_price_minor, currency=row.quote_currency or row.currency)
        if row.quote_price_minor is not None
        else None
    )
    return schemas.CardRequestOut(
        id=row.id,
        public_ref=row.public_ref,
        status=row.status,
        card_id=row.card_id,
        requested_name=row.requested_name,
        set_code=row.set_code,
        collector_number=row.collector_number,
        finish=row.finish,
        condition=row.condition,
        language=row.language,
        quantity=row.quantity,
        target_price=target,
        quote_price=quote,
        quote_expires_at=row.quote_expires_at,
        vendor_note=row.vendor_note,
        customer_name=row.customer_name,
        reservation_id=row.reservation_id,
        reservation_ref=row.reservation.public_ref if row.reservation else None,
        created_at=row.created_at,
        updated_at=row.updated_at,
        access_token=access_token,
        image_small=row.card.image_small if row.card else None,
        image_normal=row.card.image_normal if row.card else None,
    )


def staff_card_request_out(row: models.CardRequest, tenant: models.Tenant) -> schemas.StaffCardRequestOut:
    base = card_request_out(row, tenant)
    return schemas.StaffCardRequestOut(
        **base.model_dump(exclude={"access_token"}),
        customer_email=row.email,
        customer_phone=row.phone,
        customer_note=row.customer_note,
    )


def restock_alert_out(
    row: models.RestockAlert,
    *,
    already_subscribed: bool = False,
    manage_token: str | None = None,
) -> schemas.RestockAlertOut:
    return schemas.RestockAlertOut(
        id=row.id,
        card_id=row.card_id,
        email=row.email,
        finish=row.finish,
        condition=row.condition,
        language=row.language,
        already_subscribed=already_subscribed,
        manage_token=manage_token,
        created_at=row.created_at,
    )


def wishlist_item_out(row: models.WishlistItem, card: models.Card) -> schemas.WishlistItemOut:
    return schemas.WishlistItemOut(
        card_id=row.card_id,
        name=card.name,
        set_code=card.set_code,
        set_name=card.set_name,
        collector_number=card.collector_number,
        rarity=card.rarity,
        image_small=card.image_small,
        created_at=row.created_at,
    )
