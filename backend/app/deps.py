"""Shared FastAPI dependencies."""

from __future__ import annotations

import uuid

from fastapi import BackgroundTasks, Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models
from app.constants import STAFF_ROLES, TENANT_ACTIVE_STATUSES
from app.db import get_db, set_customer_context, set_tenant_context
from app.security import decode_access_token, password_stamp
from app.timeutils import as_utc

bearer = HTTPBearer(auto_error=False)


def push_after_response(background: BackgroundTasks, db: Session = Depends(get_db)) -> None:
    """Send the pushes this request queues once its answer is out.

    A slow push provider therefore never slows down the shop or the customer.
    """
    background.add_task(_send_queued_pushes, db)


def _send_queued_pushes(db: Session) -> None:
    from app.workers.notifications import send_queued_pushes

    send_queued_pushes(db)


def _resolve_customer(
    credentials: HTTPAuthorizationCredentials | None,
    db: Session,
) -> models.User | None:
    if credentials is None:
        return None
    try:
        payload = decode_access_token(credentials.credentials)
        if payload.get("scope") != "customer" or payload.get("role") != "customer":
            raise ValueError("not a customer token")
        if "tenant_id" in payload:
            raise ValueError("customer token must not have a tenant")
        customer_id = uuid.UUID(payload["sub"])
        session_claim = payload.get("sid")
        if session_claim is not None:
            session_id = uuid.UUID(session_claim)
            session = db.get(models.CustomerRefreshToken, session_id)
            if session is None or session.user_id != customer_id or session.revoked_at is not None:
                raise ValueError("session is no longer active")
            expires_at = as_utc(session.expires_at)
            if expires_at is None or expires_at <= models.utcnow():
                raise ValueError("session expired")
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token") from exc

    set_customer_context(db, customer_id)
    customer = db.get(models.User, customer_id)
    if customer is None or not customer.is_active or customer.role != "customer" or customer.tenant_id is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid user")
    return customer


def get_current_customer(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> models.User:
    customer = _resolve_customer(credentials, db)
    if customer is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")
    return customer


def get_optional_customer(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> models.User | None:
    """Optional customer auth for public create endpoints.

    A missing header keeps the guest flow. A malformed or expired header is an
    error rather than silently creating an unowned guest row.
    """
    return _resolve_customer(credentials, db)


def get_current_staff(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    db: Session = Depends(get_db),
) -> models.User:
    if credentials is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

    try:
        payload = decode_access_token(credentials.credentials)
        user_id = uuid.UUID(payload["sub"])
        tenant_id = uuid.UUID(payload["tenant_id"])
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token") from exc

    set_tenant_context(db, tenant_id)
    user = db.get(models.User, user_id)
    if user is None or not user.is_active or user.role not in STAFF_ROLES:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid user")
    if user.tenant_id != tenant_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid tenant")
    if payload.get("pwd") != password_stamp(user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="The password changed. Sign in again.")
    return user


def require_owner(user: models.User = Depends(get_current_staff)) -> models.User:
    if user.role != "owner":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Owner role required")
    return user


def get_tenant_by_slug(slug: str, db: Session) -> models.Tenant:
    tenant = db.scalar(select(models.Tenant).where(models.Tenant.slug == slug))
    if tenant is None or tenant.status not in TENANT_ACTIVE_STATUSES:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Shop not found")
    set_tenant_context(db, tenant.id)
    return tenant
