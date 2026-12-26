"""Staff authentication and profile routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models, schemas
from app.api.staff.common import (
    _staff_tenant,
)
from app.config import settings
from app.constants import (
    STAFF_ROLES,
)
from app.db import get_db, set_tenant_context
from app.deps import get_current_staff
from app.security import create_access_token, hash_password, verify_password
from app.services import (
    audit,
    ratelimit,
)

router = APIRouter()


@router.post("/auth/login", response_model=schemas.TokenOut)
def login(payload: schemas.StaffLoginIn, request: Request, db: Session = Depends(get_db)):
    ratelimit.enforce(
        request,
        scope="staff-login",
        limit=settings.login_rate_limit,
        window_seconds=settings.login_rate_window_seconds,
        extra=payload.tenant_slug,
    )
    tenant = db.scalar(select(models.Tenant).where(models.Tenant.slug == payload.tenant_slug))
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    set_tenant_context(db, tenant.id)
    user = db.scalar(
        select(models.User).where(
            models.User.tenant_id == tenant.id,
            func.lower(models.User.email) == str(payload.email).lower(),
            models.User.role.in_(STAFF_ROLES),
        )
    )
    if (
        user is None
        or not user.is_active
        or not user.password_hash
        or not verify_password(user.password_hash, payload.password)
    ):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    token = create_access_token(user.id, tenant.id, user.role)
    return schemas.TokenOut(access_token=token, expires_in=settings.access_token_minutes * 60)


@router.post("/auth/signup", response_model=schemas.TokenOut, status_code=status.HTTP_201_CREATED)
def signup(payload: schemas.StaffSignupIn, request: Request, db: Session = Depends(get_db)):
    if not settings.allow_public_signup:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Shop signups are disabled")

    ratelimit.enforce(
        request,
        scope="staff-signup",
        limit=settings.signup_rate_limit,
        window_seconds=settings.signup_rate_window_seconds,
    )
    email = str(payload.email).lower()
    tenant = models.Tenant(slug=payload.tenant_slug, name=payload.tenant_name)
    db.add(tenant)
    try:
        db.flush()
        set_tenant_context(db, tenant.id)
        db.add(
            models.TenantSettings(
                tenant_id=tenant.id,
                brand_name=tenant.name,
                contact={"email": email},
                payment_instructions="Pay in store when collecting.",
                allow_backorders=True,
                directory_opt_in=True,
            )
        )
        owner = models.User(
            tenant_id=tenant.id,
            email=email,
            password_hash=hash_password(payload.password),
            role="owner",
            display_name=payload.display_name,
            is_active=True,
        )
        db.add(owner)
        db.flush()
        audit.record(
            db,
            tenant_id=tenant.id,
            actor_id=owner.id,
            action="staff.signup",
            entity_type="tenant",
            entity_id=tenant.id,
            summary=f"Created shop {tenant.name}",
            data={"slug": tenant.slug},
        )
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This shop address is already taken.",
        ) from exc

    token = create_access_token(owner.id, tenant.id, owner.role)
    return schemas.TokenOut(access_token=token, expires_in=settings.access_token_minutes * 60)


@router.get("/me", response_model=schemas.StaffMeOut)
def me(user: models.User = Depends(get_current_staff)):
    return schemas.StaffMeOut(
        id=user.id,
        tenant_id=_staff_tenant(user),
        email=user.email,
        role=user.role,
        display_name=user.display_name,
    )
