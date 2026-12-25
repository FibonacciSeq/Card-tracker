"""Backfill finish data for Scryfall cards from the saved catalog file.

The normal importer stores finish information in ``cards.raw``. Older imports
created before that behavior may have empty ``raw`` values, so this command
reads the downloaded Scryfall JSONL file and updates only the finish data.
"""

from __future__ import annotations

import argparse
import json
import logging
from pathlib import Path

from sqlalchemy import select

from app.cli.import_scryfall import _card_finishes
from app.db import SessionLocal
from app.models import Card

logger = logging.getLogger(__name__)


def run(path: Path, batch_size: int) -> int:
    finishes_by_id: dict[str, list[str]] = {}

    with path.open("r", encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except json.JSONDecodeError:
                logger.warning("Skipping malformed JSON line")
                continue
            if "id" not in obj:
                continue
            finishes = _card_finishes(obj)
            if finishes:
                finishes_by_id[str(obj["id"])] = finishes

    updated = 0
    with SessionLocal() as db:
        for card in db.scalars(select(Card).where(Card.provider == "scryfall")):
            current_finishes = finishes_by_id.get(str(card.provider_card_id))
            if not current_finishes:
                continue
            raw = card.raw if isinstance(card.raw, dict) else {}
            if raw.get("finishes") == current_finishes:
                continue
            card.raw = {**raw, "finishes": current_finishes}
            updated += 1
            if updated % batch_size == 0:
                db.commit()
                logger.info("Updated %s cards", updated)
        db.commit()

    logger.info("Done: %s finish records updated", updated)
    return updated


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--path", type=Path, required=True, help="Scryfall JSONL file")
    parser.add_argument("--batch", type=int, default=500, help="Commit every N updates")
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    if not args.path.exists():
        raise SystemExit(f"File not found: {args.path}")
    run(args.path, args.batch)


if __name__ == "__main__":  # pragma: no cover - process entry point
    main()
