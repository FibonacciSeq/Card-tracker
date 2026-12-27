"""The database-backed limiter that API instances share."""

from __future__ import annotations

from datetime import timedelta

from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

from app import models
from app.config import settings
from app.services.ratelimit import DatabaseLimiter, SlidingWindowLimiter, build_limiter, purge_expired


def test_instances_share_one_count(db):
    first, second = DatabaseLimiter(db.get_bind()), DatabaseLimiter(db.get_bind())
    assert first.peek("k", limit=2, window_seconds=60) is None
    assert first.hit("k", limit=2, window_seconds=60) is None
    assert second.hit("k", limit=2, window_seconds=60) is None
    for limiter in (first, second):
        assert 0 < (limiter.hit("k", limit=2, window_seconds=60) or 0) <= 60
        assert 0 < (limiter.peek("k", limit=2, window_seconds=60) or 0) <= 60
    assert second.hit("other", limit=2, window_seconds=60) is None

    row = db.query(models.RateLimit).filter_by(hits=3).one()
    assert row.key != "k" and len(row.key) == 64


def test_an_ended_window_starts_over_and_is_purged(db):
    limiter = DatabaseLimiter(db.get_bind())
    limiter.hit("k", limit=1, window_seconds=60)
    assert limiter.hit("k", limit=1, window_seconds=60) is not None
    db.query(models.RateLimit).update({"expires_at": models.utcnow() - timedelta(seconds=1)})
    db.commit()
    assert limiter.peek("k", limit=1, window_seconds=60) is None
    assert limiter.hit("k", limit=1, window_seconds=60) is None

    limiter.hit("old", limit=1, window_seconds=-1)
    assert purge_expired(db) == 1
    assert db.query(models.RateLimit).count() == 1
    limiter.reset()
    assert db.query(models.RateLimit).count() == 0


def test_a_missing_table_falls_back_to_this_instance():
    limiter = DatabaseLimiter(create_engine("sqlite+pysqlite://", poolclass=StaticPool))
    assert limiter.hit("k", limit=1, window_seconds=60) is None
    assert limiter.hit("k", limit=1, window_seconds=60) is not None
    assert limiter.peek("k", limit=1, window_seconds=60) is not None


def test_a_non_positive_limit_is_off(db):
    limiter = DatabaseLimiter(db.get_bind())
    assert limiter.hit("k", limit=0, window_seconds=1) is None
    assert limiter.peek("k", limit=0, window_seconds=1) is None


def test_only_postgresql_shares_the_count(db):
    assert isinstance(build_limiter(db.get_bind()), SlidingWindowLimiter)
    assert isinstance(build_limiter(create_engine("postgresql+psycopg://localhost/unused")), DatabaseLimiter)


def test_visitors_are_told_apart_behind_vercel_only(client, tenant, monkeypatch):
    monkeypatch.setattr(settings, "login_rate_limit", 1)

    def login(address: str) -> int:
        body = {"tenant_slug": tenant.slug, "email": "nobody@example.com", "password": "wrong-password"}
        return client.post("/v1/staff/auth/login", json=body, headers={"x-vercel-forwarded-for": address}).status_code

    monkeypatch.delenv("VERCEL", raising=False)
    assert [login("198.51.100.1"), login("198.51.100.2")] == [401, 429]
    monkeypatch.setenv("VERCEL", "1")
    assert [login("198.51.100.1"), login("198.51.100.1"), login("198.51.100.2")] == [401, 429, 401]
