import sys
import types

import pytest

from services.mssql import ConnectionSettings, connect, sql, uses_qmark


class FakePyodbcConn:
    __module__ = "pyodbc"


class FakePymssqlConn:
    __module__ = "pymssql._pymssql"


def test_defaults():
    s = ConnectionSettings()
    assert s.host == "localhost"
    assert s.port == 1433
    assert s.database == "CardTracker"
    assert s.encrypt is True
    assert s.trust_server_certificate is False


def test_from_env_reads_settings(monkeypatch):
    monkeypatch.setenv("CARDTRACKER_MSSQL_HOST", "sqlbox")
    monkeypatch.setenv("CARDTRACKER_MSSQL_PORT", "1444")
    monkeypatch.setenv("CARDTRACKER_MSSQL_USER", "app")
    monkeypatch.setenv("CARDTRACKER_MSSQL_PASSWORD", "secret")

    s = ConnectionSettings.from_env()
    assert (s.host, s.port, s.user, s.password) == ("sqlbox", 1444, "app", "secret")


def test_database_argument_overrides_env(monkeypatch):
    monkeypatch.setenv("CARDTRACKER_MSSQL_DATABASE", "FromEnv")
    assert ConnectionSettings.from_env(database="Explicit").database == "Explicit"


def test_trusted_connection_flag(monkeypatch):
    monkeypatch.setenv("CARDTRACKER_MSSQL_TRUSTED", "yes")
    assert ConnectionSettings.from_env().trusted is True


def test_odbc_string_includes_server_and_database():
    s = ConnectionSettings(host="sqlbox", port=1444, database="CT", user="app", password="pw")
    conn_str = s.odbc_connection_string()
    assert "SERVER=sqlbox,1444" in conn_str
    assert "DATABASE=CT" in conn_str
    assert "UID=app" in conn_str
    assert "Encrypt=yes" in conn_str
    assert "TrustServerCertificate=no" in conn_str


def test_odbc_string_uses_windows_auth_when_trusted():
    conn_str = ConnectionSettings(trusted=True).odbc_connection_string()
    assert "Trusted_Connection=yes" in conn_str
    assert "UID=" not in conn_str


def test_from_env_defaults_to_certificate_validation(monkeypatch):
    monkeypatch.delenv("CARDTRACKER_MSSQL_TRUST_CERT", raising=False)
    monkeypatch.delenv("CARDTRACKER_MSSQL_ENCRYPT", raising=False)
    s = ConnectionSettings.from_env()
    assert s.trust_server_certificate is False
    assert s.encrypt is True


@pytest.mark.parametrize(
    ("value", "expected"), [("1", True), ("true", True), ("yes", True), ("0", False), ("false", False), ("no", False)]
)
def test_from_env_parses_trust_cert_flag(monkeypatch, value, expected):
    monkeypatch.setenv("CARDTRACKER_MSSQL_TRUST_CERT", value)
    assert ConnectionSettings.from_env().trust_server_certificate is expected


def test_from_env_rejects_invalid_boolean(monkeypatch):
    monkeypatch.setenv("CARDTRACKER_MSSQL_TRUST_CERT", "maybe")
    with pytest.raises(ValueError, match="CARDTRACKER_MSSQL_TRUST_CERT"):
        ConnectionSettings.from_env()


def test_production_rejects_certificate_bypass(monkeypatch):
    monkeypatch.setenv("CARDTRACKER_ENV", "production")
    monkeypatch.setenv("CARDTRACKER_MSSQL_TRUST_CERT", "1")
    with pytest.raises(RuntimeError, match="not allowed in production"):
        ConnectionSettings.from_env()


def test_non_production_allows_explicit_certificate_bypass(monkeypatch):
    monkeypatch.setenv("CARDTRACKER_ENV", "development")
    monkeypatch.setenv("CARDTRACKER_MSSQL_TRUST_CERT", "1")
    s = ConnectionSettings.from_env()
    assert s.trust_server_certificate is True


@pytest.mark.parametrize(
    "conn,expected",
    [(FakePyodbcConn(), True), (FakePymssqlConn(), False)],
)
def test_driver_detection(conn, expected):
    assert uses_qmark(conn) is expected


def test_placeholders_are_rewritten_for_pyodbc():
    statement = "INSERT INTO t (a, b) VALUES (%s, %s)"
    assert sql(FakePyodbcConn(), statement) == "INSERT INTO t (a, b) VALUES (?, ?)"
    assert sql(FakePymssqlConn(), statement) == statement


def test_pymssql_rejected_when_certificate_validation_is_required(monkeypatch):
    fake = types.ModuleType("pymssql")
    monkeypatch.setitem(sys.modules, "pymssql", fake)
    monkeypatch.setenv("CARDTRACKER_MSSQL_DRIVER", "pymssql")
    with pytest.raises(RuntimeError, match="cannot verify SQL Server TLS certificates"):
        connect(ConnectionSettings(trust_server_certificate=False))
