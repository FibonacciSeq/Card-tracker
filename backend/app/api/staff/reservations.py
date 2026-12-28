"""Staff reservation routes."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app import models, schemas, serializers
from app.api.staff.common import (
    _staff_tenant,
    _status_filter,
    _tenant,
)
from app.constants import (
    RESERVATION_ACTIVE_STATUSES,
    STAFF_MAX_OFFSET,
    STAFF_RESERVATION_MAX_PAGE_SIZE,
    STAFF_RESERVATION_PAGE_SIZE,
)
from app.db import get_db
from app.deps import get_current_staff
from app.services import (
    audit,
    customer_reliability,
    notifications,
)
from app.services import reservations as reservation_service
from app.services.opening_hours import hold_end

router = APIRouter()

# How the activity list describes a hold's new status.
STATUS_WORDS = {"CONFIRMED": "confirmed", "READY": "is ready to collect", "CANCELLED": "cancelled"}


@router.get("/reservations", response_model=list[schemas.StaffReservationSummaryOut])
def list_reservations(
    status_filter: str | None = Query(default=None, alias="status", max_length=20),
    query: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=STAFF_RESERVATION_PAGE_SIZE, ge=1, le=STAFF_RESERVATION_MAX_PAGE_SIZE),
    offset: int = Query(default=0, ge=0, le=STAFF_MAX_OFFSET),
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    stmt = (
        select(models.Reservation)
        .options(selectinload(models.Reservation.lines))
        .where(models.Reservation.tenant_id == _staff_tenant(user))
        .order_by(models.Reservation.created_at.desc(), models.Reservation.id.desc())
        .limit(limit)
        .offset(offset)
    )
    if status_filter:
        stmt = stmt.where(_status_filter(models.Reservation.status, status_filter, RESERVATION_ACTIVE_STATUSES))
    if query:
        needle = f"%{query.lower()}%"
        stmt = stmt.where(
            or_(
                func.lower(models.Reservation.customer_name).like(needle),
                func.lower(models.Reservation.public_ref).like(needle),
                func.lower(models.Reservation.email).like(needle),
            )
        )
    return [serializers.staff_reservation_summary_out(res) for res in db.scalars(stmt).all()]


@router.get("/reservations/{reservation_id}", response_model=schemas.StaffReservationOut)
def get_reservation(
    reservation_id: uuid.UUID,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    reservation = db.scalar(
        select(models.Reservation).where(
            models.Reservation.id == reservation_id,
            models.Reservation.tenant_id == _staff_tenant(user),
        )
    )
    if reservation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reservation not found")
    tenant = _tenant(db, user)
    return serializers.staff_reservation_out(reservation, tenant)


@router.get("/reservations/{reservation_id}/customer-reliability", response_model=schemas.CustomerReliabilityOut)
def get_customer_reliability(
    reservation_id: uuid.UUID,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    reservation = db.scalar(
        select(models.Reservation).where(
            models.Reservation.id == reservation_id,
            models.Reservation.tenant_id == _staff_tenant(user),
        )
    )
    if reservation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reservation not found")
    return customer_reliability.summarize(db, tenant_id=_staff_tenant(user), customer_id=reservation.customer_id)


@router.post("/reservations/{reservation_id}/status", response_model=schemas.StaffReservationOut)
def update_reservation_status(
    reservation_id: uuid.UUID,
    payload: schemas.StatusUpdateIn,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    # Locked so a customer cancelling at the same moment is seen here, instead
    # of being overwritten by a status decided from the old row.
    reservation = db.scalar(
        select(models.Reservation)
        .where(
            models.Reservation.id == reservation_id,
            models.Reservation.tenant_id == _staff_tenant(user),
        )
        .with_for_update(of=models.Reservation)
        .execution_options(populate_existing=True)
    )
    if reservation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reservation not found")

    audit.record(
        db,
        tenant_id=_staff_tenant(user),
        actor_id=user.id,
        action="reservation.status",
        entity_type="reservation",
        entity_id=reservation.id,
        summary=f"Hold {reservation.public_ref} {STATUS_WORDS[payload.status]}",
        data={
            "from": reservation.status,
            "to": payload.status,
            "reason": payload.reason,
            "reason_code": payload.reason_code,
            "note": payload.note,
        },
    )
    if payload.status == "CANCELLED":
        reservation = reservation_service.cancel_reservation(
            db,
            reservation,
            reason=payload.reason or "cancelled by staff",
            reason_code=payload.reason_code,
            note=payload.note,
            actor_id=user.id,
        )
        db.commit()
    else:
        allowed = {
            "REQUESTED": {"CONFIRMED"},
            "CONFIRMED": {"READY"},
            "READY": set(),
        }
        if payload.status not in allowed.get(reservation.status, set()):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cannot change {reservation.status} to {payload.status}",
            )
        reservation.status = payload.status
        reservation.updated_at = models.utcnow()
        timestamp_field = {"CONFIRMED": "confirmed_at", "READY": "ready_at"}[payload.status]
        setattr(reservation, timestamp_field, reservation.updated_at)
        if payload.status == "CONFIRMED":
            reservation.expires_at = hold_end(_tenant(db, user), reservation.updated_at)
        if reservation.customer_id is not None:
            notifications.enqueue(
                db,
                _staff_tenant(user),
                f"RESERVATION_{payload.status}",
                {
                    "reservation_id": str(reservation.id),
                    "public_ref": reservation.public_ref,
                    "status": payload.status,
                    "customer_name": reservation.customer_name,
                    "expires_at": reservation.expires_at.isoformat() if reservation.expires_at else None,
                },
                user_id=reservation.customer_id,
                push=True,
            )
        db.commit()
        db.refresh(reservation)

    tenant = _tenant(db, user)
    return serializers.staff_reservation_out(reservation, tenant)


@router.post("/reservations/{reservation_id}/complete", response_model=schemas.StaffReservationOut)
def complete_reservation(
    reservation_id: uuid.UUID,
    payload: schemas.CompleteIn,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    reservation = db.scalar(
        select(models.Reservation).where(
            models.Reservation.id == reservation_id,
            models.Reservation.tenant_id == _staff_tenant(user),
        )
    )
    if reservation is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Reservation not found")

    # Nothing was handed over: the shop only released cards it could not find.
    only_missing = bool(payload.lines) and all(line.complete_quantity == 0 for line in payload.lines or [])
    audit.record(
        db,
        tenant_id=_staff_tenant(user),
        actor_id=user.id,
        action="reservation.missing" if only_missing else "reservation.complete",
        entity_type="reservation",
        entity_id=reservation.id,
        summary=(
            f"Marked cards in hold {reservation.public_ref} as missing"
            if only_missing
            else f"Completed hold {reservation.public_ref}"
        ),
        data={"lines": [line.model_dump(mode="json") for line in payload.lines] if payload.lines else None},
    )
    reservation = reservation_service.complete_reservation(
        db, reservation, line_quantities=payload.lines, actor_id=user.id
    )
    tenant = _tenant(db, user)
    return serializers.staff_reservation_out(reservation, tenant)
