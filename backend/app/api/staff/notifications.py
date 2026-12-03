"""Staff notification routes."""

from __future__ import annotations

from typing import Any, cast

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import CursorResult, func, select, update
from sqlalchemy.orm import Session

from app import models, schemas
from app.api.staff.common import (
    _staff_notification_out,
    _staff_tenant,
    _tenant,
)
from app.constants import (
    STAFF_MAX_PAGE_SIZE,
    STAFF_PAGE_SIZE,
)
from app.db import get_db
from app.deps import get_current_staff

router = APIRouter()


@router.get("/notifications", response_model=schemas.StaffNotificationListOut)
def list_staff_notifications(
    cursor: int | None = Query(default=None, ge=1),
    limit: int = Query(default=STAFF_PAGE_SIZE, ge=1, le=STAFF_MAX_PAGE_SIZE),
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    tenant = _tenant(db, user)
    base = (
        models.Notification.tenant_id == _staff_tenant(user),
        models.Notification.user_id == user.id,
        models.Notification.channel == "in_app",
    )
    unread_count = db.scalar(
        select(func.count(models.Notification.id)).where(*base, models.Notification.read_at.is_(None))
    )
    stmt = select(models.Notification).where(*base)
    if cursor is not None:
        stmt = stmt.where(models.Notification.id < cursor)
    rows = list(db.scalars(stmt.order_by(models.Notification.id.desc()).limit(limit + 1)).all())

    next_cursor = None
    if len(rows) > limit:
        next_cursor = str(rows[limit - 1].id)
        rows = rows[:limit]

    return schemas.StaffNotificationListOut(
        items=[_staff_notification_out(row, tenant) for row in rows],
        next_cursor=next_cursor,
        unread_count=int(unread_count or 0),
    )


@router.post("/notifications/read-all", response_model=schemas.NotificationReadResultOut)
def mark_all_staff_notifications_read(
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    result = db.execute(
        update(models.Notification)
        .where(
            models.Notification.tenant_id == _staff_tenant(user),
            models.Notification.user_id == user.id,
            models.Notification.channel == "in_app",
            models.Notification.read_at.is_(None),
        )
        .values(read_at=models.utcnow())
    )
    db.commit()
    return schemas.NotificationReadResultOut(updated=int(cast(CursorResult[Any], result).rowcount or 0))


@router.post("/notifications/{notification_id}/read", response_model=schemas.StaffNotificationOut)
def mark_staff_notification_read(
    notification_id: int,
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    row = db.scalar(
        select(models.Notification).where(
            models.Notification.id == notification_id,
            models.Notification.tenant_id == _staff_tenant(user),
            models.Notification.user_id == user.id,
            models.Notification.channel == "in_app",
        )
    )
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Notification not found")
    if row.read_at is None:
        row.read_at = models.utcnow()
        db.commit()
        db.refresh(row)
    return _staff_notification_out(row, _tenant(db, user))
