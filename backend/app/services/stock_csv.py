"""CSV import and export for shop stock.

Vendors keep their inventory in spreadsheets, so this is the difference between
a five-minute onboarding and typing thousands of rows by hand.

The exported file is the import template: round-tripping it is safe. Import
matches on card identity plus variant (finish/condition/language) and treats the
`quantity` column as the absolute on-hand count, recording an IMPORT movement
for the difference so the ledger stays truthful.

`exported_quantity` is the count at the time of the export. It lets the import
see cards that were sold or counted since, so an old file does not undo that.
"""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass, replace
from decimal import ROUND_CEILING, ROUND_HALF_UP, Decimal, InvalidOperation

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app import models
from app.constants import CONDITION_ALIASES, CONDITIONS, FINISHES, MAX_STOCK_IMPORT_ROWS
from app.services import favorite_shops, restock, stock_archive

COLUMNS = [
    "card_name",
    "set_code",
    "collector_number",
    "finish",
    "condition",
    "language",
    "quantity",
    "price",
    "currency",
    "is_online",
    "available",
    "exported_quantity",
]

REQUIRED_COLUMNS = {"set_code", "collector_number", "quantity"}

HEADER_ALIASES = {
    "name": "card_name",
    "set code": "set_code",
    "collector number": "collector_number",
    "foil": "finish",
    "purchase price": "purchase_price",
    "purchase price currency": "currency",
}

TRUE_VALUES = {"true", "yes", "1", "y"}
FALSE_VALUES = {"false", "no", "0", "n"}

MAX_ROWS = MAX_STOCK_IMPORT_ROWS


@dataclass
class ImportRow:
    line: int
    set_code: str
    collector_number: str
    card_name: str
    finish: str
    condition: str
    language: str
    quantity: int
    price_minor: int
    currency: str
    is_online: bool
    uses_pricing_rules: bool = False
    # Empty for lists that did not come from this app.
    exported_quantity: int | None = None


@dataclass
class RowError:
    row: int
    message: str
    field: str | None = None


@dataclass
class CountChange:
    card: models.Card
    row: ImportRow
    before: int
    after: int


class CsvFormatError(Exception):
    """The file as a whole cannot be processed (missing header, too big, ...)."""


def export_rows(db: Session, tenant_id, *, archived: bool = False) -> list[dict[str, str]]:
    stmt = (
        select(models.Stock, models.Card)
        .join(models.Card, models.Card.id == models.Stock.card_id)
        .where(models.Stock.tenant_id == tenant_id)
        .order_by(func.lower(models.Card.name), models.Stock.finish, models.Stock.condition, models.Stock.language)
    )
    if archived:
        stmt = stmt.where(models.Stock.archived_at.is_not(None))
    else:
        stmt = stmt.where(models.Stock.archived_at.is_(None))
    rows: list[dict[str, str]] = []
    for stock, card in db.execute(stmt).all():
        rows.append(
            {
                "card_name": card.name,
                "set_code": card.set_code.upper(),
                "collector_number": card.collector_number,
                "finish": stock.finish,
                "condition": stock.condition,
                "language": stock.language,
                "quantity": str(stock.quantity),
                "price": f"{Decimal(stock.price_minor) / 100:.2f}",
                "currency": stock.currency,
                "is_online": "true" if stock.is_online else "false",
                "available": str(max(0, stock.quantity - stock.reserved)),
                "exported_quantity": str(stock.quantity),
            }
        )
    return rows


def render_csv(rows: list[dict[str, str]]) -> str:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=COLUMNS, lineterminator="\n")
    writer.writeheader()
    for row in rows:
        writer.writerow({column: row.get(column, "") for column in COLUMNS})
    return buffer.getvalue()


def parse_csv(text: str, tenant_currency: str) -> tuple[list[ImportRow], list[RowError]]:
    # Excel saves UTF-8 with a BOM; strip it so the first header matches.
    text = text.lstrip("\ufeff")
    try:
        reader = csv.DictReader(io.StringIO(text))
        fieldnames = []
        for name in reader.fieldnames or []:
            normalized = (name or "").strip().lower()
            fieldnames.append(HEADER_ALIASES.get(normalized, normalized))
    except csv.Error as exc:
        raise CsvFormatError("The file is not readable as CSV.") from exc

    if not fieldnames:
        raise CsvFormatError("The file is empty. Export your stock first to get the template.")
    if len(fieldnames) != len(set(fieldnames)):
        raise CsvFormatError("The file contains duplicate columns after header normalization.")
    missing = REQUIRED_COLUMNS - set(fieldnames)
    if "price" not in fieldnames and "purchase_price" not in fieldnames:
        missing.add("price or purchase price")
    if "price" in fieldnames and "purchase_price" in fieldnames:
        raise CsvFormatError("Include either a stock price or a purchase price column, not both.")
    if missing:
        raise CsvFormatError(f"Missing required column(s): {', '.join(sorted(missing))}.")

    reader.fieldnames = fieldnames
    rows: list[ImportRow] = []
    errors: list[RowError] = []
    seen: set[tuple[str, str, str, str, str]] = set()

    for index, raw in enumerate(reader, start=2):  # row 2 is the first data row in a spreadsheet
        if index - 1 > MAX_ROWS:
            raise CsvFormatError(f"Files are limited to {MAX_ROWS} rows. Split the import into batches.")
        if not any((value or "").strip() for value in raw.values()):
            continue

        parsed, row_errors = _parse_row(index, raw, tenant_currency)
        if row_errors:
            errors.extend(row_errors)
            continue
        assert parsed is not None
        key = (
            parsed.set_code.upper(),
            parsed.collector_number.upper(),
            parsed.finish,
            parsed.condition,
            parsed.language,
        )
        if key in seen:
            errors.append(RowError(index, "Duplicate row for the same card and variant in this file."))
            continue
        seen.add(key)
        rows.append(parsed)

    return rows, errors


def _parse_row(line: int, raw: dict[str, str | None], tenant_currency: str) -> tuple[ImportRow | None, list[RowError]]:
    errors: list[RowError] = []

    def value(name: str) -> str:
        return (raw.get(name) or "").strip()

    set_code = value("set_code")
    if not set_code:
        errors.append(RowError(line, "set_code is required.", "set_code"))
    collector_number = value("collector_number")
    if not collector_number:
        errors.append(RowError(line, "collector_number is required.", "collector_number"))

    finish = value("finish").lower() or "nonfoil"
    if finish == "normal":
        finish = "nonfoil"
    if finish not in FINISHES:
        errors.append(RowError(line, f"finish must be one of {', '.join(sorted(FINISHES))}.", "finish"))

    raw_condition = value("condition").lower().replace("-", "_").replace(" ", "_")
    condition = CONDITION_ALIASES.get(raw_condition, raw_condition.upper()) or "NM"
    if condition not in CONDITIONS:
        errors.append(RowError(line, f"condition must be one of {', '.join(sorted(CONDITIONS))}.", "condition"))

    language = (value("language") or "en").lower()
    if not language.isalpha() or not 2 <= len(language) <= 5:
        errors.append(RowError(line, "language must be a short code such as en.", "language"))

    quantity = 0
    raw_quantity = value("quantity")
    try:
        quantity = int(raw_quantity)
        if quantity < 0:
            raise ValueError
    except ValueError:
        errors.append(RowError(line, "quantity must be a whole number of zero or more.", "quantity"))

    price_minor = 0
    uses_pricing_rules = "purchase_price" in raw
    price_field = "purchase_price" if uses_pricing_rules else "price"
    raw_price = value(price_field).replace(",", ".") if value(price_field) else ""
    try:
        price = Decimal(raw_price)
        if price < 0:
            raise ValueError
        if -price.as_tuple().exponent > 2:  # type: ignore[operator]
            raise InvalidOperation
        price_minor = int(price * 100)
        if price_minor > 2_147_483_647:
            raise ValueError
    except (InvalidOperation, ValueError):
        errors.append(RowError(line, "price must be a positive amount with at most two decimals.", "price"))

    currency = (value("currency") or tenant_currency).upper()
    if len(currency) != 3 or not currency.isalpha():
        errors.append(RowError(line, "currency must be a three-letter code such as EUR.", "currency"))
    elif not uses_pricing_rules and currency != tenant_currency.upper():
        errors.append(RowError(line, f"currency must be {tenant_currency} for this shop.", "currency"))

    is_online = True
    raw_online = value("is_online").lower()
    if raw_online:
        if raw_online in TRUE_VALUES:
            is_online = True
        elif raw_online in FALSE_VALUES:
            is_online = False
        else:
            errors.append(RowError(line, "is_online must be true or false.", "is_online"))

    if errors:
        return None, errors

    return (
        ImportRow(
            line=line,
            set_code=set_code,
            collector_number=collector_number,
            card_name=value("card_name"),
            finish=finish,
            condition=condition,
            language=language,
            quantity=quantity,
            price_minor=price_minor,
            currency=currency,
            is_online=is_online,
            uses_pricing_rules=uses_pricing_rules,
            exported_quantity=int(exported) if (exported := value("exported_quantity")).isdecimal() else None,
        ),
        [],
    )


def calculate_sale_price(
    purchase_price_minor: int,
    exchange_rate: Decimal,
    pricing: dict[str, int],
) -> int:
    """Convert purchase cost, then apply the shop's fixed-price/markup rules."""
    converted_minor = int(
        (Decimal(purchase_price_minor) * exchange_rate).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
    )
    threshold_minor = pricing["threshold_minor"]
    if converted_minor < threshold_minor:
        return pricing["fixed_price_minor"]

    marked_up_minor = int(
        (Decimal(converted_minor) * Decimal(100 + pricing["markup_percent"]) / Decimal(100)).quantize(
            Decimal("1"), rounding=ROUND_CEILING
        )
    )
    rounded_minor = (marked_up_minor // 1000 + 1) * 1000
    if rounded_minor > 2_147_483_647:
        raise ValueError("Calculated sale price exceeds the supported range.")
    return rounded_minor


def price_purchase_rows(
    rows: list[ImportRow],
    target_currency: str,
    rates: dict[str, Decimal],
    pricing: dict[str, int],
) -> list[ImportRow]:
    priced_rows: list[ImportRow] = []
    for row in rows:
        if not row.uses_pricing_rules:
            priced_rows.append(row)
            continue
        rate = rates[row.currency.upper()]
        price_minor = calculate_sale_price(row.price_minor, rate, pricing)
        priced_rows.append(
            replace(
                row,
                price_minor=price_minor,
                currency=target_currency.upper(),
                uses_pricing_rules=False,
            )
        )
    return priced_rows


def apply_rows(
    db: Session,
    tenant: models.Tenant,
    actor_id,
    rows: list[ImportRow],
    *,
    dry_run: bool,
    follows_market: bool = False,
) -> tuple[int, int, int, list[RowError], list[CountChange]]:
    """Apply parsed rows and return (created, updated, unchanged, errors, count changes).

    ``follows_market``: the shop's prices follow Scryfall, so prices it chose to
    keep stay as they are.
    """
    errors: list[RowError] = []
    changes: list[CountChange] = []
    created = updated = unchanged = 0

    set_codes = {row.set_code.upper() for row in rows}
    cards_by_key: dict[tuple[str, str], models.Card] = {}
    if set_codes:
        cards = db.scalars(select(models.Card).where(func.upper(models.Card.set_code).in_(set_codes))).all()
        for catalog_card in cards:
            cards_by_key[(catalog_card.set_code.upper(), catalog_card.collector_number.upper())] = catalog_card

    stock_stmt = select(models.Stock).where(models.Stock.tenant_id == tenant.id)
    if not dry_run:
        # A hold or sale made during the import waits, in the order holds lock cards too.
        stock_stmt = stock_stmt.order_by(models.Stock.id).with_for_update()
    stock_rows = db.scalars(stock_stmt).all()
    stock_by_key: dict[tuple, models.Stock] = {
        (stock.card_id, stock.finish, stock.condition, stock.language): stock for stock in stock_rows
    }

    arrived: list[models.Stock] = []
    for row in rows:
        card = cards_by_key.get((row.set_code.upper(), row.collector_number.upper()))
        if card is None:
            errors.append(
                RowError(
                    row.line,
                    f"No catalog card for {row.set_code.upper()} #{row.collector_number}. "
                    "Check the set code and collector number.",
                    "set_code",
                )
            )
            continue

        key = (card.id, row.finish, row.condition, row.language)
        stock = stock_by_key.get(key)

        if stock is None:
            created += 1
            if dry_run:
                continue
            stock = models.Stock(
                tenant_id=tenant.id,
                card_id=card.id,
                finish=row.finish,
                condition=row.condition,
                language=row.language,
                quantity=row.quantity,
                reserved=0,
                price_minor=row.price_minor,
                currency=row.currency,
                is_online=row.is_online,
            )
            db.add(stock)
            db.flush()
            stock_archive.archive_if_empty(stock)
            stock_by_key[key] = stock
            if row.quantity:
                db.add(_movement(tenant.id, stock, actor_id, row.quantity, "CSV import: new card"))
            arrived.append(stock)
            continue

        quantity = row.quantity
        if row.exported_quantity is not None and stock.quantity not in (quantity, row.exported_quantity):
            if quantity != row.exported_quantity:
                errors.append(
                    RowError(
                        row.line,
                        f"{card.name}: the count changed from {row.exported_quantity} to {stock.quantity} after this "
                        "list was exported. Correct it in your stock.",
                        "quantity",
                    )
                )
                continue
            # Nobody edited this count in the file, so what happened since is right.
            quantity = stock.quantity
            if quantity == 0:
                unchanged += 1
                continue

        if quantity < stock.reserved:
            errors.append(
                RowError(
                    row.line,
                    f"quantity would drop below the {stock.reserved} reserved copies.",
                    "quantity",
                )
            )
            continue

        restore = stock.archived_at is not None
        price_minor = stock.price_minor if follows_market and stock.keep_price else row.price_minor
        if (
            not restore
            and stock.quantity == quantity
            and stock.price_minor == price_minor
            and stock.is_online == row.is_online
        ):
            unchanged += 1
            continue

        updated += 1
        delta = quantity - stock.quantity
        if delta:
            changes.append(CountChange(card, row, stock.quantity, quantity))
        if dry_run:
            continue

        if delta > 0 or restore or (row.is_online and not stock.is_online):
            arrived.append(stock)
        stock.archived_at = None
        stock.quantity = quantity
        stock.price_minor = price_minor
        stock.is_online = row.is_online
        stock.updated_at = models.utcnow()
        stock_archive.archive_if_empty(stock)
        if delta:
            db.add(
                _movement(tenant.id, stock, actor_id, delta, "CSV import: restored card" if restore else "CSV import")
            )

    for stock in arrived:
        restock.notify_waiting(db, tenant, stock, new_arrival=False)
    favorite_shops.notify_arrivals(db, tenant, arrived)

    return created, updated, unchanged, errors, changes


def _movement(tenant_id, stock: models.Stock, actor_id, delta: int, reason: str) -> models.StockMovement:
    return models.StockMovement(
        tenant_id=tenant_id,
        stock_id=stock.id,
        kind="IMPORT",
        on_hand_delta=delta,
        reserved_delta=0,
        on_hand_after=stock.quantity,
        reserved_after=stock.reserved,
        actor_id=actor_id,
        reason=reason,
    )
