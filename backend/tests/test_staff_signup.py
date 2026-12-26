from __future__ import annotations

from app import models
from app.config import settings


def _payload(**overrides):
    data = {
        "tenant_name": "  North Card Shop  ",
        "tenant_slug": "  North-Card-Shop  ",
        "email": "  Owner@Example.com  ",
        "display_name": "  Ana  ",
        "password": "long-enough-password",
    }
    data.update(overrides)
    return data


def test_signup_creates_shop_owner_and_signs_in(client, db):
    response = client.post("/v1/staff/auth/signup", json=_payload())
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
    assert tenant.settings.directory_opt_in is True

    directory = client.get("/v1/shops")
    assert directory.status_code == 200
    assert "north-card-shop" in [shop["slug"] for shop in directory.json()]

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
    response = client.post("/v1/staff/auth/signup", json=_payload(tenant_slug=tenant.slug))
    assert response.status_code == 409
    assert "already taken" in response.json()["detail"]


def test_signup_rejects_invalid_slug_and_non_text_fields(client):
    response = client.post("/v1/staff/auth/signup", json=_payload(tenant_slug="Bad Slug!"))
    assert response.status_code == 422

    response = client.post("/v1/staff/auth/signup", json=_payload(tenant_slug=12, display_name=99))
    assert response.status_code == 422


def test_signup_rejects_short_password_without_echoing_it(client):
    response = client.post("/v1/staff/auth/signup", json=_payload(password="too-short"))
    assert response.status_code == 422
    assert "too-short" not in response.text


def test_signup_rejects_disposable_email(client):
    response = client.post("/v1/staff/auth/signup", json=_payload(email="owner@mailinator.com"))
    assert response.status_code == 422


def test_signup_rate_limit(client, monkeypatch):
    monkeypatch.setattr(settings, "signup_rate_limit", 1)
    assert client.post("/v1/staff/auth/signup", json=_payload(tenant_slug="first-shop")).status_code == 201
    limited = client.post("/v1/staff/auth/signup", json=_payload(tenant_slug="second-shop"))
    assert limited.status_code == 429
    assert "Retry-After" in limited.headers


def test_signup_can_be_disabled(client, monkeypatch):
    monkeypatch.setattr(settings, "allow_public_signup", False)
    response = client.post("/v1/staff/auth/signup", json=_payload())
    assert response.status_code == 403
