from __future__ import annotations

from app.config import settings


def test_internal_jobs_require_secret(client, monkeypatch):
    monkeypatch.setattr(settings, "cron_secret", "secret")
    assert client.post("/internal/jobs/expiry").status_code == 401
    assert client.post("/internal/jobs/notifications", headers={"Authorization": "Bearer wrong"}).status_code == 401


def test_internal_jobs_hidden_when_secret_unset(client, monkeypatch):
    monkeypatch.setattr(settings, "cron_secret", "")
    assert client.post("/internal/jobs/expiry", headers={"Authorization": "Bearer x"}).status_code == 404


def test_internal_jobs_run_once(client, monkeypatch):
    monkeypatch.setattr(settings, "cron_secret", "secret")
    headers = {"Authorization": "Bearer secret"}

    monkeypatch.setattr("app.workers.expiry.run_once", lambda: 3)
    monkeypatch.setattr("app.workers.notifications.run_once", lambda: 2)
    monkeypatch.setattr("app.workers.scryfall_pricing.run_once", lambda: (10, 4, 1))

    expiry = client.post("/internal/jobs/expiry", headers=headers)
    assert expiry.status_code == 200
    assert expiry.json() == {"released": 3}

    notifications = client.post("/internal/jobs/notifications", headers=headers)
    assert notifications.status_code == 200
    assert notifications.json() == {"delivered": 2}

    pricing = client.post("/internal/jobs/scryfall-pricing", headers=headers)
    assert pricing.status_code == 200
    assert pricing.json() == {"updated": 10, "repriced": 4, "failed": 1}
