"""Internal endpoints invoked by Vercel Schedules."""

from __future__ import annotations

import hmac

from fastapi import APIRouter, Header, HTTPException, status

from app.config import settings

router = APIRouter(prefix="/internal/jobs", tags=["internal"])


def _authorize(authorization: str | None) -> None:
    secret = settings.cron_secret
    if not secret:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")
    if not authorization or not hmac.compare_digest(authorization, f"Bearer {secret}"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")


@router.post("/expiry")
def run_expiry(authorization: str | None = Header(default=None)) -> dict[str, int]:
    _authorize(authorization)
    from app.workers.expiry import run_once

    return {"released": run_once()}


@router.post("/notifications")
def run_notifications(authorization: str | None = Header(default=None)) -> dict[str, int]:
    _authorize(authorization)
    from app.workers.notifications import run_once

    return {"delivered": run_once()}


@router.post("/scryfall-pricing")
def run_scryfall_pricing(authorization: str | None = Header(default=None)) -> dict[str, object]:
    _authorize(authorization)
    from app.workers.scryfall_pricing import run_once

    updated, repriced, failed = run_once()
    return {"updated": updated, "repriced": repriced, "failed": failed}
