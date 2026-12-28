"""Staff stock routes."""

from __future__ import annotations

import uuid
from datetime import timedelta

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app import models, schemas, serializers
from app.api.staff.common import (
    MAX_IMPORT_BYTES,
    _get_stock,
    _normalize_stock_language,
    _sold_in_window,
    _staff_tenant,
    _stock_currency,
    _stock_import_pricing,
    _stock_import_pricing_out,
    _tenant,
)
from app.config import settings
from app.constants import (
    MAX_SHOWN_COUNT_CHANGES,
    STAFF_MAX_OFFSET,
    STAFF_STOCK_MAX_PAGE_SIZE,
    STAFF_STOCK_PAGE_SIZE,
)
from app.db import get_db
from app.deps import get_current_staff, require_owner
from app.services import (
    audit,
    restock,
    scryfall_pricing,
    stock_archive,
    stock_csv,
)
from app.services import exchange_rates as exchange_rate_service
from app.services.search import card_search_predicate

router = APIRouter()


@router.get("/stock", response_model=schemas.StaffStockListOut)
def list_stock(
    query: str | None = Query(default=None, max_length=200),
    only_online: bool = Query(default=False),
    stale: bool = Query(default=False),
    archived: bool = Query(default=False),
    limit: int = Query(default=STAFF_STOCK_PAGE_SIZE, ge=1, le=STAFF_STOCK_MAX_PAGE_SIZE),
    offset: int = Query(default=0, ge=0, le=STAFF_MAX_OFFSET),
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    tenant = _tenant(db, user)
    tenant_id = tenant.id
    if archived:
        retention_days = tenant.settings.archive_retention_days if tenant.settings is not None else 0
        if retention_days > 0:
            # Local development often runs only the API, so expiring archived
            # stock lazily keeps this view consistent without the worker.
            stock_archive.purge_expired_archived_stock(db, tenant_id=tenant_id)

    stmt = (
        select(models.Stock)
        .join(models.Card, models.Card.id == models.Stock.card_id)
        .options(joinedload(models.Stock.card))
        .where(models.Stock.tenant_id == tenant_id)
        .order_by(func.lower(models.Card.name), models.Stock.id)
        .limit(limit)
        .offset(offset)
    )
    predicate = card_search_predicate(
        query,
        (models.Card.name, models.Card.set_name, models.Card.collector_number),
    )
    if predicate is not None:
        stmt = stmt.where(predicate)
    if archived:
        stmt = stmt.where(models.Stock.archived_at.is_not(None))
    else:
        stmt = stmt.where(models.Stock.archived_at.is_(None))
        if only_online or stale:
            stmt = stmt.where(models.Stock.is_online.is_(True))
        if stale:
            stmt = stmt.where(
                models.Stock.quantity > 0,
                models.Stock.updated_at < models.utcnow() - timedelta(days=settings.dashboard_stale_stock_days),
            )

    sold = _sold_in_window(db, tenant_id)
    waiting_rows = db.execute(
        select(
            models.RestockAlert.card_id,
            models.RestockAlert.finish,
            models.RestockAlert.condition,
            models.RestockAlert.language,
            func.count(),
        )
        .where(
            models.RestockAlert.tenant_id == tenant_id,
            models.RestockAlert.notified_at.is_(None),
        )
        .group_by(
            models.RestockAlert.card_id,
            models.RestockAlert.finish,
            models.RestockAlert.condition,
            models.RestockAlert.language,
        )
    ).all()
    waiting = {
        (card_id, finish, condition, language): int(count)
        for card_id, finish, condition, language, count in waiting_rows
    }
    items = [
        serializers.staff_stock_out(
            stock,
            sold.get(stock.id, 0),
            waiting.get((stock.card_id, stock.finish, stock.condition, stock.language), 0),
        )
        for stock in db.scalars(stmt).all()
    ]
    return schemas.StaffStockListOut(items=items)


@router.get("/stock/export.csv")
def export_stock_csv(
    archived: bool = Query(default=False),
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    """Download stock in the same shape the importer accepts."""
    tenant = _tenant(db, user)
    body = stock_csv.render_csv(stock_csv.export_rows(db, _staff_tenant(user), archived=archived))
    suffix = "-archived" if archived else ""
    return Response(
        content=body,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="stock-{tenant.slug}{suffix}.csv"'},
    )


@router.get("/stock/import-pricing", response_model=schemas.StockImportPricingOut)
def get_stock_import_pricing(
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    return _stock_import_pricing_out(_tenant(db, user))


@router.patch("/stock/import-pricing", response_model=schemas.StockImportPricingOut)
def update_stock_import_pricing(
    payload: schemas.StockImportPricingIn,
    user: models.User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    tenant = _tenant(db, user)
    settings_row = tenant.settings
    if settings_row is None:
        settings_row = models.TenantSettings(tenant_id=tenant.id)
        tenant.settings = settings_row
        db.add(settings_row)

    rules = payload.model_dump()
    settings_row.stock_import_pricing = rules
    audit.record(
        db,
        tenant_id=tenant.id,
        actor_id=user.id,
        action="stock.import_pricing.update",
        entity_type="shop",
        entity_id=tenant.id,
        summary="Updated shop stock import pricing rules",
        data=rules,
    )
    db.commit()
    db.refresh(tenant)
    return _stock_import_pricing_out(tenant)


@router.post("/stock/import", response_model=schemas.StockImportReportOut)
def import_stock_csv(
    file: UploadFile = File(...),
    dry_run: bool = Form(default=True),
    user: models.User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    """Import a stock CSV. Defaults to a dry run so a bad file changes nothing."""
    tenant = _tenant(db, user)
    raw = file.file.read(MAX_IMPORT_BYTES + 1)
    if len(raw) > MAX_IMPORT_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail="File is larger than 5 MB. Split the import into batches.",
        )
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File must be UTF-8 encoded. In Excel, use Save as > CSV UTF-8.",
        ) from exc

    try:
        rows, parse_errors = stock_csv.parse_csv(text, tenant.currency)
    except stock_csv.CsvFormatError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    input_row_count = len(rows) + len(parse_errors)
    scryfall_errors: list[stock_csv.RowError] = []
    pricing = scryfall_pricing.pricing_settings(tenant.settings)
    follows_market = pricing is not None
    if pricing is not None:
        try:
            rows, scryfall_errors = scryfall_pricing.price_import_rows(db, tenant, rows, pricing)
        except exchange_rate_service.ExchangeRateError as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    exchange_rate_rows: list[schemas.ExchangeRateOut] = []
    purchase_rows = [row for row in rows if row.uses_pricing_rules]
    if purchase_rows:
        pricing = _stock_import_pricing(tenant)
        if pricing is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Set shop stock import pricing rules before checking a ManaBox purchase-price CSV.",
            )
        rates = {}
        try:
            for source_currency in sorted({row.currency.upper() for row in purchase_rows}):
                quote = exchange_rate_service.get_latest_rate(source_currency, tenant.currency)
                rates[source_currency] = quote.rate
                exchange_rate_rows.append(
                    schemas.ExchangeRateOut(
                        source_currency=quote.source_currency,
                        target_currency=quote.target_currency,
                        rate=str(quote.rate),
                        rate_date=quote.rate_date.isoformat(),
                    )
                )
            rows = stock_csv.price_purchase_rows(rows, tenant.currency, rates, pricing)
        except exchange_rate_service.ExchangeRateError as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)) from exc

    created, updated, unchanged, apply_errors, count_changes = stock_csv.apply_rows(
        db, tenant, user.id, rows, dry_run=dry_run, follows_market=follows_market
    )
    shown_changes = [
        schemas.StockCountChangeOut(
            name=change.card.name,
            set_code=change.card.set_code,
            collector_number=change.card.collector_number,
            finish=change.row.finish,
            condition=change.row.condition,
            language=change.row.language,
            before=change.before,
            after=change.after,
        )
        for change in count_changes[:MAX_SHOWN_COUNT_CHANGES]
    ]
    if dry_run:
        db.rollback()
    else:
        if created or updated:
            audit.record(
                db,
                tenant_id=tenant.id,
                actor_id=user.id,
                action="stock.import",
                entity_type="stock",
                entity_id="batch",
                summary=f"Imported stock CSV: {created} new, {updated} updated, {len(parse_errors) + len(apply_errors)} skipped",
                data={"created": created, "updated": updated, "unchanged": unchanged},
            )
        db.commit()

    errors = parse_errors + scryfall_errors + apply_errors
    return schemas.StockImportReportOut(
        dry_run=dry_run,
        rows=input_row_count,
        created=created,
        updated=updated,
        unchanged=unchanged,
        errors=[
            schemas.StockImportErrorOut(row=error.row, message=error.message, field=error.field) for error in errors
        ],
        count_changes_total=len(count_changes),
        count_changes=shown_changes,
        exchange_rates=exchange_rate_rows,
    )


@router.post("/stock/archive", response_model=schemas.StockArchiveResultOut)
def archive_all_stock(
    user: models.User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    """Move every active stock row for this shop into the archived view."""
    tenant_id = _staff_tenant(user)
    rows = list(
        db.scalars(
            select(models.Stock)
            .where(
                models.Stock.tenant_id == tenant_id,
                models.Stock.archived_at.is_(None),
            )
            .with_for_update(of=models.Stock)
        ).all()
    )
    now = models.utcnow()
    reserved = 0
    for stock in rows:
        reserved += stock.reserved
        stock.archived_at = now
        stock.updated_at = now
    if rows:
        audit.record(
            db,
            tenant_id=tenant_id,
            actor_id=user.id,
            action="stock.archive_all",
            entity_type="stock",
            entity_id="batch",
            summary=f"Archived all stock ({len(rows)} rows)",
            data={"archived": len(rows), "reserved": reserved},
        )
    db.commit()
    return schemas.StockArchiveResultOut(archived=len(rows), reserved=reserved)


@router.delete("/stock/archive", response_model=schemas.StockDeleteResultOut)
def delete_archived_stock(
    user: models.User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    """Permanently delete every archived row that has no active customer hold."""
    tenant_id = _staff_tenant(user)
    result = stock_archive.delete_archived_stock(db, tenant_id)
    if result.deleted:
        audit.record(
            db,
            tenant_id=tenant_id,
            actor_id=user.id,
            action="stock.delete_all",
            entity_type="stock",
            entity_id="batch",
            summary=f"Permanently deleted archived stock ({result.deleted} rows)",
            data={"deleted": result.deleted, "kept": result.kept},
        )
    db.commit()
    return schemas.StockDeleteResultOut(deleted=result.deleted, kept=result.kept)


@router.delete("/stock/{stock_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_one_archived_stock(
    stock_id: uuid.UUID,
    user: models.User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    """Permanently delete a single archived stock row."""
    tenant_id = _staff_tenant(user)
    stock = db.scalar(
        select(models.Stock)
        .options(joinedload(models.Stock.card))
        .where(
            models.Stock.id == stock_id,
            models.Stock.tenant_id == tenant_id,
        )
        .with_for_update(of=models.Stock)
    )
    if stock is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stock item not found")
    if stock.archived_at is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only archived stock can be permanently deleted",
        )
    if stock_archive.stock_has_active_hold(db, stock):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This archived card still has customer holds and cannot be deleted yet",
        )

    summary = f"Deleted archived stock: {stock.card.name} ({stock.condition} {stock.finish} {stock.language})"
    result = stock_archive.delete_archived_stock(db, tenant_id, stock_id=stock_id)
    audit.record(
        db,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="stock.delete",
        entity_type="stock",
        entity_id=stock_id,
        summary=summary,
        data={"deleted": result.deleted, "kept": result.kept},
    )
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/stock", response_model=schemas.StaffStockOut, status_code=status.HTTP_201_CREATED)
def create_stock(
    payload: schemas.StockCreateIn,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    card = db.get(models.Card, payload.card_id)
    if card is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Card not found")
    tenant = _tenant(db, user)
    language = _normalize_stock_language(payload.language)
    currency = _stock_currency(payload.currency, tenant)
    keep_price = payload.keep_price
    if keep_price is None:
        keep_price = payload.price_minor > 0 and scryfall_pricing.pricing_settings(tenant.settings) is not None

    existing = db.scalar(
        select(models.Stock)
        .where(
            models.Stock.tenant_id == _staff_tenant(user),
            models.Stock.card_id == card.id,
            models.Stock.finish == payload.finish,
            models.Stock.condition == payload.condition,
            models.Stock.language == language,
            models.Stock.archived_at.is_not(None),
        )
        .with_for_update(of=models.Stock)
    )
    if existing is not None:
        if payload.quantity < existing.reserved:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Quantity cannot be below the {existing.reserved} reserved copies",
            )
        delta = payload.quantity - existing.quantity
        existing.archived_at = None
        existing.quantity = payload.quantity
        existing.price_minor = payload.price_minor
        existing.currency = currency
        existing.keep_price = keep_price
        existing.is_online = payload.is_online
        existing.updated_at = models.utcnow()
        stock_archive.archive_if_empty(existing)
        if delta:
            db.add(
                models.StockMovement(
                    tenant_id=_staff_tenant(user),
                    stock_id=existing.id,
                    kind="IMPORT",
                    on_hand_delta=delta,
                    reserved_delta=0,
                    on_hand_after=existing.quantity,
                    reserved_after=existing.reserved,
                    actor_id=user.id,
                    reason="restored archived stock",
                )
            )
        restock.notify_waiting(db, tenant, existing)
        audit.record(
            db,
            tenant_id=_staff_tenant(user),
            actor_id=user.id,
            action="stock.restore",
            entity_type="stock",
            entity_id=existing.id,
            summary=f"Restored {card.name} ({existing.finish}/{existing.condition}) x{existing.quantity}",
            data={
                "card_name": card.name,
                "finish": existing.finish,
                "condition": existing.condition,
                "quantity": existing.quantity,
                "price_minor": existing.price_minor,
            },
        )
        db.commit()
        db.refresh(existing)
        return serializers.staff_stock_out(existing)

    stock = models.Stock(
        tenant_id=_staff_tenant(user),
        card_id=card.id,
        finish=payload.finish,
        condition=payload.condition,
        language=language,
        quantity=payload.quantity,
        price_minor=payload.price_minor,
        currency=currency,
        keep_price=keep_price,
        is_online=payload.is_online,
    )
    db.add(stock)
    try:
        db.flush()
        stock_archive.archive_if_empty(stock)
        if payload.quantity:
            db.add(
                models.StockMovement(
                    tenant_id=_staff_tenant(user),
                    stock_id=stock.id,
                    kind="IMPORT",
                    on_hand_delta=payload.quantity,
                    reserved_delta=0,
                    on_hand_after=stock.quantity,
                    reserved_after=stock.reserved,
                    actor_id=user.id,
                    reason="initial stock",
                )
            )
        restock.notify_waiting(db, tenant, stock)
        audit.record(
            db,
            tenant_id=_staff_tenant(user),
            actor_id=user.id,
            action="stock.create",
            entity_type="stock",
            entity_id=stock.id,
            summary=f"Added {card.name} ({stock.finish}/{stock.condition}) x{stock.quantity}",
            data={
                "card_name": card.name,
                "finish": stock.finish,
                "condition": stock.condition,
                "quantity": stock.quantity,
                "price_minor": stock.price_minor,
            },
        )
        db.commit()
        db.refresh(stock)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A stock row for this card and variant already exists",
        ) from exc
    return serializers.staff_stock_out(stock)


@router.post("/stock/{stock_id}/archive", response_model=schemas.StaffStockOut)
def archive_one_stock(
    stock_id: uuid.UUID,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    """Hide one row from the active stock and the customer app; holds on it stay valid."""
    stock = _get_stock(db, _staff_tenant(user), stock_id)
    now = models.utcnow()
    stock.archived_at = now
    stock.updated_at = now
    audit.record(
        db,
        tenant_id=_staff_tenant(user),
        actor_id=user.id,
        action="stock.archive",
        entity_type="stock",
        entity_id=stock.id,
        summary=f"Archived {stock.card.name} ({stock.finish}/{stock.condition})",
        data={"quantity": stock.quantity, "reserved": stock.reserved},
    )
    db.commit()
    db.refresh(stock)
    return serializers.staff_stock_out(stock)


@router.post("/stock/{stock_id}/restore", response_model=schemas.StaffStockOut)
def restore_stock(
    stock_id: uuid.UUID,
    payload: schemas.StockRestoreIn | None = None,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    stock = _get_stock(db, _staff_tenant(user), stock_id, allow_archived=True)
    if stock.archived_at is not None:
        requested = payload.quantity if payload is not None else None
        if (requested is None and stock.quantity == 0) or requested == 0:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Add a quantity before restoring an empty stock row",
            )
        if requested is not None:
            if requested < stock.reserved:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"Quantity cannot be below the {stock.reserved} reserved copies",
                )
            delta = requested - stock.quantity
            stock.quantity = requested
            if delta:
                db.add(
                    models.StockMovement(
                        tenant_id=_staff_tenant(user),
                        stock_id=stock.id,
                        kind="IMPORT",
                        on_hand_delta=delta,
                        reserved_delta=0,
                        on_hand_after=stock.quantity,
                        reserved_after=stock.reserved,
                        actor_id=user.id,
                        reason="restored with quantity",
                    )
                )
        stock.archived_at = None
        stock.updated_at = models.utcnow()
        restock.notify_waiting(db, _tenant(db, user), stock)
        audit.record(
            db,
            tenant_id=_staff_tenant(user),
            actor_id=user.id,
            action="stock.restore",
            entity_type="stock",
            entity_id=stock.id,
            summary=f"Restored {stock.card.name} ({stock.finish}/{stock.condition})",
            data={"quantity": stock.quantity, "price_minor": stock.price_minor},
        )
        db.commit()
        db.refresh(stock)
    return serializers.staff_stock_out(stock)


@router.patch("/stock/{stock_id}", response_model=schemas.StaffStockOut)
def update_stock(
    stock_id: uuid.UUID,
    payload: schemas.StockUpdateIn,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    stock = _get_stock(db, _staff_tenant(user), stock_id)
    was_online = stock.is_online

    if (
        payload.quantity is not None
        and payload.expected_quantity is not None
        and payload.expected_quantity != stock.quantity
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="The count changed while you were editing. Check the new count and save again.",
        )
    if payload.quantity is not None and payload.quantity < stock.reserved:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Quantity cannot be below the {stock.reserved} reserved copies",
        )

    delta = 0
    if payload.quantity is not None:
        delta = payload.quantity - stock.quantity
        stock.quantity = payload.quantity
    if payload.price_minor is not None:
        stock.price_minor = payload.price_minor
        if payload.keep_price is None and scryfall_pricing.pricing_settings(_tenant(db, user).settings) is not None:
            stock.keep_price = True
    if payload.keep_price is not None:
        stock.keep_price = payload.keep_price
    if payload.is_online is not None:
        stock.is_online = payload.is_online
    stock.updated_at = models.utcnow()
    if payload.quantity is not None:
        stock_archive.archive_if_empty(stock)

    if delta:
        db.add(
            models.StockMovement(
                tenant_id=_staff_tenant(user),
                stock_id=stock.id,
                kind="ADJUST",
                on_hand_delta=delta,
                reserved_delta=0,
                on_hand_after=stock.quantity,
                reserved_after=stock.reserved,
                actor_id=user.id,
                reason="stock update",
            )
        )
    if delta > 0 or (payload.is_online is True and not was_online):
        restock.notify_waiting(db, _tenant(db, user), stock)
    changes = payload.model_dump(exclude_unset=True)
    if changes:
        audit.record(
            db,
            tenant_id=_staff_tenant(user),
            actor_id=user.id,
            action="stock.update",
            entity_type="stock",
            entity_id=stock.id,
            summary=f"Changed stock for {stock.card.name}",
            data={**changes, "delta": delta},
        )
    db.commit()
    db.refresh(stock)
    return serializers.staff_stock_out(stock)


@router.post("/stock/confirm-stale", response_model=schemas.StockConfirmStaleResultOut)
def confirm_all_stale_stock(
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    """Refresh every stale, online stock row in one action.

    Only rows that are still in stock are touched; archived and empty rows are
    deliberately left alone. The dashboard's stale count uses the same rule.
    """
    tenant_id = _staff_tenant(user)
    cutoff = models.utcnow() - timedelta(days=settings.dashboard_stale_stock_days)
    rows = list(
        db.scalars(
            select(models.Stock)
            .where(
                models.Stock.tenant_id == tenant_id,
                models.Stock.archived_at.is_(None),
                models.Stock.is_online.is_(True),
                models.Stock.quantity > 0,
                models.Stock.updated_at < cutoff,
            )
            .with_for_update(of=models.Stock)
        ).all()
    )
    now = models.utcnow()
    for stock in rows:
        stock.updated_at = now
    if rows:
        audit.record(
            db,
            tenant_id=tenant_id,
            actor_id=user.id,
            action="stock.confirm_all",
            entity_type="stock",
            entity_id="batch",
            summary=f"Confirmed {len(rows)} stale stock rows",
            data={"confirmed": len(rows)},
        )
    db.commit()
    return schemas.StockConfirmStaleResultOut(confirmed=len(rows))


@router.post("/stock/{stock_id}/confirm", response_model=schemas.StaffStockOut)
def confirm_stock(
    stock_id: uuid.UUID,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    """Confirm the stored counts are still accurate without changing them.

    Touching the row refreshes `updated_at`, so it stops appearing in the
    dashboard's stale-stock count until it goes untouched for the configured
    stale window.
    """
    stock = _get_stock(db, _staff_tenant(user), stock_id)
    stock.updated_at = models.utcnow()
    audit.record(
        db,
        tenant_id=_staff_tenant(user),
        actor_id=user.id,
        action="stock.confirm",
        entity_type="stock",
        entity_id=stock.id,
        summary=f"Confirmed {stock.card.name} is still available",
        data={
            "on_hand": stock.quantity,
            "reserved": stock.reserved,
            "available": stock.available,
        },
    )
    db.commit()
    db.refresh(stock)
    return serializers.staff_stock_out(stock)


@router.post("/stock/{stock_id}/adjust", response_model=schemas.StaffStockOut)
def adjust_stock(
    stock_id: uuid.UUID,
    payload: schemas.StockAdjustIn,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    stock = _get_stock(db, _staff_tenant(user), stock_id)
    new_quantity = stock.quantity + payload.delta
    if new_quantity < 0:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Quantity cannot be negative")
    if new_quantity < stock.reserved:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Quantity cannot be below the {stock.reserved} reserved copies",
        )

    stock.quantity = new_quantity
    stock.updated_at = models.utcnow()
    if payload.delta < 0:
        stock_archive.archive_if_empty(stock)
    db.add(
        models.StockMovement(
            tenant_id=_staff_tenant(user),
            stock_id=stock.id,
            kind="ADJUST",
            on_hand_delta=payload.delta,
            reserved_delta=0,
            on_hand_after=stock.quantity,
            reserved_after=stock.reserved,
            actor_id=user.id,
            reason=payload.reason,
        )
    )
    if payload.delta > 0:
        restock.notify_waiting(db, _tenant(db, user), stock)
    audit.record(
        db,
        tenant_id=_staff_tenant(user),
        actor_id=user.id,
        action="stock.adjust",
        entity_type="stock",
        entity_id=stock.id,
        summary=f"Adjusted {stock.card.name} by {payload.delta:+d} ({payload.reason})",
        data={"delta": payload.delta, "on_hand_after": stock.quantity, "reason": payload.reason},
    )
    db.commit()
    db.refresh(stock)
    return serializers.staff_stock_out(stock)


@router.post("/stock/{stock_id}/sell", response_model=schemas.StaffStockOut)
def sell_stock(
    stock_id: uuid.UUID,
    payload: schemas.StockSellIn,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    stock = _get_stock(db, _staff_tenant(user), stock_id)
    if stock.quantity - payload.quantity < stock.reserved:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This sale would consume stock reserved for a customer",
        )

    stock.quantity -= payload.quantity
    stock.updated_at = models.utcnow()
    stock_archive.archive_if_empty(stock)
    db.add(
        models.StockMovement(
            tenant_id=_staff_tenant(user),
            stock_id=stock.id,
            kind="SALE",
            unit_price_minor=stock.price_minor,
            on_hand_delta=-payload.quantity,
            reserved_delta=0,
            on_hand_after=stock.quantity,
            reserved_after=stock.reserved,
            actor_id=user.id,
            reason=payload.reason,
        )
    )
    audit.record(
        db,
        tenant_id=_staff_tenant(user),
        actor_id=user.id,
        action="stock.sell",
        entity_type="stock",
        entity_id=stock.id,
        summary=f"Sold {payload.quantity} x {stock.card.name} ({payload.reason})",
        data={"quantity": payload.quantity, "on_hand_after": stock.quantity, "reason": payload.reason},
    )
    db.commit()
    db.refresh(stock)
    return serializers.staff_stock_out(stock)
