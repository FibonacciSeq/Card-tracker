"""Background workers."""

from __future__ import annotations

from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy import inspect, text

from app.db import engine


def _current_alembic_head() -> str:
    backend_dir = Path(__file__).resolve().parents[2]
    config = Config(str(backend_dir / "alembic.ini"))
    script = ScriptDirectory.from_config(config)
    head = script.get_current_head()
    if not head:
        raise RuntimeError(  # pragma: no cover - Alembic migration configuration is static
            "Database schema is not ready: Alembic has no configured head revision."
        )
    return head


def ensure_schema_ready() -> None:
    """Fail fast when migrations have not been applied.

    Workers depend on the full schema; running against a fresh or partially
    migrated database would fail mid-loop with unclear errors.
    """
    with engine.connect() as conn:
        inspector = inspect(conn)
        if not inspector.has_table("alembic_version"):
            raise RuntimeError(
                "Database schema is not ready: alembic_version table is missing. "
                "Run migrations before starting workers."
            )
        version = conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one_or_none()
        if not version:
            raise RuntimeError(
                "Database schema is not ready: no Alembic version is recorded. Run migrations before starting workers."
            )
        head = _current_alembic_head()
        if version != head:
            raise RuntimeError(
                "Database schema is not ready: "
                f"database revision is {version}, but the application requires {head}. "
                "Run migrations before starting workers."
            )
