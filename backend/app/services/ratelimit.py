"""Rate limiter for sign-in, one-time codes, and public creation endpoints.

On PostgreSQL the attempts are counted in the ``rate_limits`` table, so every
API instance shares them. SQLite (development and tests) counts in memory.
"""

from __future__ import annotations

import hashlib
import logging
import math
import os
import threading
import time
from collections import deque
from datetime import datetime, timedelta
from typing import cast

from fastapi import HTTPException, Request, status
from sqlalchemy import Engine, case, delete, select
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app import models
from app.config import settings
from app.db import engine
from app.timeutils import as_utc

logger = logging.getLogger(__name__)


class SlidingWindowLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def hit(
        self,
        key: str,
        *,
        limit: int,
        window_seconds: float,
        now: float | None = None,
    ) -> float | None:
        """Record an attempt. Returns None when allowed, else seconds to wait."""
        if limit <= 0:
            return None

        current = time.monotonic() if now is None else now
        cutoff = current - window_seconds
        with self._lock:
            bucket = self._hits.setdefault(key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                return max(0.0, bucket[0] + window_seconds - current)
            bucket.append(current)
            return None

    def peek(
        self,
        key: str,
        *,
        limit: int,
        window_seconds: float,
        now: float | None = None,
    ) -> float | None:
        """Like ``hit`` without recording an attempt."""
        if limit <= 0:
            return None
        current = time.monotonic() if now is None else now
        with self._lock:
            recent = [hit for hit in self._hits.get(key, ()) if hit > current - window_seconds]
        return max(0.0, recent[0] + window_seconds - current) if len(recent) >= limit else None

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


def _seconds_left(expires_at: datetime, now: datetime) -> float:
    return max(0.0, (cast(datetime, as_utc(expires_at)) - now).total_seconds())


class DatabaseLimiter:
    """Counts attempts in the database, in a window that opens with the first one.

    Each attempt is its own short transaction: it must count even when the
    request it belongs to fails. If the table cannot be reached, this instance
    falls back to counting in memory instead of refusing every sign-in.
    """

    def __init__(self, bind: Engine) -> None:
        self._bind = bind
        self._fallback = SlidingWindowLimiter()

    @staticmethod
    def _hash(key: str) -> str:
        return hashlib.sha256(key.encode("utf-8")).hexdigest()

    def hit(self, key: str, *, limit: int, window_seconds: float) -> float | None:
        """Record an attempt. Returns None when allowed, else seconds to wait."""
        if limit <= 0:
            return None
        now = models.utcnow()
        fresh = now + timedelta(seconds=window_seconds)
        insert = postgresql.insert if self._bind.dialect.name == "postgresql" else sqlite.insert
        ended = models.RateLimit.expires_at <= now
        statement = (
            insert(models.RateLimit)
            .values(key=self._hash(key), hits=1, expires_at=fresh)
            .on_conflict_do_update(
                index_elements=[models.RateLimit.key],
                set_={
                    # Stops one past the limit, so a flood cannot overflow the counter.
                    "hits": case(
                        (ended, 1),
                        (models.RateLimit.hits > limit, models.RateLimit.hits),
                        else_=models.RateLimit.hits + 1,
                    ),
                    "expires_at": case((ended, fresh), else_=models.RateLimit.expires_at),
                },
            )
            .returning(models.RateLimit.hits, models.RateLimit.expires_at)
        )
        try:
            with self._bind.begin() as connection:
                hits, expires_at = connection.execute(statement).one()
        except SQLAlchemyError:
            logger.exception("Rate limits are not shared: the database could not count an attempt")
            return self._fallback.hit(key, limit=limit, window_seconds=window_seconds)
        return _seconds_left(expires_at, now) if hits > limit else None

    def peek(self, key: str, *, limit: int, window_seconds: float) -> float | None:
        """Like ``hit`` without recording an attempt."""
        if limit <= 0:
            return None
        now = models.utcnow()
        statement = select(models.RateLimit.expires_at).where(
            models.RateLimit.key == self._hash(key),
            models.RateLimit.hits >= limit,
            models.RateLimit.expires_at > now,
        )
        try:
            with self._bind.connect() as connection:
                expires_at = connection.scalar(statement)
        except SQLAlchemyError:
            logger.exception("Rate limits are not shared: the database could not be read")
            return self._fallback.peek(key, limit=limit, window_seconds=window_seconds)
        return None if expires_at is None else _seconds_left(expires_at, now)

    def reset(self) -> None:
        self._fallback.reset()
        with self._bind.begin() as connection:
            connection.execute(delete(models.RateLimit))


def purge_expired(db: Session) -> int:
    """Delete counters whose window has ended."""
    expired = db.scalars(
        delete(models.RateLimit)
        .where(models.RateLimit.expires_at <= models.utcnow())
        .returning(models.RateLimit.key)
        .execution_options(synchronize_session=False)
    ).all()
    db.commit()
    return len(expired)


def build_limiter(bind: Engine) -> SlidingWindowLimiter | DatabaseLimiter:
    return DatabaseLimiter(bind) if bind.dialect.name == "postgresql" else SlidingWindowLimiter()


limiter = build_limiter(engine)


def client_address(request: Request) -> str:
    # Vercel's proxy sets this header itself and discards one sent by a client.
    # Anywhere else the header could be forged, so it is ignored.
    if os.environ.get("VERCEL") and (address := request.headers.get("x-vercel-forwarded-for")):
        return address
    return request.client.host if request.client else "unknown"


def client_key(request: Request, scope: str, extra: str = "") -> str:
    host = client_address(request)
    return f"{scope}:{host}:{extra}" if extra else f"{scope}:{host}"


_TOO_MANY = "Too many attempts. Please wait a moment and try again."


def _too_many(retry_after: float) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_429_TOO_MANY_REQUESTS,
        detail=_TOO_MANY,
        headers={"Retry-After": str(max(1, math.ceil(retry_after)))},
    )


class FailureGuard:
    """Stops password guessing against one account, whatever address it comes from.

    ``enforce`` counts per client address, so an attacker using many addresses
    is never slowed down by it. Only wrong passwords count here, which keeps a
    customer who signs in normally from ever being blocked.
    """

    def __init__(self, scope: str, account: str) -> None:
        self._key = f"{scope}-failures:{account}"

    def check(self) -> None:
        retry_after = limiter.peek(
            self._key,
            limit=settings.login_failure_limit,
            window_seconds=settings.login_failure_window_seconds,
        )
        if retry_after is not None:
            raise _too_many(retry_after)

    def record(self) -> None:
        limiter.hit(
            self._key,
            limit=settings.login_failure_limit,
            window_seconds=settings.login_failure_window_seconds,
        )


def enforce(
    request: Request,
    *,
    scope: str,
    limit: int,
    window_seconds: float,
    extra: str = "",
) -> None:
    retry_after = limiter.hit(
        client_key(request, scope, extra),
        limit=limit,
        window_seconds=window_seconds,
    )
    if retry_after is not None:
        raise _too_many(retry_after)
