"""Staff catalog search routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import models, schemas, serializers
from app.constants import (
    STAFF_CARD_SEARCH_MAX_PAGE_SIZE,
    STAFF_CARD_SEARCH_PAGE_SIZE,
)
from app.db import get_db
from app.deps import get_current_staff
from app.services.search import card_name_rank, card_search_predicate

router = APIRouter()


@router.get("/cards", response_model=list[schemas.CardOut])
def search_cards(
    query: str | None = Query(default=None, max_length=200),
    limit: int = Query(default=STAFF_CARD_SEARCH_PAGE_SIZE, ge=1, le=STAFF_CARD_SEARCH_MAX_PAGE_SIZE),
    user: models.User = Depends(get_current_staff),
    db: Session = Depends(get_db),
):
    stmt = (
        select(models.Card)
        .order_by(
            card_name_rank(query, models.Card.name),
            func.lower(models.Card.name),
            func.lower(models.Card.set_name),
            models.Card.collector_number,
            models.Card.id,
        )
        .limit(limit)
    )
    predicate = card_search_predicate(
        query,
        (models.Card.name, models.Card.set_name, models.Card.collector_number),
    )
    if predicate is not None:
        stmt = stmt.where(predicate)
    return [serializers.card_out(card) for card in db.scalars(stmt).all()]
