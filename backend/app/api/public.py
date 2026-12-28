"""Public storefront endpoints used by the mobile app."""

from __future__ import annotations

import base64
import html
import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import NamedTuple

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response, status
from fastapi.responses import HTMLResponse
from sqlalchemy import String, and_, case, func, or_, select, tuple_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app import models, schemas, serializers
from app.config import settings
from app.constants import CARD_COLORS, PUBLIC_MAX_PAGE_SIZE, PUBLIC_PAGE_SIZE, TENANT_ACTIVE_STATUSES
from app.db import get_db, set_tenant_context
from app.deps import get_optional_customer, get_tenant_by_slug
from app.security import (
    hash_guest_token,
    hash_restock_manage_token,
    new_restock_manage_token,
    verify_restock_unsubscribe_token,
)
from app.services import audit, ratelimit
from app.services import card_requests as card_request_service
from app.services import reservations as reservation_service
from app.services import want_list as want_list_service
from app.services.search import card_name_rank, card_search_predicate

router = APIRouter(prefix="/v1", tags=["public"])


def _encode_cursor(**fields: object) -> str:
    raw = json.dumps(fields, separators=(",", ":")).encode()
    return base64.urlsafe_b64encode(raw).decode()


def _decode_cursor(cursor: str) -> dict:
    try:
        raw = base64.urlsafe_b64decode(cursor.encode()).decode()
        data = json.loads(raw)
        if not isinstance(data, dict):
            raise ValueError("cursor must be an object")
        return data
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid cursor") from exc


def _color_predicate(raw: str):
    """Match cards carrying any requested Scryfall color code.

    Colors live in a JSON array, and SQLite and PostgreSQL serialize that array
    the same way (`["R", "G"]`), so a cast-and-like check stays portable without
    dialect-specific JSON operators. `C` means colorless (an empty array).
    """
    requested = {part.strip().upper() for part in raw.split(",") if part.strip()}
    invalid = requested - set(CARD_COLORS)
    if invalid:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid color code: {', '.join(sorted(invalid))}",
        )
    encoded = func.lower(func.coalesce(func.cast(models.Card.colors, String), "[]"))
    clauses = [encoded.like(f'%"{code.lower()}"%') for code in sorted(requested - {"C"})]
    colorless = [encoded == "[]"] if "C" in requested else []
    return or_(*clauses, *colorless)


class _ProductStats(NamedTuple):
    variant_count: int
    available: int
    from_price_minor: int


def _product_stats(
    db: Session,
    product: str,
    tenant_ids: list[uuid.UUID],
) -> dict[uuid.UUID, _ProductStats]:
    """Availability per shop for cards matching a product search.

    Empty rows are hidden: once the last copy is gone the variant leaves the
    shop's inventory, so only shops that actually carry the product are listed.
    The public session has no tenant claim, so enter each tenant explicitly;
    otherwise Postgres RLS hides every stock row from the directory search.
    """
    predicate = card_search_predicate(
        product,
        (models.Card.name, models.Card.set_name, models.Card.collector_number),
    )
    if predicate is None:
        return {}
    available_quantity = models.Stock.quantity - models.Stock.reserved
    stats: dict[uuid.UUID, _ProductStats] = {}
    for tenant_id in tenant_ids:
        set_tenant_context(db, tenant_id)
        stmt = (
            select(
                func.count(models.Stock.id),
                func.sum(available_quantity),
                func.min(case((available_quantity > 0, models.Stock.price_minor))),
                func.min(models.Stock.price_minor),
            )
            .join(models.Card, models.Card.id == models.Stock.card_id)
            .where(
                models.Stock.tenant_id == tenant_id,
                models.Stock.archived_at.is_(None),
                models.Stock.is_online.is_(True),
                models.Stock.quantity > 0,
                predicate,
            )
        )
        rows = db.execute(stmt).all()
        for variant_count, available, available_price, overall_price in rows:
            if not variant_count or overall_price is None:
                continue
            stats[tenant_id] = _ProductStats(
                variant_count=int(variant_count),
                available=max(0, int(available or 0)),
                # Prefer the cheapest variant that can actually be bought; fall
                # back to the shelf price when every copy is on hold.
                from_price_minor=int(available_price if available_price is not None else overall_price),
            )
    return stats


def _shop_search_out(
    tenant: models.Tenant,
    stats: _ProductStats | None,
) -> schemas.ShopSearchOut:
    if stats is None:
        return serializers.shop_search_out(tenant)
    return serializers.shop_search_out(
        tenant,
        product_variant_count=stats.variant_count,
        product_available=stats.available,
        product_from_price_minor=stats.from_price_minor,
    )


@router.get("/shops", response_model=list[schemas.ShopSearchOut])
def list_shops(
    query: str | None = Query(default=None, max_length=200),
    product: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=PUBLIC_PAGE_SIZE, ge=1, le=PUBLIC_MAX_PAGE_SIZE),
    db: Session = Depends(get_db),
):
    if query is not None:
        query = query.strip() or None
    if product is not None:
        product = product.strip() or None
    stmt = (
        select(models.Tenant)
        .join(models.TenantSettings, models.TenantSettings.tenant_id == models.Tenant.id)
        .options(joinedload(models.Tenant.settings))
        .where(
            models.Tenant.status.in_(TENANT_ACTIVE_STATUSES),
            models.TenantSettings.directory_opt_in.is_(True),
        )
        .order_by(func.lower(models.Tenant.name))
    )
    if query:
        needle = f"%{query.lower()}%"
        stmt = stmt.where(
            or_(
                func.lower(models.Tenant.name).like(needle),
                func.lower(models.Tenant.slug).like(needle),
            )
        )
    if product is None:
        tenants = db.scalars(stmt.limit(limit)).all()
        return [_shop_search_out(tenant, None) for tenant in tenants]

    tenants = list(db.scalars(stmt).all())
    product_stats = _product_stats(db, product, [tenant.id for tenant in tenants])
    tenants = [tenant for tenant in tenants if tenant.id in product_stats]
    tenants.sort(
        key=lambda tenant: (
            product_stats[tenant.id].available <= 0,
            tenant.name.lower(),
            tenant.slug,
        )
    )
    return [_shop_search_out(tenant, product_stats[tenant.id]) for tenant in tenants[:limit]]


@router.post("/shops/card-matches", response_model=list[schemas.ShopCardMatchesOut])
def shop_card_matches(payload: schemas.ShopCardMatchesIn, db: Session = Depends(get_db)):
    """Which shops have any of these cards, for putting them first on a customer's home.

    The ids come from the app, so this works for a wishlist kept on a signed-out
    device too.
    """
    return [
        schemas.ShopCardMatchesOut(
            slug=tenant.slug,
            cards=[schemas.ShopCardMatchOut(card_id=card_id, stock_id=stock_id) for card_id, stock_id in cards.items()],
        )
        for tenant, cards in want_list_service.shops_with_cards(db, payload.card_ids)
    ]


@router.get("/cards", response_model=list[schemas.CardOut])
def search_cards(
    query: str | None = Query(default=None, max_length=200),
    name: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=20, ge=1, le=50),
    db: Session = Depends(get_db),
):
    """Public card catalog search for special-order autocomplete."""
    stmt = select(models.Card)
    if name and name.strip():
        stmt = stmt.where(func.lower(models.Card.name) == name.strip().lower()).order_by(
            func.lower(models.Card.set_name),
            models.Card.collector_number,
            models.Card.id,
        )
    else:
        predicate = card_search_predicate(
            query,
            (models.Card.name, models.Card.set_name, models.Card.collector_number),
        )
        if predicate is None:
            return []
        stmt = stmt.where(predicate).order_by(
            card_name_rank(query, models.Card.name),
            func.lower(models.Card.name),
            func.lower(models.Card.set_name),
            models.Card.collector_number,
            models.Card.id,
        )
    return [serializers.card_out(card) for card in db.scalars(stmt.limit(limit)).all()]


@router.post("/cards/want-list/match", response_model=schemas.WantListMatchOut)
def match_want_list(payload: schemas.WantListMatchIn, db: Session = Depends(get_db)):
    """Parse and match a TXT/CSV want list against the card catalog."""
    rows = want_list_service.parse_want_list(payload.text, payload.format)
    if not rows:
        return schemas.WantListMatchOut(
            rows=[], summary={"total": 0, "matched": 0, "ambiguous": 0, "not_found": 0, "invalid": 0}
        )

    results = want_list_service.match_rows(db, rows)
    out_rows: list[schemas.WantListMatchRowOut] = []
    summary = {"total": 0, "matched": 0, "ambiguous": 0, "not_found": 0, "invalid": 0}
    for result in results:
        summary["total"] += 1
        summary[result.status] = summary.get(result.status, 0) + 1
        out_rows.append(
            schemas.WantListMatchRowOut(
                line=result.row.line,
                raw=result.row.raw,
                quantity=result.row.quantity,
                status=result.status,
                any_version=result.status == "ambiguous" and not (result.row.set_code or result.row.collector_number),
                selected_card_id=uuid.UUID(result.selected_card_id) if result.selected_card_id else None,
                candidates=[
                    schemas.WantListCandidateOut(card=serializers.card_out(card)) for card in result.candidates
                ],
                error=result.row.error,
            )
        )
    return schemas.WantListMatchOut(rows=out_rows, summary=summary)


@router.post("/want-list/availability", response_model=schemas.WantListAvailabilityOut)
def want_list_availability(payload: schemas.WantListAvailabilityIn, db: Session = Depends(get_db)):
    """Find shop availability for matched want-list cards."""
    items = [
        {
            "card_id": item.card_id,
            "any_version": item.any_version,
            "quantity": item.quantity,
            "finish": item.finish,
            "condition": item.condition,
            "language": item.language,
        }
        for item in payload.items
    ]
    results = want_list_service.availability_for_cards(db, items=items, shop_slug=payload.shop_slug)
    out_items: list[schemas.WantListCardAvailabilityOut] = []
    available_now = 0
    partial = 0
    unavailable = 0
    for row in results:
        shops: list[schemas.WantListShopStockOut] = []
        for match in row["matches"]:
            stock = match["stock"]
            tenant = match["tenant"]
            shops.append(
                schemas.WantListShopStockOut(
                    shop=serializers.shop_out(tenant),
                    card=serializers.card_out(match["card"]),
                    stock_id=stock.id,
                    price=schemas.Money(amount_minor=stock.price_minor, currency=stock.currency),
                    quantity=stock.quantity,
                    available=max(0, stock.quantity - stock.reserved),
                    finish=stock.finish,
                    condition=stock.condition,
                    language=stock.language,
                )
            )
        min_price = None
        if row["min_price_minor"] is not None and row["min_price_currency"]:
            min_price = schemas.Money(amount_minor=row["min_price_minor"], currency=row["min_price_currency"])
        requested = row["requested_quantity"]
        total_available = row["total_available"]
        if total_available >= requested:
            available_now += 1
        elif total_available > 0:
            partial += 1
        else:
            unavailable += 1
        out_items.append(
            schemas.WantListCardAvailabilityOut(
                card=serializers.card_out(row["card"]),
                any_version=row["any_version"],
                requested_quantity=requested,
                total_available=total_available,
                shop_count=row["shop_count"],
                min_price=min_price,
                shops=shops,
            )
        )
    return schemas.WantListAvailabilityOut(
        items=out_items,
        summary={
            "total": len(out_items),
            "available_now": available_now,
            "partial": partial,
            "unavailable": unavailable,
        },
    )


@router.get("/shops/{slug}", response_model=schemas.ShopOut)
def get_shop(slug: str, db: Session = Depends(get_db)):
    tenant = get_tenant_by_slug(slug, db)
    return serializers.shop_out(tenant)


@router.get("/shops/{slug}/stock", response_model=schemas.StockListOut)
def list_stock(
    slug: str,
    query: str | None = Query(default=None, max_length=200),
    set_code: str | None = Query(default=None, max_length=20),
    rarity: str | None = Query(default=None, max_length=40),
    finish: str | None = Query(default=None, max_length=20),
    condition: str | None = Query(default=None, max_length=10),
    language: str | None = Query(default=None, max_length=10),
    colors: str | None = Query(default=None, max_length=20),
    cmc_min: float | None = Query(default=None, ge=0),
    cmc_max: float | None = Query(default=None, ge=0),
    type_line: str | None = Query(default=None, max_length=200),
    min_price_minor: int | None = Query(default=None, ge=0),
    max_price_minor: int | None = Query(default=None, ge=0),
    available_only: bool = Query(default=False),
    sort: str = Query(default="relevance", pattern="^(relevance|name|price_asc|price_desc|newest)$"),
    limit: int = Query(default=PUBLIC_PAGE_SIZE, ge=1, le=PUBLIC_MAX_PAGE_SIZE),
    cursor: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    tenant = get_tenant_by_slug(slug, db)
    on_shelf = and_(models.Stock.archived_at.is_(None), models.Stock.quantity > 0)

    stmt = (
        select(models.Stock, models.Card)
        .join(models.Card, models.Card.id == models.Stock.card_id)
        .where(
            models.Stock.tenant_id == tenant.id,
            models.Stock.is_online.is_(True),
            # Someone looking for a card also finds it sold out, to ask for a restock alert.
            or_(on_shelf, models.Stock.quantity == 0) if query and query.strip() else on_shelf,
        )
    )

    predicate = card_search_predicate(
        query,
        (models.Card.name, models.Card.set_name, models.Card.collector_number),
    )
    if predicate is not None:
        stmt = stmt.where(predicate)
    if set_code:
        stmt = stmt.where(func.lower(models.Card.set_code) == set_code.lower())
    if rarity:
        stmt = stmt.where(func.lower(models.Card.rarity) == rarity.lower())
    if finish:
        stmt = stmt.where(models.Stock.finish == finish)
    if condition:
        stmt = stmt.where(models.Stock.condition == condition)
    if language:
        stmt = stmt.where(models.Stock.language == language)
    if colors and any(part.strip() for part in colors.split(",")):
        stmt = stmt.where(_color_predicate(colors))
    if cmc_min is not None:
        stmt = stmt.where(models.Card.cmc >= cmc_min)
    if cmc_max is not None:
        stmt = stmt.where(models.Card.cmc <= cmc_max)
    if type_line:
        stmt = stmt.where(func.lower(models.Card.type_line).like(f"%{type_line.lower()}%"))
    if min_price_minor is not None:
        stmt = stmt.where(models.Stock.price_minor >= min_price_minor)
    if max_price_minor is not None:
        stmt = stmt.where(models.Stock.price_minor <= max_price_minor)
    if available_only:
        stmt = stmt.where(models.Stock.quantity > models.Stock.reserved)

    if sort == "price_asc":
        stmt = stmt.order_by(models.Stock.price_minor, models.Stock.id)
    elif sort == "price_desc":
        stmt = stmt.order_by(models.Stock.price_minor.desc(), models.Stock.id)
    elif sort == "newest":
        stmt = stmt.order_by(models.Stock.created_at.desc(), models.Stock.id)
    elif sort == "name" or sort == "relevance":  # pragma: no branch - enum rejects other values
        stmt = stmt.order_by(func.lower(models.Card.name), models.Stock.id)

    if cursor:
        data = _decode_cursor(cursor)
        try:
            last_id = uuid.UUID(str(data["i"]))
            if sort in ("name", "relevance"):
                name = str(data["n"]).lower()
                stmt = stmt.where(tuple_(func.lower(models.Card.name), models.Stock.id) > (name, last_id))
            elif sort == "price_asc":
                price = int(data["p"])
                stmt = stmt.where(tuple_(models.Stock.price_minor, models.Stock.id) > (price, last_id))
            elif sort == "price_desc":
                price = int(data["p"])
                stmt = stmt.where(
                    or_(
                        models.Stock.price_minor < price,
                        and_(models.Stock.price_minor == price, models.Stock.id > last_id),
                    )
                )
            elif sort == "newest":  # pragma: no branch - enum rejects other values
                created_at = datetime.fromisoformat(str(data["t"]))
                stmt = stmt.where(
                    or_(
                        models.Stock.created_at < created_at,
                        and_(models.Stock.created_at == created_at, models.Stock.id > last_id),
                    )
                )
        except (KeyError, TypeError, ValueError) as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid cursor") from exc

    rows = db.execute(stmt.limit(limit + 1)).all()
    has_more = len(rows) > limit
    rows = rows[:limit]

    items = [serializers.stock_item_out(stock, card) for stock, card in rows]
    next_cursor = None
    if has_more and rows:
        last_stock = rows[-1][0]
        if sort in ("name", "relevance"):
            next_cursor = _encode_cursor(n=rows[-1][1].name.lower(), i=str(last_stock.id))
        elif sort == "price_asc" or sort == "price_desc":
            next_cursor = _encode_cursor(p=last_stock.price_minor, i=str(last_stock.id))
        elif sort == "newest":
            next_cursor = _encode_cursor(t=last_stock.created_at.isoformat(), i=str(last_stock.id))
        else:  # pragma: no cover - enum rejects other values
            next_cursor = _encode_cursor(i=str(last_stock.id))

    return schemas.StockListOut(items=items, next_cursor=next_cursor)


@router.get("/shops/{slug}/stock/{stock_id}", response_model=schemas.StockItemOut)
def get_stock_item(slug: str, stock_id: uuid.UUID, db: Session = Depends(get_db)):
    tenant = get_tenant_by_slug(slug, db)
    stock = db.scalar(
        select(models.Stock).where(
            models.Stock.id == stock_id,
            models.Stock.tenant_id == tenant.id,
            models.Stock.is_online.is_(True),
            # Selling the last copy archives the row. Its page stays, to ask for a restock alert.
            or_(models.Stock.archived_at.is_(None), models.Stock.quantity == 0),
        )
    )
    if stock is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Stock item not found")
    return serializers.stock_item_out(stock)


@router.get("/shops/{slug}/facets", response_model=schemas.FacetsOut)
def stock_facets(slug: str, db: Session = Depends(get_db)):
    tenant = get_tenant_by_slug(slug, db)
    base = (
        select(models.Card, models.Stock)
        .join(models.Stock, models.Stock.card_id == models.Card.id)
        .where(
            models.Stock.tenant_id == tenant.id,
            models.Stock.archived_at.is_(None),
            models.Stock.is_online.is_(True),
            models.Stock.quantity > 0,
        )
        .subquery()
    )

    def group(column):
        rows = db.execute(
            select(column, func.count()).select_from(base).group_by(column).order_by(func.count().desc(), column.asc())
        ).all()
        return [{"value": value, "count": count} for value, count in rows if value]

    return {
        "sets": group(base.c.set_code),
        "rarities": group(base.c.rarity),
        "finishes": group(base.c.finish),
        "conditions": group(base.c.condition),
        "languages": group(base.c.language),
    }


@router.post(
    "/shops/{slug}/reservations",
    response_model=schemas.ReservationOut,
    status_code=status.HTTP_201_CREATED,
)
def create_reservation(
    slug: str,
    payload: schemas.ReservationCreate,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    customer: models.User | None = Depends(get_optional_customer),
    db: Session = Depends(get_db),
):
    ratelimit.enforce(
        request,
        scope="reservation-create",
        limit=settings.reservation_rate_limit,
        window_seconds=settings.reservation_rate_window_seconds,
    )
    tenant = get_tenant_by_slug(slug, db)
    reservation, access_token = reservation_service.create_reservation(
        db,
        tenant,
        payload,
        idempotency_key=idempotency_key,
        customer=customer,
    )
    return serializers.reservation_out(reservation, tenant, access_token=access_token)


def _reservation_or_403(
    db: Session,
    tenant: models.Tenant,
    reservation_id: uuid.UUID,
    token: str | None,
    *,
    include_deleted: bool = False,
) -> models.Reservation:
    stmt = select(models.Reservation).where(
        models.Reservation.id == reservation_id,
        models.Reservation.tenant_id == tenant.id,
    )
    if not include_deleted:
        stmt = stmt.where(models.Reservation.customer_deleted_at.is_(None))
    reservation = db.scalar(stmt)
    if reservation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reservation not found")
    if not token or reservation.access_token_hash != hash_guest_token(token):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid reservation token")
    return reservation


@router.get("/reservations/{reservation_id}", response_model=schemas.ReservationOut)
def get_reservation(
    reservation_id: uuid.UUID,
    shop_slug: str = Header(alias="X-Shop-Slug"),
    token: str | None = Header(default=None, alias="X-Reservation-Token"),
    db: Session = Depends(get_db),
):
    tenant = get_tenant_by_slug(shop_slug, db)
    reservation = _reservation_or_403(db, tenant, reservation_id, token)
    return serializers.reservation_out(reservation, tenant)


@router.post("/reservations/{reservation_id}/cancel", response_model=schemas.ReservationOut)
def cancel_reservation(
    reservation_id: uuid.UUID,
    payload: schemas.ReservationCancelIn,
    shop_slug: str = Header(alias="X-Shop-Slug"),
    token: str | None = Header(default=None, alias="X-Reservation-Token"),
    db: Session = Depends(get_db),
):
    tenant = get_tenant_by_slug(shop_slug, db)
    reservation = _reservation_or_403(db, tenant, reservation_id, token)
    reservation = reservation_service.cancel_reservation(
        db,
        reservation,
        actor_id=None,
        reason_code=payload.reason,
        note=payload.note,
    )
    return serializers.reservation_out(reservation, tenant)


@router.delete("/reservations/{reservation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_reservation(
    reservation_id: uuid.UUID,
    shop_slug: str = Header(alias="X-Shop-Slug"),
    token: str | None = Header(default=None, alias="X-Reservation-Token"),
    db: Session = Depends(get_db),
):
    tenant = get_tenant_by_slug(shop_slug, db)
    reservation = _reservation_or_403(db, tenant, reservation_id, token, include_deleted=True)
    reservation_service.delete_for_customer(db, reservation)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/shops/{slug}/reservations/{public_ref}", response_model=schemas.ReservationOut)
def get_reservation_by_ref(
    slug: str,
    public_ref: str,
    token: str | None = Header(default=None, alias="X-Reservation-Token"),
    db: Session = Depends(get_db),
):
    tenant = get_tenant_by_slug(slug, db)
    reservation = db.scalar(
        select(models.Reservation).where(
            models.Reservation.tenant_id == tenant.id,
            models.Reservation.public_ref == public_ref.upper(),
            models.Reservation.customer_deleted_at.is_(None),
        )
    )
    if reservation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reservation not found")
    if not token or reservation.access_token_hash != hash_guest_token(token):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid reservation token")
    return serializers.reservation_out(reservation, tenant)


@router.get("/health")
def health():
    return {"status": "ok", "time": datetime.now().isoformat()}


@router.post(
    "/shops/{slug}/restock-alerts",
    response_model=schemas.RestockAlertOut,
    status_code=status.HTTP_201_CREATED,
)
def subscribe_restock_alert(
    slug: str,
    payload: schemas.RestockAlertCreateIn,
    request: Request,
    customer: models.User | None = Depends(get_optional_customer),
    db: Session = Depends(get_db),
):
    ratelimit.enforce(
        request,
        scope="restock-alert",
        limit=settings.restock_alert_rate_limit,
        window_seconds=settings.restock_alert_rate_window_seconds,
    )
    tenant = get_tenant_by_slug(slug, db)
    card = db.get(models.Card, payload.card_id)
    if card is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Card not found")

    email = customer.email if customer is not None else str(payload.email).lower().strip()
    language = payload.language.lower()
    filters = (
        models.RestockAlert.tenant_id == tenant.id,
        func.lower(models.RestockAlert.email) == email,
        models.RestockAlert.card_id == card.id,
        models.RestockAlert.finish == payload.finish,
        models.RestockAlert.condition == payload.condition,
        models.RestockAlert.language == language,
    )
    existing = db.scalar(select(models.RestockAlert).where(*filters))
    if existing is not None:
        if customer is not None and existing.customer_id is None:
            existing.customer_id = customer.id
        # An alert is sent once. Asking again after that starts a new wait.
        existing.notified_at = None
        db.commit()
        db.refresh(existing)
        # Never disclose the management capability on repeat subscription.
        # New alerts receive a token; existing alerts are managed via the
        # account endpoint (signed-in) or the original unsubscribe link.
        return _restock_alert_out(existing, already_subscribed=True)

    manage_token = new_restock_manage_token()
    alert = models.RestockAlert(
        tenant_id=tenant.id,
        customer_id=customer.id if customer is not None else None,
        email=email,
        customer_name=payload.name.strip() if payload.name else None,
        card_id=card.id,
        finish=payload.finish,
        condition=payload.condition,
        language=language,
        manage_token_hash=hash_restock_manage_token(manage_token),
        manage_token_expires_at=datetime.now(UTC) + timedelta(days=180),
    )
    db.add(alert)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = db.scalar(select(models.RestockAlert).where(*filters))
        if existing is None:
            raise
        return _restock_alert_out(existing, already_subscribed=True)
    db.refresh(alert)
    audit.record(
        db,
        tenant_id=tenant.id,
        actor_id=customer.id if customer is not None else None,
        action="restock_alert.created",
        entity_type="restock_alert",
        entity_id=alert.id,
        summary="Created a restock alert",
        data={"card_id": str(card.id)},
    )
    db.commit()
    return _restock_alert_out(alert, manage_token=manage_token)


def _restock_alert_out(
    alert: models.RestockAlert,
    *,
    already_subscribed: bool = False,
    manage_token: str | None = None,
) -> schemas.RestockAlertOut:
    return serializers.restock_alert_out(
        alert,
        already_subscribed=already_subscribed,
        manage_token=manage_token,
    )


@router.post(
    "/shops/{slug}/restock-alerts/{alert_id}/unsubscribe",
    status_code=status.HTTP_204_NO_CONTENT,
)
def unsubscribe_restock_alert(
    slug: str,
    alert_id: uuid.UUID,
    request: Request,
    payload: schemas.RestockUnsubscribeIn | None = None,
    token: str | None = Query(default=None),
    header_token: str | None = Header(default=None, alias="X-Restock-Unsubscribe-Token"),
    db: Session = Depends(get_db),
):
    ratelimit.enforce(
        request,
        scope="restock-unsubscribe",
        limit=settings.restock_alert_rate_limit,
        window_seconds=settings.restock_alert_rate_window_seconds,
    )
    tenant = get_tenant_by_slug(slug, db)
    token = token or header_token
    if token is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provide a valid restock-alert unsubscribe token.",
        )
    alert = db.scalar(
        select(models.RestockAlert).where(
            models.RestockAlert.id == alert_id,
            models.RestockAlert.tenant_id == tenant.id,
        )
    )
    if not verify_restock_unsubscribe_token(
        tenant.id,
        alert_id,
        token,
        stored_hash=alert.manage_token_hash if alert is not None else None,
        expires_at=alert.manage_token_expires_at if alert is not None else None,
    ):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid unsubscribe token")
    # Always 204: whether or not the row existed, the caller is unsubscribed.
    if alert is not None:
        db.delete(alert)
        audit.record(
            db,
            tenant_id=tenant.id,
            actor_id=None,
            action="restock_alert.unsubscribed",
            entity_type="restock_alert",
            entity_id=alert.id,
            summary="Unsubscribed a restock alert",
        )
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


_UNSUBSCRIBE_STYLE = """
body { margin: 0; min-height: 100vh; display: grid; place-items: center;
       background: #f5f0e6; color: #1b211d;
       font: 16px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
main { width: min(440px, calc(100vw - 48px)); background: #fffdf8;
       border: 1px solid #ddd4c5; border-radius: 20px; padding: 28px; }
h1 { font-size: 22px; margin: 0 0 10px; }
p { color: #626a63; margin: 0 0 20px; }
button { width: 100%; min-height: 48px; border: 0; border-radius: 999px;
         background: #1e6a57; color: #fff; font-size: 15px; font-weight: 700;
         cursor: pointer; }
.note { margin-top: 18px; font-size: 12px; color: #626a63; }
"""


def _unsubscribe_page(
    title: str,
    message: str,
    *,
    action_url: str | None = None,
    status_code: int = 200,
) -> HTMLResponse:
    action = ""
    if action_url:
        action = (
            f'<form method="post" action="{html.escape(action_url, quote=True)}">'
            '<button type="submit">Unsubscribe</button></form>'
        )
    body = f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>{html.escape(title)} · Card Tracker</title>
  <style>{_UNSUBSCRIBE_STYLE}</style>
</head>
<body>
  <main>
    <h1>{html.escape(title)}</h1>
    <p>{html.escape(message)}</p>
    {action}
    <p class="note">This page does not change your other alerts or reservations.</p>
  </main>
</body>
</html>"""
    return HTMLResponse(
        content=body,
        status_code=status_code,
        headers={
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
            "X-Robots-Tag": "noindex",
            "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'",
        },
    )


@router.get(
    "/shops/{slug}/restock-alerts/{alert_id}/unsubscribe",
    response_class=HTMLResponse,
)
def restock_unsubscribe_page(
    slug: str,
    alert_id: uuid.UUID,
    request: Request,
    token: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    tenant = get_tenant_by_slug(slug, db)
    alert = db.scalar(
        select(models.RestockAlert).where(
            models.RestockAlert.id == alert_id,
            models.RestockAlert.tenant_id == tenant.id,
        )
    )
    if not verify_restock_unsubscribe_token(
        tenant.id,
        alert_id,
        token,
        stored_hash=alert.manage_token_hash if alert is not None else None,
        expires_at=alert.manage_token_expires_at if alert is not None else None,
    ):
        return _unsubscribe_page(
            "Invalid link",
            "This unsubscribe link is invalid. Ask the shop to remove the alert instead.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if alert is None:
        return _unsubscribe_page(
            "Already unsubscribed",
            f"You are no longer on the restock list at {tenant.name}.",
        )
    root_path = str(request.scope.get("root_path", "")).rstrip("/")
    action_url = f"{root_path}{request.url.path}/one-click?token={token}"
    return _unsubscribe_page(
        "Unsubscribe from restock alerts",
        f"Stop sending restock alerts for this card from {tenant.name}?",
        action_url=action_url,
    )


@router.post(
    "/shops/{slug}/restock-alerts/{alert_id}/unsubscribe/one-click",
    response_class=HTMLResponse,
)
def restock_unsubscribe_one_click(
    slug: str,
    alert_id: uuid.UUID,
    token: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    """RFC 8058 one-click target used by the List-Unsubscribe header."""
    tenant = get_tenant_by_slug(slug, db)
    alert = db.scalar(
        select(models.RestockAlert).where(
            models.RestockAlert.id == alert_id,
            models.RestockAlert.tenant_id == tenant.id,
        )
    )
    if not verify_restock_unsubscribe_token(
        tenant.id,
        alert_id,
        token,
        stored_hash=alert.manage_token_hash if alert is not None else None,
        expires_at=alert.manage_token_expires_at if alert is not None else None,
    ):
        return _unsubscribe_page(
            "Invalid link",
            "This unsubscribe link is invalid. Ask the shop to remove the alert instead.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if alert is not None:
        db.delete(alert)
        audit.record(
            db,
            tenant_id=tenant.id,
            actor_id=None,
            action="restock_alert.unsubscribed",
            entity_type="restock_alert",
            entity_id=alert.id,
            summary="Unsubscribed a restock alert",
        )
        db.commit()
    return _unsubscribe_page(
        "Unsubscribed",
        f"You will not receive any more restock alerts for this card from {tenant.name}.",
    )


@router.post(
    "/shops/{slug}/card-requests",
    response_model=schemas.CardRequestOut,
    status_code=status.HTTP_201_CREATED,
)
def create_card_request(
    slug: str,
    payload: schemas.CardRequestCreateIn,
    request: Request,
    customer: models.User | None = Depends(get_optional_customer),
    db: Session = Depends(get_db),
):
    ratelimit.enforce(
        request,
        scope="card-request",
        limit=settings.card_request_rate_limit,
        window_seconds=settings.card_request_rate_window_seconds,
    )
    tenant = get_tenant_by_slug(slug, db)
    row, access_token = card_request_service.create(db, tenant, payload, customer=customer)
    return serializers.card_request_out(row, tenant, access_token=access_token)


@router.get("/card-requests/{request_id}", response_model=schemas.CardRequestOut)
def get_card_request(
    request_id: uuid.UUID,
    shop_slug: str = Header(alias="X-Shop-Slug"),
    token: str | None = Header(default=None, alias="X-Card-Request-Token"),
    db: Session = Depends(get_db),
):
    tenant = get_tenant_by_slug(shop_slug, db)
    row = card_request_service.get_authorized(db, tenant, request_id, token)
    return serializers.card_request_out(row, tenant)


@router.post("/card-requests/{request_id}/accept", response_model=schemas.CardRequestOut)
def accept_card_request(
    request_id: uuid.UUID,
    shop_slug: str = Header(alias="X-Shop-Slug"),
    token: str | None = Header(default=None, alias="X-Card-Request-Token"),
    db: Session = Depends(get_db),
):
    tenant = get_tenant_by_slug(shop_slug, db)
    row = card_request_service.get_authorized(db, tenant, request_id, token)
    row = card_request_service.accept(db, tenant, row)
    return serializers.card_request_out(row, tenant)


@router.post("/card-requests/{request_id}/cancel", response_model=schemas.CardRequestOut)
def cancel_card_request(
    request_id: uuid.UUID,
    shop_slug: str = Header(alias="X-Shop-Slug"),
    token: str | None = Header(default=None, alias="X-Card-Request-Token"),
    db: Session = Depends(get_db),
):
    tenant = get_tenant_by_slug(shop_slug, db)
    row = card_request_service.get_authorized(db, tenant, request_id, token)
    row = card_request_service.cancel(db, tenant, row)
    return serializers.card_request_out(row, tenant)
