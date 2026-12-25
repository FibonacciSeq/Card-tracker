from __future__ import annotations

from sqlalchemy import select

from app import models
from app.config import settings


def test_inline_otp_delivery_sends_code_immediately(client, db, monkeypatch):
    monkeypatch.setattr(settings, "inline_otp_delivery", True)
    monkeypatch.setattr(settings, "notification_backend", "console")

    response = client.post("/v1/auth/otp/request", json={"email": "ana@example.com"})

    assert response.status_code == 202
    db.expire_all()
    challenge = db.scalar(
        select(models.CustomerOtpChallenge).order_by(models.CustomerOtpChallenge.created_at.desc())
    )
    assert challenge is not None
    assert challenge.email_sent_at is not None
    assert challenge.email_error is None


def test_inline_otp_delivery_skips_when_no_sender(client, db, monkeypatch):
    monkeypatch.setattr(settings, "inline_otp_delivery", True)
    monkeypatch.setattr(settings, "notification_backend", "none")

    response = client.post("/v1/auth/otp/request", json={"email": "ana@example.com"})

    assert response.status_code == 202
    db.expire_all()
    challenge = db.scalar(
        select(models.CustomerOtpChallenge).order_by(models.CustomerOtpChallenge.created_at.desc())
    )
    assert challenge is not None
    assert challenge.email_sent_at is None


def test_invalid_notification_backend_rejected():
    import pytest
    from pydantic import ValidationError

    from app.config import Settings

    with pytest.raises(ValidationError, match="CARDTRACKER_NOTIFICATION_BACKEND"):
        Settings(environment="development", notification_backend="bogus")
