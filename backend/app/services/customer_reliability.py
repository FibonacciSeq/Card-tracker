"""Staff-only customer reliability summaries.

The score is deliberately not a rating: it derives neutral counts from the
tenant's own reservation history. Expiries before shop confirmation and staff
cancellations are never counted against the customer.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models, schemas
from app.constants import (
    RELIABILITY_FREQUENT_CANCELS,
    RELIABILITY_FREQUENT_RATE,
    RELIABILITY_MIN_SAMPLE,
    RELIABILITY_WINDOW_DAYS,
)


def summarize(
    db: Session,
    *,
    tenant_id: uuid.UUID,
    customer_id: uuid.UUID | None,
    now: datetime | None = None,
) -> schemas.CustomerReliabilityOut:
    """Summarize the last 30 days for one customer in one shop."""
    current = now or datetime.now(UTC)
    since = current - timedelta(days=RELIABILITY_WINDOW_DAYS)
    counts = {
        "total": 0,
        "completed": 0,
        "customer_cancelled": 0,
        "confirmed_then_expired": 0,
        "staff_cancelled": 0,
        "expired_before_confirm": 0,
    }
    if customer_id is not None:
        rows = db.execute(
            select(
                models.Reservation.status,
                models.Reservation.cancel_source,
                models.Reservation.confirmed_at,
            ).where(
                models.Reservation.tenant_id == tenant_id,
                models.Reservation.customer_id == customer_id,
                models.Reservation.created_at >= since,
            )
        ).all()
        for status, source, confirmed_at in rows:
            counts["total"] += 1
            if status == "COMPLETED":
                counts["completed"] += 1
            elif status == "CANCELLED":
                if source == "CUSTOMER":
                    counts["customer_cancelled"] += 1
                elif source == "STAFF":
                    counts["staff_cancelled"] += 1
            elif status == "EXPIRED":
                if confirmed_at is not None:
                    counts["confirmed_then_expired"] += 1
                else:
                    counts["expired_before_confirm"] += 1

    cancelled = counts["customer_cancelled"]
    rate = cancelled / counts["total"] if counts["total"] else 0.0
    if counts["total"] < RELIABILITY_MIN_SAMPLE:
        label = "NEW"
    elif cancelled == 0 and counts["confirmed_then_expired"] == 0:
        label = "RELIABLE"
    elif cancelled >= RELIABILITY_FREQUENT_CANCELS or rate >= RELIABILITY_FREQUENT_RATE:
        label = "FREQUENT_CANCELLATIONS"
    else:
        label = "SOME_CANCELLATIONS"

    return schemas.CustomerReliabilityOut(
        window_days=RELIABILITY_WINDOW_DAYS,
        label=label,
        **counts,
    )
