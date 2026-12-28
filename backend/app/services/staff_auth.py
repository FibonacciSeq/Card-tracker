"""OTP-verified staff signup and password recovery."""

from __future__ import annotations

from uuid import UUID

from fastapi import HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models, schemas
from app.config import settings
from app.constants import STAFF_ROLES
from app.db import set_tenant_context
from app.security import create_access_token, hash_password, normalize_email
from app.services import accounts, audit, ratelimit


def _require_public_signup() -> None:
    if not settings.allow_public_signup:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Shop signups are disabled")


def _token(user: models.User, tenant_id: UUID) -> schemas.TokenOut:
    return schemas.TokenOut(
        access_token=create_access_token(user.id, tenant_id, user.role, user.password_hash),
        expires_in=settings.access_token_minutes * 60,
    )


def request_signup_otp(
    db: Session,
    payload: schemas.StaffSignupRequestIn,
    request: Request,
) -> schemas.OtpRequestOut:
    """Send a verification code to the prospective shop owner's email."""
    _require_public_signup()
    ratelimit.enforce(
        request,
        scope="staff-signup",
        limit=settings.signup_rate_limit,
        window_seconds=settings.signup_rate_window_seconds,
    )
    taken = db.scalar(select(models.Tenant.id).where(models.Tenant.slug == payload.tenant_slug))
    if taken is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This shop address is already taken.",
        )

    return accounts.request_challenge(
        db,
        str(payload.email),
        request,
        purpose="staff_signup",
        tenant_slug=payload.tenant_slug,
    )


def verify_signup(
    db: Session,
    payload: schemas.StaffSignupVerifyIn,
    request: Request,
) -> schemas.TokenOut:
    """Create the shop and its owner after the email code is verified."""
    _require_public_signup()
    email = normalize_email(str(payload.email))
    challenge, now = accounts.verified_challenge(
        db,
        email,
        payload.code,
        request,
        purpose="staff_signup",
        tenant_slug=payload.tenant_slug,
    )
    challenge.consumed_at = now

    if db.scalar(select(models.Tenant.id).where(models.Tenant.slug == payload.tenant_slug)) is not None:
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This shop address is already taken.",
        )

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
            email_verified_at=now,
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

    return _token(owner, tenant.id)


def request_password_reset(
    db: Session,
    payload: schemas.StaffPasswordResetRequestIn,
    request: Request,
) -> schemas.OtpRequestOut:
    """Send a password reset code scoped to one shop."""
    return accounts.request_challenge(
        db,
        str(payload.email),
        request,
        purpose="staff_password_reset",
        tenant_slug=payload.tenant_slug,
    )


def reset_password(
    db: Session,
    payload: schemas.StaffPasswordResetVerifyIn,
    request: Request,
) -> schemas.TokenOut:
    """Set a new staff password after proving control of the email address."""
    email = normalize_email(str(payload.email))
    challenge, now = accounts.verified_challenge(
        db,
        email,
        payload.code,
        request,
        purpose="staff_password_reset",
        tenant_slug=payload.tenant_slug,
    )
    challenge.consumed_at = now

    tenant = db.scalar(select(models.Tenant).where(models.Tenant.slug == payload.tenant_slug))
    user = None
    if tenant is not None:
        # Row-level security hides every user until the shop is selected.
        set_tenant_context(db, tenant.id)
        user = db.scalar(
            select(models.User).where(
                models.User.tenant_id == tenant.id,
                func.lower(models.User.email) == email,
                models.User.role.in_(STAFF_ROLES),
            )
        )
    if tenant is None or user is None:
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired code",
        )
    if not user.is_active:
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is unavailable.",
        )

    user.password_hash = hash_password(payload.password)
    user.email = email
    if user.email_verified_at is None:
        user.email_verified_at = now
    db.flush()
    audit.record(
        db,
        tenant_id=tenant.id,
        actor_id=user.id,
        action="staff.password_reset",
        entity_type="user",
        entity_id=user.id,
        summary=f"Reset password for {email}",
    )
    db.commit()
    return _token(user, tenant.id)
