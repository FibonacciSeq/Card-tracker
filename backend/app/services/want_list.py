"""Parse and match customer want lists (TXT/CSV) against the card catalog."""

from __future__ import annotations

import csv
import io
import operator
import re
import uuid
from dataclasses import dataclass, field
from functools import reduce

from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session, contains_eager

from app import models
from app.constants import TENANT_ACTIVE_STATUSES
from app.db import set_tenant_context

MAX_WANT_LIST_ROWS = 200
MAX_CANDIDATES = 5
# Basic lands can be stocked in hundreds of printings; totals still count them all.
MAX_LISTED_STOCK = 100

_HEADER_ALIASES = {
    "qty": "quantity",
    "quantity": "quantity",
    "count": "quantity",
    "name": "name",
    "card": "name",
    "card_name": "name",
    "card name": "name",
    "set": "set_code",
    "set_code": "set_code",
    "set code": "set_code",
    "edition": "set_code",
    "collector": "collector_number",
    "collector_number": "collector_number",
    "collector number": "collector_number",
    "number": "collector_number",
    "finish": "finish",
    "condition": "condition",
    "language": "language",
    "lang": "language",
}

_QTY_PREFIX = re.compile(r"^\s*(?P<qty>\d+)\s*(?:x|X)?\s+(?P<rest>.+?)\s*$")
_SET_COLLECTOR_SUFFIX = re.compile(
    r"^(?P<name>.+?)\s*[\(\[]\s*(?P<set>[A-Za-z0-9]{2,10})\s*[\)\]]\s*(?P<collector>[A-Za-z0-9][A-Za-z0-9\-]*)\s*$"
)


@dataclass(slots=True)
class WantListRow:
    line: int
    raw: str
    quantity: int = 1
    name: str = ""
    set_code: str = ""
    collector_number: str = ""
    finish: str = ""
    condition: str = ""
    language: str = ""
    error: str | None = None


@dataclass(slots=True)
class MatchCandidate:
    card: models.Card


@dataclass(slots=True)
class MatchResult:
    row: WantListRow
    status: str  # matched | ambiguous | not_found | invalid
    candidates: list[models.Card] = field(default_factory=list)
    selected_card_id: str | None = None


def _clean(value: str | None) -> str:
    return (value or "").strip()


def _normalize_set_code(value: str | None) -> str:
    return _clean(value).upper()


def _normalize_collector(value: str | None) -> str:
    return _clean(value)


def _parse_quantity(value: str | None, default: int = 1) -> int | None:
    raw = _clean(value)
    if not raw:
        return default
    if not raw.isdigit():
        return None
    qty = int(raw)
    if qty < 1 or qty > 999:
        return None
    return qty


def parse_text_list(text: str) -> list[WantListRow]:
    rows: list[WantListRow] = []
    for idx, line in enumerate(text.splitlines(), start=1):
        raw = line.rstrip("\n").rstrip("\r")
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if len(rows) >= MAX_WANT_LIST_ROWS:
            rows.append(
                WantListRow(
                    line=idx,
                    raw=raw,
                    error=f"List is limited to {MAX_WANT_LIST_ROWS} rows.",
                )
            )
            break

        qty = 1
        rest = stripped
        m = _QTY_PREFIX.match(stripped)
        if m:
            parsed_qty = _parse_quantity(m.group("qty"))
            if parsed_qty is None:
                rows.append(WantListRow(line=idx, raw=raw, error="Invalid quantity."))
                continue
            qty = parsed_qty
            rest = m.group("rest").strip()

        name = rest
        set_code = ""
        collector_number = ""
        sm = _SET_COLLECTOR_SUFFIX.match(rest)
        if sm:
            name = sm.group("name").strip()
            set_code = _normalize_set_code(sm.group("set"))
            collector_number = _normalize_collector(sm.group("collector"))

        row = WantListRow(
            line=idx,
            raw=raw,
            quantity=qty,
            name=name,
            set_code=set_code,
            collector_number=collector_number,
        )
        # name is always non-empty here (qty-prefix requires rest; otherwise stripped is used)
        rows.append(row)
    return rows


def _normalize_headers(fieldnames: list[str | None]) -> list[str]:
    normalized: list[str] = []
    seen: set[str] = set()
    for name in fieldnames:
        key = _HEADER_ALIASES.get(_clean(name).lower())
        if not key:
            key = _clean(name).lower().replace(" ", "_")
        if key in seen and key:
            # keep duplicate marker; parser will reject below
            key = f"{key}__dup__{len(normalized)}"
        if key:
            seen.add(key)
        normalized.append(key)
    return normalized


def parse_csv_list(text: str) -> list[WantListRow]:
    rows: list[WantListRow] = []
    stripped = text.lstrip("\ufeff").lstrip("\n")
    if not stripped.strip():
        return rows

    reader = csv.DictReader(io.StringIO(stripped))
    fieldnames = _normalize_headers(list(reader.fieldnames or []))
    # detect duplicates after alias normalization
    seen: set[str] = set()
    for key in fieldnames:
        if not key:
            continue
        base = key.split("__dup__")[0]
        if base in seen:
            return [WantListRow(line=1, raw="", error=f"Duplicate CSV column: {base}.")]
        seen.add(base)

    has_name = "name" in seen
    has_set = "set_code" in seen
    has_collector = "collector_number" in seen
    if not has_name and not (has_set and has_collector):
        return [
            WantListRow(
                line=1,
                raw="",
                error="CSV must include a name column, or set_code and collector_number columns.",
            )
        ]

    for idx, raw_row in enumerate(reader, start=2):
        if len(rows) >= MAX_WANT_LIST_ROWS:
            rows.append(WantListRow(line=idx, raw="", error=f"List is limited to {MAX_WANT_LIST_ROWS} rows."))
            break

        row_dict: dict[str, str] = {}
        for alias_key, original in zip(fieldnames, reader.fieldnames or [], strict=False):
            key = alias_key.split("__dup__")[0]
            if not key:
                continue
            row_dict[key] = _clean((raw_row or {}).get(original))

        raw = ", ".join(f"{k}={v}" for k, v in row_dict.items() if v)
        if not any(v for v in row_dict.values()):
            continue

        qty = _parse_quantity(row_dict.get("quantity"), default=1)
        if qty is None:
            rows.append(WantListRow(line=idx, raw=raw, error="Invalid quantity."))
            continue

        row = WantListRow(
            line=idx,
            raw=raw,
            quantity=qty,
            name=_clean(row_dict.get("name")),
            set_code=_normalize_set_code(row_dict.get("set_code")),
            collector_number=_normalize_collector(row_dict.get("collector_number")),
            finish=_clean(row_dict.get("finish")).lower(),
            condition=_clean(row_dict.get("condition")).upper(),
            language=_clean(row_dict.get("language")).lower(),
        )
        if not row.name and not (row.set_code and row.collector_number):
            row.error = "Missing card name."
            rows.append(row)
            continue
        rows.append(row)

    return rows


def parse_want_list(text: str, fmt: str | None = None) -> list[WantListRow]:
    # Old spreadsheet exports use bare carriage returns, and PostgreSQL rejects
    # NUL characters; both would otherwise fail the whole request.
    text = text.replace("\x00", "").replace("\r\n", "\n").replace("\r", "\n")
    detected = (fmt or "").strip().lower()
    if detected not in {"txt", "csv"}:
        # Auto-detect: header-ish CSV with commas/semicolons in first non-empty line.
        first = ""
        for line in text.splitlines():
            if line.strip():
                first = line
                break
        lowered = first.lower()
        if ("," in first or ";" in first) and any(
            token in lowered for token in ["name", "card", "set_code", "collector", "qty", "quantity"]
        ):
            detected = "csv"
        else:
            detected = "txt"
    if detected == "csv":
        try:
            return parse_csv_list(text)
        except csv.Error:
            return [WantListRow(line=1, raw="", error="This CSV could not be read. Check the file and try again.")]
    return parse_text_list(text)


def _card_order():
    return (
        func.lower(models.Card.name),
        func.lower(models.Card.set_name),
        models.Card.collector_number,
        models.Card.id,
    )


def _find_exact_printing(db: Session, row: WantListRow) -> list[models.Card]:
    if not (row.set_code and row.collector_number):
        return []
    stmt = select(models.Card).where(
        func.lower(models.Card.set_code) == row.set_code.lower(),
        func.lower(models.Card.collector_number) == row.collector_number.lower(),
    )
    if row.name:
        stmt = stmt.where(func.lower(models.Card.name) == row.name.lower())
    return list(db.scalars(stmt.order_by(*_card_order()).limit(MAX_CANDIDATES)).all())


def _find_exact_name(db: Session, row: WantListRow) -> list[models.Card]:
    if not row.name:
        return []
    stmt = select(models.Card).where(func.lower(models.Card.name) == row.name.lower()).order_by(*_card_order())
    if row.set_code:
        # Narrow before limiting: a popular card has more printings than we list.
        in_set = stmt.where(func.lower(models.Card.set_code) == row.set_code.lower())
        cards = list(db.scalars(in_set.limit(MAX_CANDIDATES)).all())
        if cards:
            return cards
    return list(db.scalars(stmt.limit(MAX_CANDIDATES)).all())


def _find_suggestions(db: Session, row: WantListRow) -> list[models.Card]:
    if not row.name:
        return []
    needle = f"%{row.name.lower()}%"
    stmt = (
        select(models.Card)
        .where(func.lower(models.Card.name).like(needle))
        .order_by(*_card_order())
        .limit(MAX_CANDIDATES)
    )
    cards = list(db.scalars(stmt).all())
    if cards:
        return cards
    # Otherwise suggest names that share at least half of the longer words. Short
    # words such as "a" are part of nearly every name.
    terms = [term for term in dict.fromkeys(row.name.lower().split()) if len(term) > 2][:4]
    if not terms:
        return []
    found = (case((func.lower(models.Card.name).like(f"%{term}%"), 1), else_=0) for term in terms)
    hits = reduce(operator.add, found)
    stmt = (
        select(models.Card)
        .where(hits >= (len(terms) + 1) // 2)
        .order_by(hits.desc(), *_card_order())
        .limit(MAX_CANDIDATES)
    )
    return list(db.scalars(stmt).all())


def match_rows(db: Session, rows: list[WantListRow]) -> list[MatchResult]:
    results: list[MatchResult] = []
    for row in rows:
        if row.error:
            results.append(MatchResult(row=row, status="invalid", candidates=[]))
            continue

        exact = _find_exact_printing(db, row)
        if len(exact) == 1:
            results.append(
                MatchResult(
                    row=row,
                    status="matched",
                    candidates=exact,
                    selected_card_id=str(exact[0].id),
                )
            )
            continue
        if len(exact) > 1:
            results.append(MatchResult(row=row, status="ambiguous", candidates=exact))
            continue

        by_name = _find_exact_name(db, row)
        if len(by_name) == 1:
            results.append(
                MatchResult(
                    row=row,
                    status="matched",
                    candidates=by_name,
                    selected_card_id=str(by_name[0].id),
                )
            )
            continue
        if len(by_name) > 1:
            results.append(MatchResult(row=row, status="ambiguous", candidates=by_name[:MAX_CANDIDATES]))
            continue

        suggestions = _find_suggestions(db, row)
        if suggestions:
            results.append(MatchResult(row=row, status="not_found", candidates=suggestions))
        else:
            results.append(MatchResult(row=row, status="not_found", candidates=[]))
    return results


def _version_key(card: models.Card) -> str:
    """Identify a card across all of its printings."""
    return f"{card.game_code}:{card.name.lower()}"


def availability_for_cards(
    db: Session,
    *,
    items: list[dict],
    shop_slug: str | None = None,
) -> list[dict]:
    """Return per-card stock availability across active public shops.

    Each item: {card_id, any_version, quantity, finish, condition, language}.
    With `any_version`, every printing with the same name as the card counts.
    """
    if not items:
        return []

    requested_ids = {uuid.UUID(str(item["card_id"])) for item in items}
    cards_by_id = {
        str(card.id): card for card in db.scalars(select(models.Card).where(models.Card.id.in_(requested_ids)))
    }

    # Dedupe by printing, or by name when any version will do, while keeping the
    # requested quantity/filters (last wins for filters, sum qty).
    merged: dict[str, dict] = {}
    for item in items:
        card = cards_by_id.get(str(item["card_id"]))
        if card is None:
            continue
        any_version = bool(item.get("any_version"))
        key = _version_key(card) if any_version else str(card.id)
        if key not in merged:
            merged[key] = {
                "card": card,
                "any_version": any_version,
                "quantity": int(item.get("quantity") or 1),
                "finish": (item.get("finish") or None),
                "condition": (item.get("condition") or None),
                "language": (item.get("language") or None),
            }
        else:
            merged[key]["quantity"] += int(item.get("quantity") or 1)
            # keep explicit filters if provided
            for name in ("finish", "condition", "language"):
                if item.get(name):
                    merged[key][name] = item[name]

    if not merged:
        return []

    wanted_ids = [req["card"].id for req in merged.values() if not req["any_version"]]
    wanted_names = [req["card"].name.lower() for req in merged.values() if req["any_version"]]

    shops = (
        select(models.Tenant)
        .outerjoin(models.TenantSettings, models.TenantSettings.tenant_id == models.Tenant.id)
        .where(models.Tenant.status.in_(TENANT_ACTIVE_STATUSES))
    )
    if shop_slug:
        shops = shops.where(models.Tenant.slug == shop_slug)
    else:
        shops = shops.where(models.TenantSettings.directory_opt_in.is_(True))

    # The public session has no tenant, so each shop is entered explicitly;
    # otherwise row-level security hides all of its stock.
    rows: list[tuple[models.Stock, models.Tenant]] = []
    for tenant in db.scalars(shops).all():
        set_tenant_context(db, tenant.id)
        rows.extend(
            (stock, tenant)
            for stock in db.scalars(
                select(models.Stock)
                .join(models.Stock.card)
                .options(contains_eager(models.Stock.card))
                .where(
                    models.Stock.tenant_id == tenant.id,
                    or_(
                        models.Stock.card_id.in_(wanted_ids),
                        func.lower(models.Card.name).in_(wanted_names),
                    ),
                    models.Stock.archived_at.is_(None),
                    models.Stock.is_online.is_(True),
                    models.Stock.quantity > models.Stock.reserved,
                )
            )
        )
    rows.sort(key=lambda row: (row[0].price_minor, str(row[0].id)))

    grouped: dict[str, list[dict]] = {key: [] for key in merged}
    for stock, tenant in rows:
        # A list can ask for one printing and, on another line, for any version.
        for key in (str(stock.card_id), _version_key(stock.card)):
            req = merged.get(key)
            if req is None:
                continue
            if req["finish"] and stock.finish != req["finish"]:
                continue
            if req["condition"] and stock.condition != req["condition"]:
                continue
            if req["language"] and stock.language != req["language"]:
                continue
            grouped[key].append({"stock": stock, "card": stock.card, "tenant": tenant})

    result: list[dict] = []
    # preserve requested order
    for key, req in merged.items():
        matches = grouped[key]
        total_available = sum(m["stock"].quantity - m["stock"].reserved for m in matches)
        shop_ids = {str(m["tenant"].id) for m in matches}
        min_price = min((m["stock"].price_minor for m in matches), default=None)
        min_currency = None
        if min_price is not None:
            min_currency = next(m["stock"].currency for m in matches if m["stock"].price_minor == min_price)
        result.append(
            {
                "card": req["card"],
                "any_version": req["any_version"],
                "requested_quantity": req["quantity"],
                "total_available": total_available,
                "shop_count": len(shop_ids),
                "min_price_minor": min_price,
                "min_price_currency": min_currency,
                "matches": matches[:MAX_LISTED_STOCK],
            }
        )
    return result


def shops_with_cards(db: Session, card_ids: list[uuid.UUID]) -> list[tuple[models.Tenant, dict[uuid.UUID, uuid.UUID]]]:
    """Directory shops that can hold at least one of these exact printings now.

    Each shop comes with {card id: stock id of its cheapest available copy}, in
    the order the cards were asked for.
    """
    shops = (
        select(models.Tenant)
        .join(models.TenantSettings, models.TenantSettings.tenant_id == models.Tenant.id)
        .where(
            models.Tenant.status.in_(TENANT_ACTIVE_STATUSES),
            models.TenantSettings.directory_opt_in.is_(True),
        )
        .order_by(func.lower(models.Tenant.name), models.Tenant.slug)
    )
    found: list[tuple[models.Tenant, dict[uuid.UUID, uuid.UUID]]] = []
    for tenant in db.scalars(shops).all():
        # As above: row-level security hides stock until the shop is entered.
        set_tenant_context(db, tenant.id)
        rows = db.execute(
            select(models.Stock.card_id, models.Stock.id)
            .where(
                models.Stock.tenant_id == tenant.id,
                models.Stock.card_id.in_(card_ids),
                models.Stock.archived_at.is_(None),
                models.Stock.is_online.is_(True),
                models.Stock.quantity > models.Stock.reserved,
            )
            .order_by(models.Stock.price_minor, models.Stock.id)
        ).all()
        cheapest: dict[uuid.UUID, uuid.UUID] = {}
        for card_id, stock_id in rows:
            cheapest.setdefault(card_id, stock_id)
        if cheapest:
            found.append((tenant, {card_id: cheapest[card_id] for card_id in card_ids if card_id in cheapest}))
    return found
