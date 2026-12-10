"""Konekcija ka SQL Server-u preko pyodbc-a.

Podrzani drajver je samo pyodbc sa ODBC Driver 18 for SQL Server.
pymssql se eksplicitno odbija jer ne garantuje proveru sertifikata.
"""

import logging
import os
from contextlib import contextmanager
from dataclasses import dataclass

logger = logging.getLogger(__name__)

DEFAULT_ODBC_DRIVER = "ODBC Driver 18 for SQL Server"
_TRUE = {"1", "true", "yes"}
_FALSE = {"0", "false", "no"}


def _env_bool(name: str, *, default: bool) -> bool:
    raw = os.environ.get(name)
    if raw is None or raw.strip() == "":
        return default
    value = raw.strip().lower()
    if value in _TRUE:
        return True
    if value in _FALSE:
        return False
    raise ValueError(f"{name} must be one of: 0, 1, true, false, yes, no")


def _is_production_env() -> bool:
    for name in ("CARDTRACKER_ENV", "APP_ENV", "ENV"):
        value = os.environ.get(name, "").strip().lower()
        if value in {"prod", "production"}:
            return True
    return False


@dataclass(frozen=True)
class ConnectionSettings:
    host: str = "localhost"
    port: int = 1433
    database: str = "CardTracker"
    user: str | None = None
    password: str | None = None
    trusted: bool = False  # Windows autentikacija
    encrypt: bool = True
    trust_server_certificate: bool = False
    odbc_driver: str = DEFAULT_ODBC_DRIVER

    @classmethod
    def from_env(cls, database: str | None = None) -> "ConnectionSettings":
        """Cita CARDTRACKER_MSSQL_* promenljive okruzenja.

        Lozinka namerno ide samo kroz okruzenje - nikad kroz argumente
        komandne linije, koji se vide u listi procesa i u logu SQL Agent-a.
        """
        trusted = _env_bool("CARDTRACKER_MSSQL_TRUSTED", default=False)
        settings = cls(
            host=os.environ.get("CARDTRACKER_MSSQL_HOST", "localhost"),
            port=int(os.environ.get("CARDTRACKER_MSSQL_PORT", "1433")),
            database=database or os.environ.get("CARDTRACKER_MSSQL_DATABASE", "CardTracker"),
            user=os.environ.get("CARDTRACKER_MSSQL_USER"),
            password=os.environ.get("CARDTRACKER_MSSQL_PASSWORD"),
            trusted=trusted,
            encrypt=_env_bool("CARDTRACKER_MSSQL_ENCRYPT", default=True),
            trust_server_certificate=_env_bool("CARDTRACKER_MSSQL_TRUST_CERT", default=False),
            odbc_driver=os.environ.get("CARDTRACKER_MSSQL_ODBC_DRIVER", DEFAULT_ODBC_DRIVER),
        )
        settings.validate()
        return settings

    def validate(self) -> None:
        if self.trust_server_certificate and _is_production_env():
            raise RuntimeError(
                "CARDTRACKER_MSSQL_TRUST_CERT=1 is not allowed in production. "
                "Configure a trusted SQL Server certificate instead."
            )

    def odbc_connection_string(self) -> str:
        parts = [
            f"DRIVER={{{self.odbc_driver}}}",
            f"SERVER={self.host},{self.port}",
            f"DATABASE={self.database}",
            f"Encrypt={'yes' if self.encrypt else 'no'}",
            f"TrustServerCertificate={'yes' if self.trust_server_certificate else 'no'}",
        ]
        if self.trusted:
            parts.append("Trusted_Connection=yes")
        else:
            parts.append(f"UID={self.user or ''}")
            parts.append(f"PWD={self.password or ''}")
        return ";".join(parts)


def _available_driver() -> str:
    forced = os.environ.get("CARDTRACKER_MSSQL_DRIVER", "").lower()
    if forced == "pymssql":
        raise RuntimeError(
            "pymssql cannot verify SQL Server TLS certificates and is not supported "
            "for Card Tracker connections. Install pyodbc and ODBC Driver 18."
        )
    if forced == "pyodbc":
        return forced

    try:
        import pyodbc  # noqa: F401

        return "pyodbc"
    except ImportError:
        pass

    raise RuntimeError("Nije pronađen drajver za SQL Server. Instaliraj 'pyodbc' uz ODBC Driver 18.")


def connect(settings: ConnectionSettings | None = None):
    """Otvara konekciju. Pozivalac je zaduzen da je zatvori."""
    settings = settings or ConnectionSettings.from_env()
    settings.validate()
    driver = _available_driver()

    logger.info(
        "MSSQL connect: host=%s port=%s database=%s encrypt=%s trust_server_certificate=%s driver=%s",
        settings.host,
        settings.port,
        settings.database,
        settings.encrypt,
        settings.trust_server_certificate,
        driver,
    )

    if driver == "pyodbc":
        import pyodbc

        return pyodbc.connect(settings.odbc_connection_string())

    raise RuntimeError(
        "pymssql cannot verify SQL Server TLS certificates and is not supported "
        "for Card Tracker connections. Install pyodbc and ODBC Driver 18."
    )


def uses_qmark(conn) -> bool:
    """pyodbc koristi ? kao placeholder, pymssql koristi %s."""
    return conn.__class__.__module__.split(".")[0] == "pyodbc"


def sql(conn, statement: str) -> str:
    """Prilagodjava placeholdere drajveru.

    Upiti se pisu sa %s; za pyodbc se pretvaraju u ?. Time se izbegava
    duplirani SQL po drajveru.
    """
    return statement.replace("%s", "?") if uses_qmark(conn) else statement


@contextmanager
def connection(settings: ConnectionSettings | None = None):
    """Konekcija kao context manager: commit na izlazu, rollback na gresci."""
    conn = connect(settings)
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()
