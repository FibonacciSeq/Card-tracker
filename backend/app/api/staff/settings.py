"""Staff shop settings routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app import models, schemas, serializers
from app.api.staff.common import (
    _tenant,
)
from app.config import settings
from app.constants import (
    DEFAULT_AUDIT_LOG_RETENTION_DAYS,
    DEFAULT_ROUNDING_INCREMENT_MINOR,
    MINOR_UNITS_PER_MAJOR,
)
from app.db import get_db
from app.deps import get_current_staff, require_owner
from app.services import (
    audit,
    ratelimit,
    scryfall_pricing,
    shop_currency,
)
from app.services import exchange_rates as exchange_rate_service

router = APIRouter()


@router.get("/settings", response_model=schemas.StaffShopOut)
def get_settings(
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    tenant = _tenant(db, user)
    return serializers.staff_shop_out(tenant)


@router.patch("/settings", response_model=schemas.StaffShopOut)
def update_settings(
    payload: schemas.SettingsUpdateIn,
    user: models.User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    tenant = _tenant(db, user)
    settings_row = tenant.settings
    if settings_row is None:
        settings_row = models.TenantSettings(tenant_id=tenant.id)
        db.add(settings_row)

    changes = payload.model_dump(exclude_unset=True)
    new_currency = changes.pop("currency", None)
    currency_change = {}
    if new_currency is not None:
        previous_currency = tenant.currency
        try:
            if shop_currency.change_currency(db, tenant, settings_row, new_currency):
                currency_change = {"currency": new_currency, "previous_currency": previous_currency}
        except exchange_rate_service.ExchangeRateError as exc:
            db.rollback()
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Today's exchange rate is not available. Nothing was changed. Try again later.",
            ) from exc
        except ValueError as exc:
            db.rollback()
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    repriced_stock = None
    stock_without_scryfall_prices = None
    pricing_fields = {
        "scryfall_pricing_enabled",
        "scryfall_min_price_minor",
        "scryfall_markup_percent",
        "scryfall_rounding_increment",
    }
    pricing_changes = pricing_fields.intersection(changes)
    follows_market = scryfall_pricing.pricing_settings(settings_row) is not None
    if pricing_changes or (currency_change and follows_market):
        current = settings_row.scryfall_pricing if isinstance(settings_row.scryfall_pricing, dict) else {}
        pricing = {
            "enabled": current.get("enabled") is True,
            "minimum_price_minor": current.get("minimum_price_minor", 0),
            "markup_percent": current.get("markup_percent", 0),
            "rounding_increment_minor": current.get("rounding_increment_minor", DEFAULT_ROUNDING_INCREMENT_MINOR),
        }
        original_pricing = dict(pricing)
        if "scryfall_pricing_enabled" in changes:
            pricing["enabled"] = changes.pop("scryfall_pricing_enabled")
        if "scryfall_min_price_minor" in changes:
            pricing["minimum_price_minor"] = changes.pop("scryfall_min_price_minor")
        if "scryfall_markup_percent" in changes:
            pricing["markup_percent"] = changes.pop("scryfall_markup_percent")
        if "scryfall_rounding_increment" in changes:
            pricing["rounding_increment_minor"] = changes.pop("scryfall_rounding_increment") * MINOR_UNITS_PER_MAJOR
        settings_row.scryfall_pricing = pricing
        changes["scryfall_pricing"] = pricing

        if (currency_change or pricing != original_pricing) and pricing["enabled"]:
            normalized = scryfall_pricing.pricing_settings(settings_row)
            if normalized is None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="A minimum price and markup percentage are required to enable Scryfall pricing.",
                )
            try:
                updated, skipped = scryfall_pricing.reprice_tenant_stock(db, tenant, normalized)
            except exchange_rate_service.ExchangeRateError as exc:
                db.rollback()
                raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
            except ValueError as exc:
                db.rollback()
                raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
            repriced_stock = updated
            stock_without_scryfall_prices = skipped
            changes["repriced_stock"] = updated
            changes["stock_without_scryfall_prices"] = skipped

    for field, value in changes.items():
        if field not in ("scryfall_pricing", "repriced_stock", "stock_without_scryfall_prices"):
            setattr(settings_row, field, value)
    changes.update(currency_change)
    if changes:
        audit.record(
            db,
            tenant_id=tenant.id,
            actor_id=user.id,
            action="settings.update",
            entity_type="shop",
            entity_id=tenant.id,
            summary=(
                f"Changed the shop currency from {previous_currency} to {new_currency}"
                if currency_change
                else f"Updated shop settings ({', '.join(sorted(changes))})"
            ),
            data=changes,
        )
    db.commit()
    db.refresh(tenant)
    return serializers.staff_shop_out(tenant, repriced_stock, stock_without_scryfall_prices)


@router.post("/settings/audit-cleanup", response_model=schemas.AuditLogCleanupOut)
def cleanup_audit_log(
    user: models.User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    """Delete activity rows older than the saved retention period."""
    tenant = _tenant(db, user)
    settings_row = tenant.settings
    retention_days = (
        settings_row.audit_log_retention_days if settings_row is not None else DEFAULT_AUDIT_LOG_RETENTION_DAYS
    )
    deleted = audit.purge_expired_audit_events(db, tenant_id=tenant.id, actor_id=user.id)
    return schemas.AuditLogCleanupOut(deleted=deleted, retention_days=retention_days)


@router.post("/settings/scryfall-refresh", response_model=schemas.ScryfallRefreshOut)
def refresh_scryfall_prices(
    request: Request,
    user: models.User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    """Fetch current Scryfall market prices for stocked cards and reprice."""
    tenant = _tenant(db, user)
    pricing = scryfall_pricing.pricing_settings(tenant.settings)
    if pricing is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="A minimum price and markup percentage are required before refreshing prices.",
        )
    ratelimit.enforce(
        request,
        scope="scryfall-refresh",
        limit=settings.scryfall_refresh_ip_limit,
        window_seconds=settings.scryfall_refresh_ip_window_seconds,
    )
    try:
        refreshed, unavailable = scryfall_pricing.refresh_stock_market_prices(db, tenant)
        updated, skipped = scryfall_pricing.reprice_tenant_stock(db, tenant, pricing)
    except scryfall_pricing.ScryfallUnavailableError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except exchange_rate_service.ExchangeRateError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    except ValueError as exc:
        db.rollback()
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc
    audit.record(
        db,
        tenant_id=tenant.id,
        actor_id=user.id,
        action="stock.reprice",
        entity_type="shop",
        entity_id=tenant.id,
        summary=(f"Refreshed Scryfall prices: {updated} stock rows repriced, {skipped} rows without a market price"),
        data={
            "cards_refreshed": refreshed,
            "cards_unavailable": unavailable,
            "repriced_stock": updated,
            "stock_without_scryfall_prices": skipped,
        },
    )
    db.commit()
    return schemas.ScryfallRefreshOut(
        cards_refreshed=refreshed,
        cards_unavailable=unavailable,
        repriced_stock=updated,
        stock_without_scryfall_prices=skipped,
    )
