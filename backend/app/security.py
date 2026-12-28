"""Password hashing, JWT tokens, and opaque guest tokens."""

from __future__ import annotations

import hashlib
import hmac
import secrets
import uuid
from datetime import UTC, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError

from app.config import settings

_hasher = PasswordHasher()


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except VerifyMismatchError:
        return False
    except Exception:
        return False


def password_stamp(password_hash: str | None) -> str:
    """Fingerprint of a stored password hash, safe to put in a token."""
    return hmac.new(
        settings.jwt_secret.encode("utf-8"),
        f"staff-password:{password_hash or ''}".encode(),
        hashlib.sha256,
    ).hexdigest()[:32]


def create_access_token(user_id: uuid.UUID, tenant_id: uuid.UUID, role: str, password_hash: str | None) -> str:
    """Issue a staff token that stops working once the password changes."""
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "tenant_id": str(tenant_id),
        "role": role,
        "pwd": password_stamp(password_hash),
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_minutes),
        "iss": settings.jwt_issuer,
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def create_customer_access_token(
    customer_id: uuid.UUID,
    session_id: uuid.UUID | None = None,
) -> str:
    """Issue a global customer session token (no tenant claim).

    ``session_id`` links the token to its refresh-token row so logout and
    bulk revocation invalidate access tokens immediately, not just on expiry.
    Tokens issued before the claim existed are accepted until they expire.
    """
    now = datetime.now(UTC)
    payload = {
        "sub": str(customer_id),
        "role": "customer",
        "scope": "customer",
        "iat": now,
        "exp": now + timedelta(minutes=settings.customer_access_token_minutes),
        "iss": settings.jwt_issuer,
    }
    if session_id is not None:
        payload["sid"] = str(session_id)
    return jwt.encode(payload, settings.jwt_secret, algorithm="HS256")


def create_customer_refresh_token() -> str:
    """Issue a random refresh token kept opaque on the server side."""
    return secrets.token_urlsafe(32)


def decode_access_token(token: str) -> dict:
    return jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=["HS256"],
        issuer=settings.jwt_issuer,
    )


def normalize_email(email: str) -> str:
    return email.strip().lower()


def derive_otp_code(challenge_id: uuid.UUID | str, email: str) -> str:
    """Derive a six-digit OTP without storing the code at rest.

    The challenge id is random and the server secret is not in the database, so
    a leaked challenge row is not enough to sign in.
    """
    secret = settings.otp_secret or settings.jwt_secret
    normalized = normalize_email(email)
    digest = hmac.new(
        secret.encode("utf-8"),
        f"otp:{challenge_id}:{normalized}".encode(),
        hashlib.sha256,
    ).digest()
    return f"{int.from_bytes(digest[:8], 'big') % 1_000_000:06d}"


def new_public_ref() -> str:
    # Short, unambiguous reference shown to customers.
    return "R-" + secrets.token_hex(3).upper()


def new_request_ref() -> str:
    return "Q-" + secrets.token_hex(3).upper()


def new_guest_token() -> str:
    return secrets.token_urlsafe(32)


def derive_guest_token(idempotency_key: str) -> str:
    """Derive a stable guest token from an idempotency key.

    This lets a retried reservation return the same token without storing the
    plaintext token in the idempotency row. The token remains unguessable
    because the derivation key is the server secret.
    """
    return hmac.new(
        settings.jwt_secret.encode("utf-8"),
        f"guest-token:{idempotency_key}".encode(),
        hashlib.sha256,
    ).hexdigest()


def hash_guest_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def new_restock_manage_token() -> str:
    return secrets.token_urlsafe(32)


def hash_restock_manage_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def restock_unsubscribe_token(tenant_id: uuid.UUID, alert_id: uuid.UUID | str) -> str:
    """Legacy signed, stateless token for old restock-alert unsubscribe links."""
    secret = settings.unsubscribe_secret or settings.jwt_secret
    return hmac.new(
        secret.encode("utf-8"),
        f"restock-unsubscribe:{tenant_id}:{alert_id}".encode(),
        hashlib.sha256,
    ).hexdigest()


def verify_restock_unsubscribe_token(
    tenant_id: uuid.UUID,
    alert_id: uuid.UUID | str,
    token: str | None,
    *,
    stored_hash: str | None = None,
    expires_at: datetime | None = None,
) -> bool:
    if not token:
        return False
    if stored_hash:
        if expires_at is not None:
            expiry = expires_at if expires_at.tzinfo is not None else expires_at.replace(tzinfo=UTC)
            if expiry < datetime.now(UTC):
                return False
        return hmac.compare_digest(stored_hash, hash_restock_manage_token(token))
    # Backward compatibility for links issued before random stored tokens.
    return hmac.compare_digest(restock_unsubscribe_token(tenant_id, alert_id), token)
