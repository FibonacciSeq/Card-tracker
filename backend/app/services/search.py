"""Shared free-text search helpers for card catalogs.

Search input is split into whitespace-separated terms so padded input and
multi-word queries still match card names, set names, and collector numbers.
Every term must match at least one searched column.
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from sqlalchemy import and_, case, func, or_
from sqlalchemy.sql.elements import ColumnElement

ESCAPE = "\\"


def _like_needle(term: str) -> str:
    escaped = term.replace(ESCAPE, ESCAPE * 2).replace("%", f"{ESCAPE}%").replace("_", f"{ESCAPE}_")
    return f"%{escaped}%"


def card_search_predicate(
    query: str | None,
    columns: Sequence[Any],
) -> ColumnElement[bool] | None:
    """Build a portable substring predicate for card search fields.

    `None` means no usable terms were supplied, so the caller should leave the
    query unfiltered. Wildcards in user input are escaped rather than treated
    as SQL `LIKE` operators.
    """
    terms = [term for term in (query or "").strip().lower().split() if term]
    if not terms:
        return None
    lowered = [func.lower(column) for column in columns]
    return and_(*(or_(*(column.like(_like_needle(term), escape=ESCAPE) for column in lowered)) for term in terms))


def card_name_rank(query: str | None, name_column: Any) -> ColumnElement[int]:
    """Sort key that puts exact names first, then names starting with the query.

    Without it a short name such as "Opt" is lost behind every "Adoption".
    """
    wanted = " ".join((query or "").lower().split())
    name = func.lower(name_column)
    return case(
        (name == wanted, 0),
        (name.like(_like_needle(wanted)[1:], escape=ESCAPE), 1),
        else_=2,
    )
