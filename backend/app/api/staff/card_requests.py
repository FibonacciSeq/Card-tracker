"""Staff card request routes."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app import models, schemas, serializers
from app.api.staff.common import (
    _get_card_request,
    _staff_tenant,
    _status_filter,
    _tenant,
)
from app.constants import (
    CARD_REQUEST_ACTIVE_STATUSES,
    STAFF_MAX_OFFSET,
    STAFF_REQUEST_MAX_PAGE_SIZE,
    STAFF_REQUEST_PAGE_SIZE,
)
from app.db import get_db
from app.deps import get_current_staff
from app.services import (
    audit,
)
from app.services import card_requests as card_request_service

router = APIRouter()


@router.get("/card-requests", response_model=list[schemas.StaffCardRequestOut])
def list_card_requests(
    status_filter: str | None = Query(default=None, alias="status", max_length=20),
    limit: int = Query(default=STAFF_REQUEST_PAGE_SIZE, ge=1, le=STAFF_REQUEST_MAX_PAGE_SIZE),
    offset: int = Query(default=0, ge=0, le=STAFF_MAX_OFFSET),
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    tenant = _tenant(db, user)
    stmt = (
        select(models.CardRequest)
        .options(joinedload(models.CardRequest.reservation), joinedload(models.CardRequest.card))
        .where(models.CardRequest.tenant_id == _staff_tenant(user))
        .order_by(models.CardRequest.created_at.desc(), models.CardRequest.id.desc())
        .limit(limit)
        .offset(offset)
    )
    if status_filter:
        stmt = stmt.where(_status_filter(models.CardRequest.status, status_filter, CARD_REQUEST_ACTIVE_STATUSES))
    return [serializers.staff_card_request_out(row, tenant) for row in db.scalars(stmt).all()]


@router.post("/card-requests/{request_id}/quote", response_model=schemas.StaffCardRequestOut)
def quote_card_request(
    request_id: uuid.UUID,
    payload: schemas.QuoteIn,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    tenant = _tenant(db, user)
    row = _get_card_request(db, _staff_tenant(user), request_id)
    row = card_request_service.quote(db, tenant, row, payload)
    audit.record(
        db,
        tenant_id=_staff_tenant(user),
        actor_id=user.id,
        action="card_request.quote",
        entity_type="card_request",
        entity_id=row.id,
        summary=f"Quoted {row.public_ref} at {row.quote_price_minor} {row.quote_currency}",
        data={
            "quote_price_minor": row.quote_price_minor,
            "quote_expires_at": row.quote_expires_at.isoformat() if row.quote_expires_at else None,
        },
    )
    db.commit()
    return serializers.staff_card_request_out(row, tenant)


@router.post("/card-requests/{request_id}/decline", response_model=schemas.StaffCardRequestOut)
def decline_card_request(
    request_id: uuid.UUID,
    payload: schemas.DeclineIn,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    tenant = _tenant(db, user)
    row = _get_card_request(db, _staff_tenant(user), request_id)
    row = card_request_service.decline(db, tenant, row, payload.vendor_note)
    audit.record(
        db,
        tenant_id=_staff_tenant(user),
        actor_id=user.id,
        action="card_request.decline",
        entity_type="card_request",
        entity_id=row.id,
        summary=f"Declined {row.public_ref}",
        data={"vendor_note": row.vendor_note},
    )
    db.commit()
    return serializers.staff_card_request_out(row, tenant)


@router.post("/card-requests/{request_id}/convert", response_model=schemas.StaffCardRequestOut)
def convert_card_request(
    request_id: uuid.UUID,
    payload: schemas.ConvertIn,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    tenant = _tenant(db, user)
    row = _get_card_request(db, _staff_tenant(user), request_id)
    row, reservation = card_request_service.convert(db, tenant, row, payload.quantity, payload.stock_id)
    audit.record(
        db,
        tenant_id=_staff_tenant(user),
        actor_id=user.id,
        action="card_request.convert",
        entity_type="card_request",
        entity_id=row.id,
        summary=f"Put {row.public_ref} on hold as {reservation.public_ref}",
        data={"reservation_id": str(reservation.id), "reservation_ref": reservation.public_ref},
    )
    db.commit()
    return serializers.staff_card_request_out(row, tenant)
