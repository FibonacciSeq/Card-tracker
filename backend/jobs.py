"""Scheduled background jobs for Vercel Hobby deployments.

These call the existing worker run_once() functions on a 15-minute cadence.
OTP delivery is inlined in the API request path; this schedule handles
reservation expiries, notification retries/push, and nightly Scryfall refresh.
"""

from __future__ import annotations

try:
    from vercel.schedules import schedule
except Exception:  # pragma: no cover - package is installed in Vercel builds

    def schedule(*args, **kwargs):  # type: ignore[no-redef]
        def decorator(fn):
            return fn

        return decorator


@schedule(cron="*/15 * * * *", name="expiry")
def expiry_job() -> None:
    from app.workers.expiry import run_once

    run_once()


@schedule(cron="*/15 * * * *", name="notifications")
def notifications_job() -> None:
    from app.workers.notifications import run_once

    run_once()


@schedule(cron="0 2 * * *", name="scryfall-pricing")
def scryfall_pricing_job() -> None:
    from app.workers.scryfall_pricing import run_once

    run_once()
