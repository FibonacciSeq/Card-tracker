"""Release expired reservations on a fixed interval."""

from __future__ import annotations

import logging
import time
from collections.abc import Callable

from sqlalchemy.orm import Session

from app.db import SessionLocal
from app.services.audit import purge_expired_audit_events
from app.services.card_requests import expire_due_quotes
from app.services.ratelimit import purge_expired as purge_expired_rate_limits
from app.services.reservations import expire_due_reservations, remind_about_waiting_requests
from app.services.stock_archive import purge_expired_archived_stock
from app.workers.notifications import send_queued_pushes

logger = logging.getLogger(__name__)
INTERVAL_SECONDS = 60


def _step(name: str, task: Callable[[Session], int]) -> int:
    """Run one clean-up job in its own session, so a failure cannot stop the others."""
    try:
        with SessionLocal() as db:
            count = task(db)
            send_queued_pushes(db)
            return count
    except Exception:
        logger.exception("Expiry step failed: %s", name)
        return 0


def run_once() -> int:
    count = _step("reservations", expire_due_reservations)
    reminded = _step("reminders", remind_about_waiting_requests)
    quotes = _step("quotes", expire_due_quotes)
    purged = _step("archived stock", purge_expired_archived_stock)
    logs_purged = _step("activity log", purge_expired_audit_events)
    _step("rate limits", purge_expired_rate_limits)
    if count:
        logger.info("Expired %s reservation(s)", count)
    if reminded:
        logger.info("Reminded %s shop(s) about waiting requests", reminded)
    if quotes:
        logger.info("Expired %s special-order quote(s)", quotes)
    if purged:
        logger.info("Deleted %s archived stock row(s) past retention", purged)
    if logs_purged:
        logger.info("Deleted %s activity log row(s) past retention", logs_purged)
    return count


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    from app.workers import ensure_schema_ready

    ensure_schema_ready()
    logger.info("Reservation expiry worker started")
    while True:
        try:
            run_once()
        except Exception:
            logger.exception("Expiry worker failed")
        time.sleep(INTERVAL_SECONDS)


if __name__ == "__main__":  # pragma: no cover - process entry point
    main()
