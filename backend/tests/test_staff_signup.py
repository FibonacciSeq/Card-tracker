from __future__ import annotations

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import models
from app.config import settings


def _signup_payload(**overrides):
    data = {
        "tenant_name": "  North Card Shop  ",
        "tenant_slug": "  North-Card-Shop  ",
        "email": "  Owner@Example.com  ",
        "display_name": "  Ana  ",
        "password": "long-enough-password",
    }
    data.update(overrides)
    return data


def _request_signup(client, payload=None, **overrides):
    body = (payload or _signup_payload()).copy()
    body.update(overrides)
    return client.post(
        "/v1/staff/auth/signup/request",
        json={
            "tenant_name": body["tenant_name"],
            "tenant_slug": body["tenant_slug"],
            "email": body["email"],
            "display_name": body["display_name"],
        },
    )


def _verify_signup(client, payload=None, code=None, **overrides):
    body = (payload or _signup_payload()).copy()
    body.update(overrides)
    if code is None:
        requested = _request_signup(client, body)
        assert requested.status_code == 202, requested.text
        code = requested.json()["debug_code"]
    return client.post(
        "/v1/staff/auth/signup/verify",
        json={
            "tenant_name": body["tenant_name"],
            "tenant_slug": body["tenant_slug"],
            "email": body["email"],
            "display_name": body["display_name"],
            "code": code,
            "password": body["password"],
        },
    )


def test_signup_creates_shop_owner_and_signs_in(client, db):
    requested = _request_signup(client)
    assert requested.status_code == 202, requested.text
    assert requested.headers["cache-control"] == "no-store"
    code = requested.json()["debug_code"]
    assert len(code) == 6

    response = _verify_signup(client, code=code)
    assert response.status_code == 201, response.text
    assert response.headers["cache-control"] == "no-store"
    token = response.json()["access_token"]

    me = client.get("/v1/staff/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200, me.text
    assert me.json()["email"] == "owner@example.com"
    assert me.json()["role"] == "owner"
    assert me.json()["display_name"] == "Ana"

    tenant = db.query(models.Tenant).filter_by(slug="north-card-shop").one()
    assert tenant.name == "North Card Shop"
    assert tenant.settings.contact == {"email": "owner@example.com"}
    assert tenant.settings.brand_name == "North Card Shop"

    events = client.get(
        "/v1/staff/audit?action=staff.signup",
        headers={"Authorization": f"Bearer {token}"},
    ).json()
    assert len(events) == 1
    assert events[0]["entity_type"] == "tenant"

    login = client.post(
        "/v1/staff/auth/login",
        json={
            "tenant_slug": "north-card-shop",
            "email": "OWNER@example.com",
            "password": "long-enough-password",
        },
    )
    assert login.status_code == 200, login.text


def test_signup_rejects_taken_slug(client, tenant):
    response = _request_signup(client, _signup_payload(tenant_slug=tenant.slug))
    assert response.status_code == 409
    assert "already taken" in response.json()["detail"]


def test_signup_rejects_invalid_slug_and_non_text_fields(client):
    response = _request_signup(client, _signup_payload(tenant_slug="Bad Slug!"))
    assert response.status_code == 422

    response = _request_signup(client, _signup_payload(tenant_slug=12, display_name=99))
    assert response.status_code == 422


def test_signup_rejects_short_password_without_echoing_it(client):
    response = _verify_signup(client, _signup_payload(password="tiny"))
    assert response.status_code == 422
    assert "tiny" not in response.text


def test_signup_rejects_disposable_email(client):
    response = _request_signup(client, _signup_payload(email="owner@mailinator.com"))
    assert response.status_code == 422


def test_signup_rate_limit(client, monkeypatch):
    monkeypatch.setattr(settings, "signup_rate_limit", 1)
    first = _request_signup(client, _signup_payload(tenant_slug="first-shop"))
    assert first.status_code == 202
    limited = _request_signup(client, _signup_payload(tenant_slug="second-shop"))
    assert limited.status_code == 429
    assert "Retry-After" in limited.headers


def test_signup_can_be_disabled(client, monkeypatch):
    monkeypatch.setattr(settings, "allow_public_signup", False)
    response = _request_signup(client)
    assert response.status_code == 403


def test_signup_rejects_wrong_code_and_taken_slug_at_verify(client, tenant, db, monkeypatch):
    monkeypatch.setattr(settings, "otp_resend_seconds", 0)
    payload = _signup_payload()
    requested = _request_signup(client, payload)
    assert requested.status_code == 202
    wrong = client.post(
        "/v1/staff/auth/signup/verify",
        json={
            "tenant_name": payload["tenant_name"],
            "tenant_slug": payload["tenant_slug"],
            "email": payload["email"],
            "display_name": payload["display_name"],
            "code": "000000",
            "password": payload["password"],
        },
    )
    assert wrong.status_code == 401

    requested = _request_signup(client, payload)
    code = requested.json()["debug_code"]
    taken = client.post(
        "/v1/staff/auth/signup/verify",
        json={
            "tenant_name": payload["tenant_name"],
            "tenant_slug": tenant.slug,
            "email": payload["email"],
            "display_name": payload["display_name"],
            "code": code,
            "password": payload["password"],
        },
    )
    assert taken.status_code == 401


def test_staff_password_reset_updates_password_and_signs_in(client, db, tenant, owner):
    requested = client.post(
        "/v1/staff/auth/password/reset/request",
        json={
            "tenant_slug": tenant.slug,
            "email": owner.email,
        },
    )
    assert requested.status_code == 202, requested.text
    code = requested.json()["debug_code"]

    reset = client.post(
        "/v1/staff/auth/password/reset/verify",
        json={
            "tenant_slug": tenant.slug,
            "email": owner.email,
            "code": code,
            "password": "new-long-enough-password",
        },
    )
    assert reset.status_code == 200, reset.text
    token = reset.json()["access_token"]
    me = client.get("/v1/staff/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == owner.email

    old = client.post(
        "/v1/staff/auth/login",
        json={
            "tenant_slug": tenant.slug,
            "email": owner.email,
            "password": "secret-password",
        },
    )
    assert old.status_code == 401

    new = client.post(
        "/v1/staff/auth/login",
        json={
            "tenant_slug": tenant.slug,
            "email": owner.email,
            "password": "new-long-enough-password",
        },
    )
    assert new.status_code == 200


def test_staff_password_reset_rejects_unknown_user_and_wrong_shop(client, tenant, owner, other_tenant, monkeypatch):
    monkeypatch.setattr(settings, "otp_resend_seconds", 0)
    requested = client.post(
        "/v1/staff/auth/password/reset/request",
        json={
            "tenant_slug": tenant.slug,
            "email": "nobody@example.com",
        },
    )
    assert requested.status_code == 202
    code = requested.json()["debug_code"]
    bad = client.post(
        "/v1/staff/auth/password/reset/verify",
        json={
            "tenant_slug": tenant.slug,
            "email": "nobody@example.com",
            "code": code,
            "password": "new-long-enough-password",
        },
    )
    assert bad.status_code == 401

    requested = client.post(
        "/v1/staff/auth/password/reset/request",
        json={
            "tenant_slug": tenant.slug,
            "email": owner.email,
        },
    )
    code = requested.json()["debug_code"]
    wrong_shop = client.post(
        "/v1/staff/auth/password/reset/verify",
        json={
            "tenant_slug": other_tenant.slug,
            "email": owner.email,
            "code": code,
            "password": "new-long-enough-password",
        },
    )
    assert wrong_shop.status_code == 401


def test_password_reset_rejects_malformed_slug_shapes(client, tenant):
    for slug in ("Bad Slug!", 12):
        response = client.post(
            "/v1/staff/auth/password/reset/request",
            json={"tenant_slug": slug, "email": "owner@example.com"},
        )
        assert response.status_code == 422


def test_signup_rejects_slug_taken_at_verify(client, tenant, db):
    payload = _signup_payload(tenant_slug="race-shop")
    requested = _request_signup(client, payload)
    assert requested.status_code == 202
    code = requested.json()["debug_code"]

    db.add(models.Tenant(slug="race-shop", name="Race Shop"))
    db.commit()

    taken = _verify_signup(client, payload, code=code)
    assert taken.status_code == 409
    assert "already taken" in taken.json()["detail"]


def test_signup_handles_unique_constraint_race(client, monkeypatch):
    payload = _signup_payload(tenant_slug="race-shop")
    requested = _request_signup(client, payload)
    assert requested.status_code == 202
    code = requested.json()["debug_code"]

    def raise_integrity_error(self):
        raise IntegrityError("INSERT INTO tenants", {}, Exception("UNIQUE constraint failed"))

    monkeypatch.setattr(Session, "commit", raise_integrity_error)
    response = _verify_signup(client, payload, code=code)
    assert response.status_code == 409
    assert "already taken" in response.json()["detail"]


def test_staff_password_reset_rejects_missing_shop(client):
    requested = client.post(
        "/v1/staff/auth/password/reset/request",
        json={"tenant_slug": "ghost-shop", "email": "owner@example.com"},
    )
    assert requested.status_code == 202
    code = requested.json()["debug_code"]
    response = client.post(
        "/v1/staff/auth/password/reset/verify",
        json={
            "tenant_slug": "ghost-shop",
            "email": "owner@example.com",
            "code": code,
            "password": "new-long-enough-password",
        },
    )
    assert response.status_code == 401


def test_staff_password_reset_rejects_inactive_staff(client, db, tenant, owner):
    owner.is_active = False
    db.commit()
    requested = client.post(
        "/v1/staff/auth/password/reset/request",
        json={"tenant_slug": tenant.slug, "email": owner.email},
    )
    assert requested.status_code == 202
    code = requested.json()["debug_code"]
    response = client.post(
        "/v1/staff/auth/password/reset/verify",
        json={
            "tenant_slug": tenant.slug,
            "email": owner.email,
            "code": code,
            "password": "new-long-enough-password",
        },
    )
    assert response.status_code == 403


def test_staff_password_reset_keeps_existing_verification_timestamp(client, db, tenant, owner):
    verified_at = models.utcnow()
    owner.email_verified_at = verified_at
    db.commit()
    requested = client.post(
        "/v1/staff/auth/password/reset/request",
        json={"tenant_slug": tenant.slug, "email": owner.email},
    )
    assert requested.status_code == 202
    code = requested.json()["debug_code"]
    response = client.post(
        "/v1/staff/auth/password/reset/verify",
        json={
            "tenant_slug": tenant.slug,
            "email": owner.email,
            "code": code,
            "password": "new-long-enough-password",
        },
    )
    assert response.status_code == 200
    db.refresh(owner)
    assert owner.email_verified_at is not None
    assert owner.email_verified_at.replace(tzinfo=None) == verified_at.replace(tzinfo=None)
