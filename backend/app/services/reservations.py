"""Reservation engine: holds, releases, sales, and expiry."""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta

from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models, schemas
from app.constants import (
    CANCELLATION_REASON_LABELS,
    REQUEST_ANSWER_DAYS,
    REQUEST_REMINDER_HOURS,
    RESERVATION_ACTIVE_STATUSES,
    RESERVATION_CANCELLED,
    RESERVATION_COMPLETED,
    RESERVATION_CREATED,
    RESERVATION_EXPIRED,
    RESERVATION_REMINDER,
    RESERVATION_TERMINAL_STATUSES,
    RESERVATION_TIMED_STATUSES,
    RESERVATION_UPDATED,
)
from app.db import set_tenant_context
from app.security import (
    derive_guest_token,
    hash_guest_token,
    new_guest_token,
    new_public_ref,
    normalize_email,
)
from app.services import notifications
from app.services.opening_hours import hold_end

logger = logging.getLogger(__name__)


class ReservationError(Exception):
    def __init__(
        self,
        code: str,
        message: str,
        status_code: int = 400,
        details: dict | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.details = details or {}


def _request_hash(payload: schemas.ReservationCreate, customer_id: uuid.UUID | None) -> str:
    import hashlib
    import json

    raw = payload.model_dump(mode="json")
    raw["_customer_id"] = str(customer_id) if customer_id else None
    return hashlib.sha256(json.dumps(raw, sort_keys=True).encode("utf-8")).hexdigest()


def _lock_stocks(db: Session, tenant_id: uuid.UUID, stock_ids: set[uuid.UUID]) -> dict[uuid.UUID, models.Stock]:
    if not stock_ids:
        return {}
    stmt = (
        select(models.Stock)
        .where(
            models.Stock.tenant_id == tenant_id,
            models.Stock.id.in_(stock_ids),
        )
        .order_by(models.Stock.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    return {stock.id: stock for stock in db.scalars(stmt).all()}


def _movement(
    *,
    tenant_id: uuid.UUID,
    stock: models.Stock,
    kind: str,
    on_hand_delta: int = 0,
    reserved_delta: int = 0,
    reservation_id: uuid.UUID | None = None,
    line_id: uuid.UUID | None = None,
    actor_id: uuid.UUID | None = None,
    reason: str | None = None,
) -> models.StockMovement:
    return models.StockMovement(
        tenant_id=tenant_id,
        stock_id=stock.id,
        reservation_id=reservation_id,
        line_id=line_id,
        kind=kind,
        on_hand_delta=on_hand_delta,
        reserved_delta=reserved_delta,
        on_hand_after=stock.quantity,
        reserved_after=stock.reserved,
        actor_id=actor_id,
        reason=reason,
    )


def create_reservation(
    db: Session,
    tenant: models.Tenant,
    payload: schemas.ReservationCreate,
    idempotency_key: str | None = None,
    customer: models.User | None = None,
) -> tuple[models.Reservation, str | None]:
    customer_id = customer.id if customer is not None else None
    request_hash = _request_hash(payload, customer_id)
    now = models.utcnow()

    if idempotency_key:
        # Expired keys are never reused; prune them while the tenant context is
        # active so the table does not grow without bound.
        db.execute(
            delete(models.IdempotencyKey).where(
                models.IdempotencyKey.tenant_id == tenant.id,
                models.IdempotencyKey.expires_at < now,
            )
        )
        existing = db.get(models.IdempotencyKey, idempotency_key)
        if existing is not None:
            if existing.tenant_id != tenant.id or existing.request_hash != request_hash:
                raise ReservationError(
                    "idempotency_conflict",
                    "This idempotency key was already used with different data.",
                    status_code=409,
                )
            reservation = db.get(models.Reservation, uuid.UUID(existing.response["reservation_id"]))
            if reservation is None:
                raise ReservationError("not_found", "Reservation not found.", status_code=404)
            token = existing.response.get("access_token") or derive_guest_token(idempotency_key)
            return reservation, token

    quantities: dict[uuid.UUID, int] = {}
    for item in payload.items:
        quantities[item.stock_id] = quantities.get(item.stock_id, 0) + item.quantity

    access_token = derive_guest_token(idempotency_key) if idempotency_key else new_guest_token()

    try:
        stocks = _lock_stocks(db, tenant.id, set(quantities))

        missing = [
            str(stock_id)
            for stock_id in quantities
            if stock_id not in stocks or stocks[stock_id].archived_at is not None
        ]
        if missing:
            raise ReservationError(
                "stock_not_found",
                "Some cards are no longer in this shop.",
                status_code=404,
                details={"stock_ids": missing},
            )

        conflicts: list[dict] = []
        for stock_id, requested in quantities.items():
            stock = stocks[stock_id]
            if not stock.is_online:
                conflicts.append(
                    {"stock_id": str(stock_id), "requested": requested, "available": 0, "reason": "offline"}
                )
                continue
            if stock.currency != tenant.currency:
                raise ReservationError(
                    "currency_mismatch",
                    "This shop has an inconsistent currency configuration.",
                    status_code=500,
                )
            available = stock.quantity - stock.reserved
            # v1 has no automatic customer backorders. The owner-facing
            # backorder flag is reserved for a later release and must not allow
            # reserved to exceed on-hand stock yet.
            if requested > available:
                conflicts.append({"stock_id": str(stock_id), "requested": requested, "available": max(0, available)})

        if conflicts:
            raise ReservationError(
                "stock_changed",
                "Some cards are no longer available in the requested quantity.",
                status_code=409,
                details={"lines": conflicts},
            )

        public_ref = _unique_public_ref(db, tenant.id)

        reservation = models.Reservation(
            tenant_id=tenant.id,
            public_ref=public_ref,
            customer_id=customer_id,
            customer_name=payload.customer.name.strip(),
            email=normalize_email(customer.email)
            if customer is not None
            else normalize_email(str(payload.customer.email)),
            phone=payload.customer.phone.strip(),
            note=payload.note.strip(),
            status="REQUESTED",
            total_minor=0,
            currency=tenant.currency,
            source="app",
            access_token_hash=hash_guest_token(access_token),
        )
        db.add(reservation)
        db.flush()

        total = 0
        for stock_id, requested in quantities.items():
            stock = stocks[stock_id]
            card = db.get(models.Card, stock.card_id)
            if card is None:
                raise ReservationError("card_not_found", "Card catalog entry is missing.", status_code=500)

            line = models.ReservationLine(
                tenant_id=tenant.id,
                reservation_id=reservation.id,
                stock_id=stock.id,
                card_id=card.id,
                name=card.name,
                set_code=card.set_code,
                collector_number=card.collector_number,
                finish=stock.finish,
                condition=stock.condition,
                language=stock.language,
                quantity=requested,
                unit_price_minor=stock.price_minor,
                currency=stock.currency,
            )
            db.add(line)
            db.flush()

            total += stock.price_minor * requested
            stock.reserved += requested
            db.add(
                _movement(
                    tenant_id=tenant.id,
                    stock=stock,
                    kind="RESERVE",
                    reserved_delta=requested,
                    reservation_id=reservation.id,
                    line_id=line.id,
                    reason="reservation created",
                )
            )

        reservation.total_minor = total
        reservation.updated_at = now

        notifications.enqueue_staff(
            db,
            tenant.id,
            RESERVATION_CREATED,
            {
                "reservation_id": str(reservation.id),
                "public_ref": reservation.public_ref,
                "customer_name": reservation.customer_name,
                "line_count": len(quantities),
                "total_minor": reservation.total_minor,
                "currency": reservation.currency,
            },
        )

        if idempotency_key:
            db.add(
                models.IdempotencyKey(
                    key=idempotency_key,
                    tenant_id=tenant.id,
                    endpoint="POST /v1/shops/{slug}/reservations",
                    request_hash=request_hash,
                    status=201,
                    # The token is derived from the key on replay, so new
                    # idempotency rows never store a usable guest credential.
                    response={"reservation_id": str(reservation.id)},
                    expires_at=now + timedelta(hours=24),
                )
            )

        db.commit()
        db.refresh(reservation)
        return reservation, access_token

    except IntegrityError as exc:
        db.rollback()
        if idempotency_key:
            existing = db.get(models.IdempotencyKey, idempotency_key)
            if existing is not None and existing.request_hash == request_hash:
                reservation = db.get(models.Reservation, uuid.UUID(existing.response["reservation_id"]))
                if reservation is not None:
                    return reservation, existing.response.get("access_token") or derive_guest_token(idempotency_key)
        raise ReservationError("conflict", "The reservation could not be created.", status_code=409) from exc
    except Exception:
        db.rollback()
        raise


def _unique_public_ref(db: Session, tenant_id: uuid.UUID) -> str:
    for _ in range(10):
        ref = new_public_ref()
        exists = db.scalar(
            select(models.Reservation.id).where(
                models.Reservation.tenant_id == tenant_id,
                models.Reservation.public_ref == ref,
            )
        )
        if exists is None:
            return ref
    raise ReservationError("ref_generation_failed", "Could not allocate a reservation reference.", status_code=500)


def unique_public_ref(db: Session, tenant_id: uuid.UUID) -> str:
    return _unique_public_ref(db, tenant_id)


def create_staff_hold(
    db: Session,
    tenant: models.Tenant,
    *,
    stock: models.Stock,
    quantity: int,
    customer_name: str,
    email: str,
    phone: str,
    note: str = "",
    source: str = "staff",
    customer_id: uuid.UUID | None = None,
) -> tuple[models.Reservation, str]:
    """Create a confirmed hold for a walk-in or special-order customer.

    Does not commit: the caller may still need to update a request row, and
    both changes should land together.
    """
    now = models.utcnow()
    locked = db.scalar(
        select(models.Stock)
        .where(
            models.Stock.id == stock.id,
            models.Stock.tenant_id == tenant.id,
            models.Stock.archived_at.is_(None),
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if locked is None:
        raise ReservationError("stock_not_found", "That stock row no longer exists.", 404)

    available = locked.quantity - locked.reserved
    if quantity > available:
        raise ReservationError(
            "stock_changed",
            f"Only {max(0, available)} available.",
            409,
            details={"stock_id": str(locked.id), "requested": quantity, "available": max(0, available)},
        )

    token = new_guest_token()
    reservation = models.Reservation(
        tenant_id=tenant.id,
        public_ref=_unique_public_ref(db, tenant.id),
        customer_id=customer_id,
        customer_name=customer_name.strip(),
        email=normalize_email(email),
        phone=phone.strip(),
        note=note.strip(),
        status="CONFIRMED",
        total_minor=locked.price_minor * quantity,
        currency=tenant.currency,
        expires_at=hold_end(tenant, now),
        source=source,
        access_token_hash=hash_guest_token(token),
    )
    db.add(reservation)
    db.flush()

    line = models.ReservationLine(
        tenant_id=tenant.id,
        reservation_id=reservation.id,
        stock_id=locked.id,
        card_id=locked.card_id,
        name=locked.card.name,
        set_code=locked.card.set_code,
        collector_number=locked.card.collector_number,
        finish=locked.finish,
        condition=locked.condition,
        language=locked.language,
        quantity=quantity,
        unit_price_minor=locked.price_minor,
        currency=locked.currency,
    )
    db.add(line)
    db.flush()

    locked.reserved += quantity
    locked.updated_at = now
    db.add(
        _movement(
            tenant_id=tenant.id,
            stock=locked,
            kind="RESERVE",
            reserved_delta=quantity,
            reservation_id=reservation.id,
            line_id=line.id,
            reason="staff hold",
        )
    )
    db.flush()
    return reservation, token


def get_reservation(db: Session, tenant_id: uuid.UUID, reservation_id: uuid.UUID) -> models.Reservation:
    reservation = db.scalar(
        select(models.Reservation).where(
            models.Reservation.id == reservation_id,
            models.Reservation.tenant_id == tenant_id,
        )
    )
    if reservation is None:
        raise ReservationError("not_found", "Reservation not found.", status_code=404)
    return reservation


def _update_total(reservation: models.Reservation) -> None:
    """Count only the copies still on the hold, or all of them once none are left."""
    kept = sum(line.unit_price_minor * (line.quantity - line.cancelled_quantity) for line in reservation.lines)
    asked = sum(line.unit_price_minor * line.quantity for line in reservation.lines)
    anything_left = any(line.quantity > line.cancelled_quantity for line in reservation.lines)
    reservation.total_minor = kept if anything_left else asked


def _reason_text(reason: str | None, reason_code: str | None, note: str | None) -> str | None:
    """Build the human-readable reason stored on the reservation and notices."""
    label = CANCELLATION_REASON_LABELS.get(reason_code or "", reason_code) if reason_code else None
    parts = [part.strip() for part in (label or reason, note) if part and part.strip()]
    return " — ".join(parts) if parts else None


def _release(
    db: Session,
    reservation: models.Reservation,
    *,
    new_status: str,
    reason: str | None,
    actor_id: uuid.UUID | None,
    cancel_source: str | None = None,
    reason_code: str | None = None,
    note: str | None = None,
) -> None:
    if reservation.status in RESERVATION_TERMINAL_STATUSES:
        raise ReservationError("invalid_state", "This reservation is already closed.", status_code=409)

    stocks = _lock_stocks(
        db,
        reservation.tenant_id,
        {line.stock_id for line in reservation.lines if line.stock_id is not None},
    )
    released: list[dict] = []
    for line in reservation.lines:
        remaining = line.remaining
        if remaining <= 0:
            continue
        if line.stock_id is None:
            raise ReservationError(
                "stock_inconsistency",
                "Reserved stock is missing for an open reservation.",
                status_code=500,
            )
        stock = stocks[line.stock_id]
        if stock.reserved < remaining:
            raise ReservationError(
                "stock_inconsistency",
                "Reserved stock is lower than the reservation expects.",
                status_code=500,
            )
        stock.reserved -= remaining
        line.cancelled_quantity += remaining
        released.append({"name": line.name, "quantity": remaining})
        db.add(
            _movement(
                tenant_id=reservation.tenant_id,
                stock=stock,
                kind="RELEASE",
                reserved_delta=-remaining,
                reservation_id=reservation.id,
                line_id=line.id,
                actor_id=actor_id,
                reason=_reason_text(reason, reason_code, note),
            )
        )

    _update_total(reservation)
    now = models.utcnow()
    sold_any = any(line.completed_quantity > 0 for line in reservation.lines)
    if sold_any:
        # A partly-fulfilled reservation stays a completed sale even when the
        # customer or expiry job releases the rest.
        reservation.status = "COMPLETED"
        reservation.completed_at = now
    else:
        reservation.status = new_status
        # Expiry is a system state, not a customer cancellation.
        if new_status != "EXPIRED":
            reservation.cancelled_at = now
    reservation.updated_at = now
    source = cancel_source or ("SYSTEM" if new_status == "EXPIRED" else "STAFF" if actor_id else "CUSTOMER")
    display_reason = _reason_text(reason, reason_code, note)
    reservation.cancel_source = source
    reservation.cancel_reason_code = reason_code
    reservation.cancel_note = note or None
    if display_reason:
        reservation.cancel_reason = display_reason

    # The shop never confirmed, so this was a request and not yet a hold.
    unanswered = new_status == "EXPIRED" and reservation.confirmed_at is None and reservation.expires_at is None
    kind = RESERVATION_COMPLETED if sold_any else f"RESERVATION_{new_status}"
    if reservation.customer_id is not None:
        notifications.enqueue(
            db,
            reservation.tenant_id,
            kind,
            {
                "reservation_id": str(reservation.id),
                "public_ref": reservation.public_ref,
                "status": reservation.status,
                "reason": display_reason,
                "unanswered": unanswered,
                # The rest was collected, so say which cards were not.
                "taken_off": released if sold_any else [],
            },
            user_id=reservation.customer_id,
            push=True,
        )

    if actor_id is None:
        staff_kind = RESERVATION_EXPIRED if new_status == "EXPIRED" else RESERVATION_CANCELLED
        notifications.enqueue_staff(
            db,
            reservation.tenant_id,
            staff_kind,
            {
                "reservation_id": str(reservation.id),
                "public_ref": reservation.public_ref,
                "customer_name": reservation.customer_name,
                "status": reservation.status,
                "reason": display_reason,
                "unanswered": unanswered,
            },
        )

    # Releasing a hold can make a sold-out variant available again. The alert
    # query is a no-op when nobody is waiting, and locks the rows so parallel
    # releases cannot double-send the same alert.
    from app.services import restock

    tenant = db.get(models.Tenant, reservation.tenant_id)
    if tenant is not None:
        for stock in stocks.values():
            restock.notify_waiting(db, tenant, stock, new_arrival=False)


def cancel_reservation(
    db: Session,
    reservation: models.Reservation,
    *,
    reason: str | None = None,
    actor_id: uuid.UUID | None = None,
    reason_code: str | None = None,
    note: str | None = None,
) -> models.Reservation:
    locked = db.scalar(
        select(models.Reservation)
        .where(
            models.Reservation.id == reservation.id,
            models.Reservation.tenant_id == reservation.tenant_id,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if locked is None:
        raise ReservationError("not_found", "Reservation not found.", status_code=404)

    source = "STAFF" if actor_id is not None else "CUSTOMER"
    if source == "CUSTOMER":
        tenant = db.get(models.Tenant, locked.tenant_id)
        assert tenant is not None
        allow_after_confirm = bool(tenant.settings and tenant.settings.allow_customer_cancel_after_confirm)
        allowed = locked.status == "REQUESTED" or (allow_after_confirm and locked.status in RESERVATION_ACTIVE_STATUSES)
        if not allowed:
            raise ReservationError(
                "invalid_state",
                "The shop has seen this order. Contact the shop to cancel it.",
                status_code=409,
            )

    try:
        _release(
            db,
            locked,
            new_status="CANCELLED",
            reason=reason,
            actor_id=actor_id,
            cancel_source=source,
            reason_code=reason_code,
            note=note,
        )
        db.commit()
        db.refresh(locked)
        return locked
    except Exception:
        db.rollback()
        raise


def delete_for_customer(
    db: Session,
    reservation: models.Reservation,
    *,
    commit: bool = True,
) -> models.Reservation:
    """Hide a finished hold from its customer without deleting shop history.

    ``commit=False`` lets the account endpoint add its audit row in the same
    transaction. Repeat deletes are idempotent.
    """
    if reservation.status not in RESERVATION_TERMINAL_STATUSES:
        raise ReservationError(
            "invalid_state",
            "Only completed, cancelled, or expired holds can be deleted.",
            status_code=409,
        )
    if reservation.customer_deleted_at is None:
        reservation.customer_deleted_at = models.utcnow()
        db.add(reservation)
        if commit:
            db.commit()
    return reservation


def complete_reservation(
    db: Session,
    reservation: models.Reservation,
    *,
    line_quantities: list[schemas.CompleteLineIn] | None = None,
    actor_id: uuid.UUID | None = None,
) -> models.Reservation:
    locked = db.scalar(
        select(models.Reservation)
        .where(
            models.Reservation.id == reservation.id,
            models.Reservation.tenant_id == reservation.tenant_id,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if locked is None:
        raise ReservationError("not_found", "Reservation not found.", status_code=404)
    if locked.status not in RESERVATION_ACTIVE_STATUSES:
        raise ReservationError("invalid_state", "Only active reservations can be completed.", status_code=409)

    requested: dict[uuid.UUID, schemas.CompleteLineIn] = {}
    for submitted in line_quantities or []:
        if submitted.line_id in requested:
            raise ReservationError("duplicate_line", "A line was submitted twice.", status_code=400)
        requested[submitted.line_id] = submitted

    line_by_id = {row.id: row for row in locked.lines}
    unknown = set(requested) - set(line_by_id)
    if unknown:
        raise ReservationError("unknown_line", "A line does not belong to this reservation.", status_code=400)

    plan: list[tuple[models.ReservationLine, int, int]] = []
    for res_line in locked.lines:
        remaining = res_line.remaining
        if remaining <= 0:
            continue
        if res_line.id in requested:
            item = requested[res_line.id]
            complete_q = item.complete_quantity
            cancel_q = item.cancel_quantity
            if complete_q + cancel_q > remaining:
                raise ReservationError(
                    "quantity_exceeds_remaining",
                    "Completed plus cancelled quantity exceeds the reserved quantity.",
                    status_code=400,
                )
        else:
            complete_q = remaining
            cancel_q = 0
        if complete_q or cancel_q:
            plan.append((res_line, complete_q, cancel_q))

    if not plan:
        raise ReservationError("nothing_to_do", "No quantities were supplied.", status_code=400)

    stocks = _lock_stocks(
        db,
        locked.tenant_id,
        {res_line.stock_id for res_line, _, _ in plan if res_line.stock_id is not None},
    )
    now = models.utcnow()
    released_stocks: list[models.Stock] = []

    try:
        for res_line, complete_q, cancel_q in plan:
            if res_line.stock_id is None:
                raise ReservationError(
                    "stock_inconsistency",
                    f"Stock is missing for '{res_line.name}'.",
                    status_code=500,
                )
            stock = stocks[res_line.stock_id]

            if complete_q:
                if stock.quantity < complete_q or stock.reserved < complete_q:
                    raise ReservationError(
                        "stock_inconsistency",
                        f"Not enough stock to complete '{res_line.name}'.",
                        status_code=409,
                    )
                stock.quantity -= complete_q
                stock.reserved -= complete_q
                res_line.completed_quantity += complete_q
                db.add(
                    _movement(
                        tenant_id=locked.tenant_id,
                        stock=stock,
                        kind="SELL",
                        on_hand_delta=-complete_q,
                        reserved_delta=-complete_q,
                        reservation_id=locked.id,
                        line_id=res_line.id,
                        actor_id=actor_id,
                        reason="reservation completed",
                    )
                )

            if cancel_q:
                if stock.reserved < cancel_q:
                    raise ReservationError(
                        "stock_inconsistency",
                        f"Not enough reserved stock to release '{res_line.name}'.",
                        status_code=409,
                    )
                stock.reserved -= cancel_q
                res_line.cancelled_quantity += cancel_q
                released_stocks.append(stock)
                db.add(
                    _movement(
                        tenant_id=locked.tenant_id,
                        stock=stock,
                        kind="RELEASE",
                        reserved_delta=-cancel_q,
                        reservation_id=locked.id,
                        line_id=res_line.id,
                        actor_id=actor_id,
                        reason="line cancelled",
                    )
                )

        # Selling the last copy removes the row from the active inventory and
        # the customer app. Archiving keeps the sale/reservation history intact.
        from app.services import stock_archive

        for stock in stocks.values():
            stock_archive.archive_if_empty(stock)

        _update_total(locked)
        resolved = all(line.completed_quantity + line.cancelled_quantity == line.quantity for line in locked.lines)
        sold_any = False
        if resolved:
            sold_any = any(line.completed_quantity > 0 for line in locked.lines)
            locked.status = "COMPLETED" if sold_any else "CANCELLED"
            locked.completed_at = now if sold_any else None
            locked.cancelled_at = None if sold_any else now
        locked.updated_at = now

        kind = (RESERVATION_COMPLETED if sold_any else RESERVATION_CANCELLED) if resolved else RESERVATION_UPDATED
        if locked.customer_id is not None:
            notifications.enqueue(
                db,
                locked.tenant_id,
                kind,
                {
                    "reservation_id": str(locked.id),
                    "public_ref": locked.public_ref,
                    "status": locked.status,
                    "taken_off": [
                        {"name": res_line.name, "quantity": cancel_q} for res_line, _, cancel_q in plan if cancel_q
                    ],
                },
                user_id=locked.customer_id,
                push=resolved or bool(released_stocks),
            )

        if released_stocks:
            from app.services import restock

            tenant = db.get(models.Tenant, locked.tenant_id)
            if tenant is not None:
                for stock in released_stocks:
                    restock.notify_waiting(db, tenant, stock, new_arrival=False)

        db.commit()
        db.refresh(locked)
        return locked

    except Exception:
        db.rollback()
        raise


def expire_due_reservations(db: Session, now: datetime | None = None) -> int:
    now = now or models.utcnow()
    # The worker normally gets a fresh session; expiring here also makes the
    # function safe to call from long-lived sessions and tests.
    db.expire_all()

    tenants = list(db.scalars(select(models.Tenant)).all())
    expired = 0
    for tenant in tenants:
        # RLS is transaction-scoped, so the worker must enter each tenant
        # context before touching tenant-owned tables.
        set_tenant_context(db, tenant.id)
        due = (
            models.Reservation.tenant_id == tenant.id,
            or_(
                and_(
                    models.Reservation.status.in_(RESERVATION_TIMED_STATUSES),
                    models.Reservation.expires_at <= now,
                ),
                # A request has no end time, but the shop cannot leave it forever.
                and_(
                    models.Reservation.status == "REQUESTED",
                    models.Reservation.created_at <= now - timedelta(days=REQUEST_ANSWER_DAYS),
                ),
            ),
        )
        due_ids = db.scalars(select(models.Reservation.id).where(*due).order_by(models.Reservation.created_at)).all()
        for reservation_id in due_ids:
            # Each hold is locked, checked again and saved on its own, so one
            # damaged hold cannot keep the others' cards reserved.
            try:
                reservation = db.scalar(
                    select(models.Reservation)
                    .where(models.Reservation.id == reservation_id, *due)
                    .with_for_update(of=models.Reservation, skip_locked=True)
                    .execution_options(populate_existing=True)
                )
                if reservation is None:
                    continue
                reason = "hold expired"
                if reservation.status == "REQUESTED":
                    reason = "not confirmed in time"
                    # Requests from before the hold time started on confirmation have one.
                    reservation.expires_at = None
                _release(db, reservation, new_status="EXPIRED", reason=reason, actor_id=None)
                db.commit()
                expired += 1
            except Exception:
                db.rollback()
                logger.exception("Could not expire reservation %s", reservation_id)
    return expired


def confirm_by(reservation: models.Reservation) -> datetime | None:
    """When a waiting request is released, or None once it is answered."""
    if reservation.status != "REQUESTED":
        return None
    return reservation.created_at + timedelta(days=REQUEST_ANSWER_DAYS)


def remind_about_waiting_requests(db: Session, now: datetime | None = None) -> int:
    """Remind each shop once a day about requests nobody has answered.

    One message covers every waiting request. Returns the number of shops reminded.
    """
    now = now or models.utcnow()
    day_ago = now - timedelta(hours=REQUEST_REMINDER_HOURS)
    reminded = 0
    for tenant_id in db.scalars(select(models.Tenant.id)).all():
        set_tenant_context(db, tenant_id)
        waiting = (models.Reservation.tenant_id == tenant_id, models.Reservation.status == "REQUESTED")
        # Locking the oldest request makes a second worker wait and then find this reminder.
        oldest = db.scalar(
            select(models.Reservation)
            .where(*waiting, models.Reservation.created_at <= day_ago)
            .order_by(models.Reservation.created_at, models.Reservation.id)
            .limit(1)
            .with_for_update(of=models.Reservation)
        )
        already = oldest and db.scalar(
            select(models.Notification.id)
            .where(
                models.Notification.tenant_id == tenant_id,
                models.Notification.kind == RESERVATION_REMINDER,
                models.Notification.created_at > day_ago,
            )
            .limit(1)
        )
        if oldest and not already:
            notifications.enqueue_staff(
                db,
                tenant_id,
                RESERVATION_REMINDER,
                {
                    "count": db.scalar(select(func.count()).select_from(models.Reservation).where(*waiting)),
                    "public_ref": oldest.public_ref,
                    "customer_name": oldest.customer_name,
                },
            )
            reminded += 1
        db.commit()
    return reminded


def recompute_reserved(db: Session, tenant_id: uuid.UUID) -> list[dict]:
    """Return stocks where the stored reserved count differs from the ledger."""

    active = (
        select(
            models.ReservationLine.stock_id,
            func.sum(
                models.ReservationLine.quantity
                - models.ReservationLine.completed_quantity
                - models.ReservationLine.cancelled_quantity
            ).label("active"),
        )
        .join(models.Reservation, models.Reservation.id == models.ReservationLine.reservation_id)
        .where(
            models.Reservation.tenant_id == tenant_id,
            models.Reservation.status.in_(RESERVATION_ACTIVE_STATUSES),
        )
        .group_by(models.ReservationLine.stock_id)
        .subquery()
    )

    mismatches: list[dict] = []
    stocks = db.scalars(select(models.Stock).where(models.Stock.tenant_id == tenant_id)).all()
    for stock in stocks:
        expected = db.scalar(select(active.c.active).where(active.c.stock_id == stock.id)) or 0
        expected = int(expected)
        if stock.reserved != expected:
            mismatch = {"stock_id": str(stock.id), "stored": stock.reserved, "expected": expected}
            if expected > stock.quantity:
                # Never write a value that violates reserved <= quantity. A
                # negative quantity or a lost delete needs manual inspection.
                mismatches.append({**mismatch, "action": "skipped_over_reserved"})
                continue
            mismatches.append({**mismatch, "action": "corrected"})
            stock.reserved = expected
    if mismatches:
        db.commit()
    return mismatches
