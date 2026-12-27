"""Staff team and audit routes."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models, schemas
from app.api.staff.common import (
    _active_owner_count,
    _get_shop_user,
    _staff_tenant,
    _user_out,
)
from app.constants import (
    STAFF_MAX_OFFSET,
    STAFF_MAX_PAGE_SIZE,
    STAFF_PAGE_SIZE,
    STAFF_ROLES,
)
from app.db import get_db
from app.deps import require_owner
from app.security import hash_password
from app.services import (
    audit,
)

router = APIRouter()


@router.get("/users", response_model=list[schemas.StaffUserOut])
def list_users(
    user: models.User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    rows = db.scalars(
        select(models.User)
        .where(
            models.User.tenant_id == _staff_tenant(user),
            models.User.role.in_(STAFF_ROLES),
        )
        .order_by(func.lower(models.User.email))
    ).all()
    return [_user_out(row) for row in rows]


@router.post("/users", response_model=schemas.StaffUserOut, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: schemas.StaffUserCreateIn,
    user: models.User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    tenant_id = _staff_tenant(user)
    row = models.User(
        tenant_id=tenant_id,
        email=str(payload.email).lower(),
        display_name=payload.display_name,
        role=payload.role,
        password_hash=hash_password(payload.password),
        is_active=True,
    )
    db.add(row)
    try:
        # Flush first: the UUID default is applied by the database layer, and
        # the audit row needs the real id.
        db.flush()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Someone with this email already has an account at this shop",
        ) from exc

    audit.record(
        db,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="staff.create",
        entity_type="user",
        entity_id=row.id,
        summary=f"Added {row.email} as {row.role}",
        data={"email": row.email, "role": row.role},
    )
    db.commit()
    db.refresh(row)
    return _user_out(row)


@router.patch("/users/{user_id}", response_model=schemas.StaffUserOut)
def update_user(
    user_id: uuid.UUID,
    payload: schemas.StaffUserUpdateIn,
    user: models.User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    tenant_id = _staff_tenant(user)
    row = _get_shop_user(db, tenant_id, user_id)
    changes = payload.model_dump(exclude_unset=True)

    if row.id == user.id and changes.get("is_active") is False:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot deactivate your own account",
        )

    loses_owner = row.role == "owner" and (changes.get("role", "owner") != "owner" or changes.get("is_active") is False)
    if loses_owner and _active_owner_count(db, tenant_id, excluding=row.id) < 1:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A shop needs at least one active owner",
        )

    if "display_name" in changes:
        row.display_name = changes["display_name"]
    if changes.get("password"):
        row.password_hash = hash_password(changes["password"])
    if changes.get("role"):
        row.role = changes["role"]
    if changes.get("is_active") is not None:
        row.is_active = changes["is_active"]

    summary = f"Updated {row.email}"
    if changes.get("password"):
        summary += " (password reset)"
    if row.role != "owner" and changes.get("role") == "staff":
        summary += " (role: staff)"
    elif changes.get("role") == "owner":
        summary += " (role: owner)"
    if changes.get("is_active") is False:
        summary += " (deactivated)"
    elif changes.get("is_active") is True:
        summary += " (reactivated)"

    audit.record(
        db,
        tenant_id=tenant_id,
        actor_id=user.id,
        action="staff.update",
        entity_type="user",
        entity_id=row.id,
        summary=summary,
        data={key: ("***" if key == "password" else value) for key, value in changes.items()},
    )
    db.commit()
    db.refresh(row)
    return _user_out(row)


@router.get("/audit", response_model=list[schemas.AuditEventOut])
def list_audit_events(
    action: str | None = Query(default=None, max_length=80),
    entity_type: str | None = Query(default=None, max_length=40),
    limit: int = Query(default=STAFF_PAGE_SIZE, ge=1, le=STAFF_MAX_PAGE_SIZE),
    offset: int = Query(default=0, ge=0, le=STAFF_MAX_OFFSET),
    user: models.User = Depends(require_owner),
    db: Session = Depends(get_db),
):
    stmt = (
        select(models.AuditEvent, models.User.email)
        .outerjoin(models.User, models.User.id == models.AuditEvent.actor_id)
        .where(models.AuditEvent.tenant_id == _staff_tenant(user))
        .order_by(models.AuditEvent.created_at.desc(), models.AuditEvent.id.desc())
        .limit(limit)
        .offset(offset)
    )
    if action:
        stmt = stmt.where(models.AuditEvent.action.like(f"{action}%"))
    if entity_type:
        stmt = stmt.where(models.AuditEvent.entity_type == entity_type)

    return [
        schemas.AuditEventOut(
            id=event.id,
            action=event.action,
            entity_type=event.entity_type,
            entity_id=event.entity_id,
            summary=event.summary,
            actor_id=event.actor_id,
            actor_email=email,
            data=event.data or {},
            created_at=event.created_at,
        )
        for event, email in db.execute(stmt).all()
    ]
