"""Staff/owner API."""

from __future__ import annotations

from fastapi import APIRouter

from app.api.staff import (
    auth,
    card_requests,
    catalog,
    dashboard,
    notifications,
    reservations,
    settings,
    stock,
    team,
)
from app.api.staff.common import (
    MAX_IMPORT_BYTES,
    _active_owner_count,
    _day_start,
    _get_shop_user,
    _staff_tenant,
    _tenant,
)

__all__ = [
    "MAX_IMPORT_BYTES",
    "_active_owner_count",
    "_day_start",
    "_get_shop_user",
    "_staff_tenant",
    "_tenant",
    "router",
]

router = APIRouter(prefix="/v1/staff", tags=["staff"])

for module in (
    auth,
    notifications,
    team,
    catalog,
    stock,
    reservations,
    card_requests,
    dashboard,
    settings,
):
    router.include_router(module.router)
