"""Staff authentication and profile routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select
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
from app.security import create_access_token, verify_password
from app.services import (
    ratelimit,
    staff_auth,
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
    failures = ratelimit.FailureGuard("staff-login", f"{payload.tenant_slug}:{str(payload.email).lower()}")
    failures.check()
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
        failures.record()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    token = create_access_token(user.id, tenant.id, user.role, user.password_hash)
    return schemas.TokenOut(access_token=token, expires_in=settings.access_token_minutes * 60)


@router.post(
    "/auth/signup/request",
    response_model=schemas.OtpRequestOut,
    status_code=status.HTTP_202_ACCEPTED,
)
def request_signup(payload: schemas.StaffSignupRequestIn, request: Request, db: Session = Depends(get_db)):
    return staff_auth.request_signup_otp(db, payload, request)


@router.post("/auth/signup/verify", response_model=schemas.TokenOut, status_code=status.HTTP_201_CREATED)
def verify_signup(payload: schemas.StaffSignupVerifyIn, request: Request, db: Session = Depends(get_db)):
    return staff_auth.verify_signup(db, payload, request)


@router.post(
    "/auth/password/reset/request",
    response_model=schemas.OtpRequestOut,
    status_code=status.HTTP_202_ACCEPTED,
)
def request_password_reset(
    payload: schemas.StaffPasswordResetRequestIn,
    request: Request,
    db: Session = Depends(get_db),
):
    return staff_auth.request_password_reset(db, payload, request)


@router.post("/auth/password/reset/verify", response_model=schemas.TokenOut)
def reset_password(
    payload: schemas.StaffPasswordResetVerifyIn,
    request: Request,
    db: Session = Depends(get_db),
):
    return staff_auth.reset_password(db, payload, request)


@router.get("/me", response_model=schemas.StaffMeOut)
def me(user: models.User = Depends(get_current_staff)):
    return schemas.StaffMeOut(
        id=user.id,
        tenant_id=_staff_tenant(user),
        email=user.email,
        role=user.role,
        display_name=user.display_name,
    )
