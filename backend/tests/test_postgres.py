"""Postgres-only verification of row-level security and row locking.

These tests need a real PostgreSQL server: SQLite ignores RLS and `FOR UPDATE`,
so the default suite cannot prove tenant isolation or the last-copy race.

They are skipped unless both connection URLs are provided:

    CARDTRACKER_TEST_POSTGRES_ADMIN_URL  owner/superuser URL used for migrations
    CARDTRACKER_TEST_POSTGRES_URL        application role URL; RLS applies

The application role must not be the table owner or a superuser, otherwise
Postgres ignores RLS. See `backend/README.md` for the one-line setup.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
import threading
import uuid
from collections.abc import Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, create_engine, func, make_url, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session, sessionmaker

from app import models, schemas
from app.constants import RESERVATION_ACTIVE_STATUSES
from app.db import (
    get_db,
    set_customer_context,
    set_push_worker_context,
    set_tenant_context,
    set_wishlist_worker_context,
)
from app.main import app
from app.security import create_access_token, create_customer_access_token, hash_password
from app.services import accounts, audit, card_requests, exchange_rates, push, reservations, scryfall_pricing
from app.services.ratelimit import DatabaseLimiter, limiter

ADMIN_URL = os.environ.get("CARDTRACKER_TEST_POSTGRES_ADMIN_URL")
APP_URL = os.environ.get("CARDTRACKER_TEST_POSTGRES_URL")
_missing_pg_urls = not (ADMIN_URL and APP_URL)

if _missing_pg_urls and os.environ.get("GITHUB_ACTIONS") == "true":
    raise RuntimeError(
        "CARDTRACKER_TEST_POSTGRES_ADMIN_URL and CARDTRACKER_TEST_POSTGRES_URL "
        "must be configured in CI; PostgreSQL isolation tests must not be skipped."
    )

pytestmark = pytest.mark.skipif(
    _missing_pg_urls,
    reason=(
        "set CARDTRACKER_TEST_POSTGRES_ADMIN_URL and CARDTRACKER_TEST_POSTGRES_URL "
        "to run the Postgres isolation and locking tests"
    ),
)

BACKEND_DIR = Path(__file__).resolve().parents[1]
ROLE_PATTERN = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _run_migrations(url: str) -> None:
    env = {
        **os.environ,
        "CARDTRACKER_DATABASE_URL": url,
        "CARDTRACKER_AUTO_CREATE_TABLES": "false",
    }
    result = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head"],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"alembic upgrade failed:\n{result.stdout}\n{result.stderr}")


def _prepare_app_role(admin: Engine, app_url: str) -> None:
    """Ensure the application role exists and can reach migrated tables."""
    role = make_url(app_url).username
    assert role, "CARDTRACKER_TEST_POSTGRES_URL must include a username"
    if not ROLE_PATTERN.match(role):
        raise RuntimeError(f"Unsupported application role name: {role!r}")

    with admin.begin() as conn:
        exists = conn.scalar(text("SELECT 1 FROM pg_roles WHERE rolname = :role"), {"role": role})
        if not exists:
            # Managed providers may forbid role creation; surface that clearly.
            conn.execute(text(f"CREATE ROLE \"{role}\" LOGIN PASSWORD '{role}'"))
        conn.execute(text(f'GRANT USAGE ON SCHEMA public TO "{role}"'))
        conn.execute(text(f'GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO "{role}"'))
        conn.execute(text(f'GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO "{role}"'))


@pytest.fixture(scope="module")
def admin_engine() -> Iterator[Engine]:
    assert ADMIN_URL
    engine = create_engine(ADMIN_URL, pool_pre_ping=True)
    _run_migrations(ADMIN_URL)
    _prepare_app_role(engine, APP_URL or "")
    try:
        yield engine
    finally:
        engine.dispose()


@pytest.fixture(scope="module")
def app_engine(admin_engine: Engine) -> Iterator[Engine]:
    assert APP_URL
    engine = create_engine(APP_URL, pool_pre_ping=True)
    yield engine
    engine.dispose()


@pytest.fixture
def admin(admin_engine: Engine) -> Iterator[Session]:
    maker = sessionmaker(bind=admin_engine, autoflush=False, expire_on_commit=False)
    with maker() as session:
        yield session


@pytest.fixture
def app_session(app_engine: Engine) -> Iterator[Session]:
    maker = sessionmaker(bind=app_engine, autoflush=False, expire_on_commit=False)
    with maker() as session:
        yield session


def _make_shop(admin: Session, *, quantity: int = 1, reserved: int = 0) -> dict[str, uuid.UUID]:
    """Create a tenant, card, and stock row as the privileged role.

    Fixtures bypass RLS here on purpose: the assertions are about what the
    application role can see afterwards.
    """
    suffix = uuid.uuid4().hex[:8]
    tenant = models.Tenant(
        id=uuid.uuid4(),
        slug=f"shop-{suffix}",
        name=f"Shop {suffix}",
        currency="RSD",
        locale="en",
        status="active",
    )
    tenant.settings = models.TenantSettings(hold_hours=24, directory_opt_in=True, brand_name=f"Shop {suffix}")
    card = models.Card(
        id=uuid.uuid4(),
        provider_card_id=f"scryfall-{suffix}",
        name=f"Card {suffix}",
        set_code="LEB",
        collector_number=suffix,
    )
    admin.add_all([tenant, card])
    admin.flush()

    stock = models.Stock(
        id=uuid.uuid4(),
        tenant_id=tenant.id,
        card_id=card.id,
        quantity=quantity,
        reserved=reserved,
        price_minor=125000,
        currency="RSD",
        is_online=True,
    )
    admin.add(stock)
    admin.commit()
    return {"tenant_id": tenant.id, "card_id": card.id, "stock_id": stock.id}


def _make_customer(admin: Session, email: str) -> models.User:
    row = models.User(
        id=uuid.uuid4(),
        tenant_id=None,
        email=email,
        role="customer",
        is_active=True,
    )
    admin.add(row)
    admin.commit()
    return row


def _make_reservation(
    admin: Session,
    *,
    tenant_id: uuid.UUID,
    customer_id: uuid.UUID | None,
    email: str,
    public_ref: str,
) -> models.Reservation:
    row = models.Reservation(
        tenant_id=tenant_id,
        public_ref=public_ref,
        customer_id=customer_id,
        customer_name="Customer",
        email=email,
        phone="",
        note="",
        status="REQUESTED",
        total_minor=0,
        currency="RSD",
        expires_at=datetime.now(UTC) + timedelta(days=1),
        source="app",
    )
    admin.add(row)
    admin.commit()
    return row


def _payload(stock_id: uuid.UUID, quantity: int = 1) -> schemas.ReservationCreate:
    return schemas.ReservationCreate.model_validate(
        {
            "customer": {"name": "Marko Petrovic", "email": "marko@example.com", "phone": "+381601234567"},
            "items": [{"stock_id": str(stock_id), "quantity": quantity}],
        }
    )


def test_rls_hides_other_tenants(app_session: Session, admin: Session) -> None:
    shop_a = _make_shop(admin)
    shop_b = _make_shop(admin)

    set_tenant_context(app_session, shop_a["tenant_id"])
    visible = app_session.scalars(select(models.Stock)).all()

    assert [row.id for row in visible] == [shop_a["stock_id"]]
    assert shop_b["stock_id"] not in {row.id for row in visible}


def test_requests_and_alerts_are_tenant_isolated(app_session: Session, admin: Session) -> None:
    shop_a = _make_shop(admin)
    shop_b = _make_shop(admin)

    admin.add_all(
        [
            models.CardRequest(
                tenant_id=shop_a["tenant_id"],
                public_ref="Q-AAAAAA",
                customer_name="Ana",
                email="ana@example.com",
                phone="",
                card_id=shop_a["card_id"],
                requested_name="Card A",
                set_code="LEB",
                collector_number="1",
                finish="nonfoil",
                condition="NM",
                language="en",
                quantity=1,
                currency="RSD",
                customer_note="",
                status="REQUESTED",
                vendor_note="",
            ),
            models.CardRequest(
                tenant_id=shop_b["tenant_id"],
                public_ref="Q-BBBBBB",
                customer_name="Marko",
                email="marko@example.com",
                phone="",
                card_id=shop_b["card_id"],
                requested_name="Card B",
                set_code="LEB",
                collector_number="2",
                finish="nonfoil",
                condition="NM",
                language="en",
                quantity=1,
                currency="RSD",
                customer_note="",
                status="REQUESTED",
                vendor_note="",
            ),
            models.RestockAlert(
                tenant_id=shop_a["tenant_id"],
                email="ana@example.com",
                card_id=shop_a["card_id"],
                finish="nonfoil",
                condition="NM",
                language="en",
            ),
            models.RestockAlert(
                tenant_id=shop_b["tenant_id"],
                email="marko@example.com",
                card_id=shop_b["card_id"],
                finish="nonfoil",
                condition="NM",
                language="en",
            ),
        ]
    )
    admin.commit()

    set_tenant_context(app_session, shop_a["tenant_id"])
    assert [row.public_ref for row in app_session.scalars(select(models.CardRequest))] == ["Q-AAAAAA"]
    assert [row.email for row in app_session.scalars(select(models.RestockAlert))] == ["ana@example.com"]


def test_no_tenant_context_sees_no_tenant_rows(app_session: Session, admin: Session) -> None:
    shop = _make_shop(admin)

    # No set_tenant_context call: current_setting() is NULL, so the policy
    # predicate is NULL and no rows are visible.
    count = app_session.scalar(select(func.count()).select_from(models.Stock))
    assert count == 0

    set_tenant_context(app_session, shop["tenant_id"])
    count = app_session.scalar(select(func.count()).select_from(models.Stock))
    assert count == 1


def test_tenant_settings_are_readable_without_tenant_context(admin: Session, app_engine: Engine) -> None:
    """The public shop directory must read branding across tenants.

    tenant_settings is deliberately outside RLS, so this asserts the exception
    stays intentional rather than becoming accidental.
    """
    shop = _make_shop(admin)
    with Session(app_engine) as session:
        brand = session.scalar(
            select(models.TenantSettings.brand_name).where(models.TenantSettings.tenant_id == shop["tenant_id"])
        )
        assert brand is not None


def test_rls_blocks_cross_tenant_write(app_session: Session, admin: Session) -> None:
    shop_a = _make_shop(admin)
    shop_b = _make_shop(admin)

    set_tenant_context(app_session, shop_a["tenant_id"])
    app_session.add(
        models.Stock(
            tenant_id=shop_b["tenant_id"],
            card_id=shop_b["card_id"],
            quantity=5,
            reserved=0,
            price_minor=100,
            currency="RSD",
        )
    )
    with pytest.raises(DBAPIError):
        app_session.commit()
    app_session.rollback()


def test_tenant_context_survives_commit(app_session: Session, admin: Session) -> None:
    """The after_begin hook must re-apply the RLS setting in the next transaction.

    Endpoints commit mid-request and then refresh ORM objects (see
    create_reservation); without the hook those refreshes run with no tenant
    context and RLS returns nothing.
    """
    shop_a = _make_shop(admin)
    _make_shop(admin)

    set_tenant_context(app_session, shop_a["tenant_id"])
    assert app_session.scalar(select(func.count()).select_from(models.Stock)) == 1

    app_session.commit()  # ends the transaction and clears the session setting

    assert app_session.scalar(select(func.count()).select_from(models.Stock)) == 1
    visible = app_session.scalars(select(models.Stock.id)).all()
    assert visible == [shop_a["stock_id"]]


def test_customer_context_sees_only_own_rows_across_tenants(app_session: Session, admin: Session) -> None:
    shop_a = _make_shop(admin)
    shop_b = _make_shop(admin)
    suffix = uuid.uuid4().hex[:8]
    email_a = f"ana-{suffix}@example.com"
    email_b = f"marko-{suffix}@example.com"
    customer_a = _make_customer(admin, email_a)
    customer_b = _make_customer(admin, email_b)

    own_a = _make_reservation(
        admin,
        tenant_id=shop_a["tenant_id"],
        customer_id=customer_a.id,
        email=email_a,
        public_ref="R-AAAAA1",
    )
    own_b = _make_reservation(
        admin,
        tenant_id=shop_b["tenant_id"],
        customer_id=customer_a.id,
        email=email_a,
        public_ref="R-AAAAA2",
    )
    other = _make_reservation(
        admin,
        tenant_id=shop_a["tenant_id"],
        customer_id=customer_b.id,
        email=email_b,
        public_ref="R-BBBBB1",
    )
    guest = _make_reservation(
        admin,
        tenant_id=shop_a["tenant_id"],
        customer_id=None,
        email="guest@example.com",
        public_ref="R-CCCCC1",
    )

    set_customer_context(app_session, customer_a.id)
    visible = app_session.scalars(select(models.Reservation)).all()
    assert {row.id for row in visible} == {own_a.id, own_b.id}
    assert other.id not in {row.id for row in visible}
    assert guest.id not in {row.id for row in visible}

    # A global account is readable during login, before app.customer_id exists.
    app_session.rollback()
    assert app_session.scalar(select(models.User.id).where(models.User.email == email_a)) == customer_a.id


def test_push_tokens_are_customer_scoped_and_worker_visible(app_session: Session, admin: Session) -> None:
    suffix = uuid.uuid4().hex[:8]
    customer_a = _make_customer(admin, f"push-a-{suffix}@example.com")
    customer_b = _make_customer(admin, f"push-b-{suffix}@example.com")
    token_a = models.PushToken(
        id=uuid.uuid4(),
        user_id=customer_a.id,
        token=f"token-a-{suffix}",
        token_hash=uuid.uuid4().hex,
        platform="android",
    )
    token_b = models.PushToken(
        id=uuid.uuid4(),
        user_id=customer_b.id,
        token=f"token-b-{suffix}",
        token_hash=uuid.uuid4().hex,
        platform="ios",
    )
    admin.add_all([token_a, token_b])
    admin.commit()

    assert app_session.scalars(select(models.PushToken)).all() == []

    set_customer_context(app_session, customer_a.id)
    assert {row.id for row in app_session.scalars(select(models.PushToken)).all()} == {token_a.id}

    app_session.rollback()
    set_push_worker_context(app_session)
    visible = {row.id for row in app_session.scalars(select(models.PushToken)).all()}
    assert {token_a.id, token_b.id} <= visible


def test_wishlist_items_are_customer_scoped_and_worker_visible(app_session: Session, admin: Session) -> None:
    suffix = uuid.uuid4().hex[:8]
    shop = _make_shop(admin)
    customer_a = _make_customer(admin, f"wish-a-{suffix}@example.com")
    customer_b = _make_customer(admin, f"wish-b-{suffix}@example.com")
    a = models.WishlistItem(
        id=uuid.uuid4(),
        user_id=customer_a.id,
        card_id=shop["card_id"],
    )
    b = models.WishlistItem(
        id=uuid.uuid4(),
        user_id=customer_b.id,
        card_id=shop["card_id"],
    )
    admin.add_all([a, b])
    admin.commit()

    assert app_session.scalars(select(models.WishlistItem)).all() == []

    set_customer_context(app_session, customer_a.id)
    assert {row.id for row in app_session.scalars(select(models.WishlistItem)).all()} == {a.id}

    app_session.rollback()
    set_wishlist_worker_context(app_session)
    visible = {row.id for row in app_session.scalars(select(models.WishlistItem)).all()}
    assert {a.id, b.id} <= visible


def test_notifications_are_customer_scoped(app_session: Session, admin: Session) -> None:
    policy_cmd = admin.scalar(
        text(
            "SELECT cmd FROM pg_policies "
            "WHERE schemaname = current_schema() "
            "AND tablename = 'notifications' "
            "AND policyname = 'notifications_customer_own'"
        )
    )
    assert policy_cmd == "SELECT"

    suffix = uuid.uuid4().hex[:8]
    shop_a = _make_shop(admin)
    shop_b = _make_shop(admin)
    customer_a = _make_customer(admin, f"notify-a-{suffix}@example.com")
    customer_b = _make_customer(admin, f"notify-b-{suffix}@example.com")
    a_for_a = models.Notification(
        tenant_id=shop_a["tenant_id"],
        user_id=customer_a.id,
        kind="RESERVATION_READY",
        payload={"public_ref": "R-A"},
        channel="push",
    )
    b_for_a = models.Notification(
        tenant_id=shop_b["tenant_id"],
        user_id=customer_a.id,
        kind="RESERVATION_READY",
        payload={"public_ref": "R-B"},
        channel="push",
    )
    b_for_b = models.Notification(
        tenant_id=shop_a["tenant_id"],
        user_id=customer_b.id,
        kind="RESERVATION_READY",
        payload={"public_ref": "R-C"},
        channel="push",
    )
    admin.add_all([a_for_a, b_for_a, b_for_b])
    admin.commit()

    shop_ids = {shop_a["tenant_id"], shop_b["tenant_id"]}
    assert (
        app_session.scalars(select(models.Notification).where(models.Notification.tenant_id.in_(shop_ids))).all() == []
    )

    set_customer_context(app_session, customer_a.id)
    visible = app_session.scalars(select(models.Notification).where(models.Notification.tenant_id.in_(shop_ids))).all()
    assert {row.id for row in visible} == {a_for_a.id, b_for_a.id}

    app_session.rollback()
    set_tenant_context(app_session, shop_a["tenant_id"])
    tenant_visible = app_session.scalars(
        select(models.Notification).where(models.Notification.tenant_id == shop_a["tenant_id"])
    ).all()
    assert {row.id for row in tenant_visible} == {a_for_a.id, b_for_b.id}

    app_session.rollback()
    app_session.info.pop("tenant_id", None)
    set_customer_context(app_session, customer_a.id)
    app_session.add(
        models.Notification(
            tenant_id=shop_a["tenant_id"],
            user_id=customer_b.id,
            kind="RESERVATION_READY",
            payload={},
            channel="push",
        )
    )
    with pytest.raises(DBAPIError):
        app_session.commit()
    app_session.rollback()


def test_customer_audit_events_are_customer_scoped(app_session: Session, admin: Session) -> None:
    suffix = uuid.uuid4().hex[:8]
    customer_a = _make_customer(admin, f"audit-a-{suffix}@example.com")
    customer_b = _make_customer(admin, f"audit-b-{suffix}@example.com")

    set_customer_context(app_session, customer_a.id)
    event = audit.record_customer(
        app_session,
        customer_id=customer_a.id,
        action="account.login",
        summary="Customer signed in",
    )
    app_session.commit()

    assert {row.id for row in app_session.scalars(select(models.CustomerAuditEvent)).all()} == {event.id}

    set_customer_context(app_session, customer_b.id)
    assert app_session.scalars(select(models.CustomerAuditEvent)).all() == []

    audit.record_customer(
        app_session,
        customer_id=customer_a.id,
        action="account.login",
        summary="Cross-customer write must fail",
    )
    with pytest.raises(DBAPIError):
        app_session.commit()
    app_session.rollback()


def test_app_role_can_create_a_global_customer_without_tenant_context(app_session: Session) -> None:
    email = f"new-{uuid.uuid4().hex[:8]}@example.com"
    customer = models.User(
        id=uuid.uuid4(),
        tenant_id=None,
        email=email,
        role="customer",
        is_active=True,
    )
    app_session.add(customer)
    app_session.commit()

    assert app_session.scalar(select(models.User.id).where(models.User.email == email)) == customer.id


def test_claim_updates_only_unowned_matching_email(app_session: Session, admin: Session) -> None:
    shop_a = _make_shop(admin)
    shop_b = _make_shop(admin)
    suffix = uuid.uuid4().hex[:8]
    email = f"ana-{suffix}@example.com"
    customer = _make_customer(admin, email)
    other = _make_customer(admin, f"marko-{suffix}@example.com")

    guest_a = _make_reservation(
        admin,
        tenant_id=shop_a["tenant_id"],
        customer_id=None,
        email=email.upper(),
        public_ref=f"R-GUEST{suffix[:2]}",
    )
    guest_b = _make_reservation(
        admin,
        tenant_id=shop_b["tenant_id"],
        customer_id=None,
        email=email,
        public_ref=f"R-GUEST{suffix[2:4]}",
    )
    _make_reservation(
        admin,
        tenant_id=shop_a["tenant_id"],
        customer_id=other.id,
        email=email,
        public_ref=f"R-OWNED{suffix[:2]}",
    )
    different_email = _make_reservation(
        admin,
        tenant_id=shop_b["tenant_id"],
        customer_id=None,
        email=f"someone-{suffix}@example.com",
        public_ref=f"R-OTHER{suffix[:2]}",
    )

    set_customer_context(app_session, customer.id)
    loaded = app_session.get(models.User, customer.id)
    assert loaded is not None
    claimed = accounts._claim_guest_rows(app_session, loaded)
    app_session.commit()
    assert claimed.reservations == 2

    admin.expire_all()
    rows = {row.public_ref: row.customer_id for row in admin.scalars(select(models.Reservation)).all()}
    assert rows[guest_a.public_ref] == customer.id
    assert rows[guest_b.public_ref] == customer.id
    assert rows[f"R-OWNED{suffix[:2]}"] == other.id
    assert rows[different_email.public_ref] is None


def test_last_copy_race_has_exactly_one_winner(app_engine: Engine, admin_engine: Engine, admin: Session) -> None:
    """Two customers reserve the last copy simultaneously."""
    shop = _make_shop(admin, quantity=1)
    payload = _payload(shop["stock_id"])

    maker = sessionmaker(bind=app_engine, autoflush=False, expire_on_commit=False)
    barrier = threading.Barrier(2)
    results: list[str] = []
    errors: list[BaseException] = []
    lock = threading.Lock()

    def attempt() -> None:
        try:
            with maker() as session:
                set_tenant_context(session, shop["tenant_id"])
                tenant = session.get(models.Tenant, shop["tenant_id"])
                assert tenant is not None
                barrier.wait(timeout=10)
                try:
                    reservations.create_reservation(session, tenant, payload)
                    outcome = "ok"
                except reservations.ReservationError as exc:
                    outcome = exc.code
        except BaseException as exc:  # pragma: no cover - surfaced below
            with lock:
                errors.append(exc)
            return
        with lock:
            results.append(outcome)

    threads = [threading.Thread(target=attempt) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)

    assert not errors, f"unexpected thread failures: {errors}"
    assert sorted(results) == ["ok", "stock_changed"]

    with Session(admin_engine) as check:
        stock = check.get(models.Stock, shop["stock_id"])
        assert stock is not None
        assert stock.reserved == 1

        active = check.scalar(
            select(func.count())
            .select_from(models.Reservation)
            .where(
                models.Reservation.tenant_id == shop["tenant_id"],
                models.Reservation.status.in_(RESERVATION_ACTIVE_STATUSES),
            )
        )
        assert active == 1


# --- Whole requests as the restricted role -----------------------------------
# These faults were invisible on SQLite, which has neither RLS nor row locks.


@pytest.fixture
def api(app_engine: Engine) -> Iterator[TestClient]:
    maker = sessionmaker(bind=app_engine, autoflush=False, expire_on_commit=False)

    def database() -> Iterator[Session]:
        with maker() as session:
            yield session

    limiter.reset()
    app.dependency_overrides[get_db] = database
    with TestClient(app) as client:
        yield client
    app.dependency_overrides.pop(get_db)


def _slug(admin: Session, shop: dict[str, uuid.UUID]) -> str:
    tenant = admin.get(models.Tenant, shop["tenant_id"])
    assert tenant is not None
    return tenant.slug


def _make_owner(admin: Session, shop: dict[str, uuid.UUID]) -> tuple[models.User, dict[str, str]]:
    owner = models.User(
        id=uuid.uuid4(),
        tenant_id=shop["tenant_id"],
        email=f"owner-{uuid.uuid4().hex[:8]}@example.com",
        password_hash=hash_password("old-password-1"),
        role="owner",
    )
    admin.add(owner)
    admin.commit()
    token = create_access_token(owner.id, shop["tenant_id"], "owner", owner.password_hash)
    return owner, {"Authorization": f"Bearer {token}"}


def _customer_headers(customer: models.User) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_customer_access_token(customer.id)}"}


def test_staff_can_reset_a_forgotten_password(api: TestClient, admin: Session) -> None:
    shop = _make_shop(admin)
    owner, _headers = _make_owner(admin, shop)
    body = {"tenant_slug": _slug(admin, shop), "email": owner.email}
    code = api.post("/v1/staff/auth/password/reset/request", json=body).json()["debug_code"]
    reset = api.post("/v1/staff/auth/password/reset/verify", json={**body, "code": code, "password": "new-password-1"})
    assert reset.status_code == 200, reset.text
    login = api.post("/v1/staff/auth/login", json={**body, "password": "new-password-1"})
    assert login.status_code == 200, login.text


def test_list_search_sees_stock(api: TestClient, admin: Session) -> None:
    shop = _make_shop(admin, quantity=5, reserved=1)
    for slug in (None, _slug(admin, shop)):
        body = {"items": [{"card_id": str(shop["card_id"]), "quantity": 1}], "shop_slug": slug}
        result = api.post("/v1/want-list/availability", json=body)
        assert result.status_code == 200, result.text
        assert result.json()["items"][0]["total_available"] == 4


def test_shop_search_pages_and_an_old_list_keeps_later_sales(api: TestClient, admin: Session) -> None:
    shop = _make_shop(admin, quantity=3)
    sold_out = models.Card(provider_card_id=f"p-{uuid.uuid4().hex}", name="Card", set_code="LEB", collector_number="0")
    admin.add(sold_out)
    admin.flush()
    admin.add(models.Stock(tenant_id=shop["tenant_id"], card_id=sold_out.id, quantity=0, price_minor=1, currency="RSD"))
    admin.commit()
    for sort in ("relevance", "name", "price_asc", "price_desc", "newest"):
        params = {"query": "card", "sort": sort, "limit": 1}
        first = api.get(f"/v1/shops/{_slug(admin, shop)}/stock", params=params).json()
        params["cursor"] = first["next_cursor"]
        second = api.get(f"/v1/shops/{_slug(admin, shop)}/stock", params=params).json()
        assert [row["available"] for row in (*first["items"], *second["items"])] == [3, 0], sort
        assert second["next_cursor"] is None

    _owner, headers = _make_owner(admin, shop)
    exported = api.get("/v1/staff/stock/export.csv", headers=headers).content
    api.post(f"/v1/staff/stock/{shop['stock_id']}/sell", json={"quantity": 1}, headers=headers)
    files = {"file": ("stock.csv", exported, "text/csv")}
    report = api.post("/v1/staff/stock/import", files=files, data={"dry_run": "false"}, headers=headers)
    assert report.status_code == 200, report.text
    assert (report.json()["updated"], report.json()["errors"]) == (0, [])
    stock = admin.get(models.Stock, shop["stock_id"], populate_existing=True)
    assert stock is not None and stock.quantity == 2


def test_card_matches_see_stock(api: TestClient, admin: Session) -> None:
    shop = _make_shop(admin, quantity=5, reserved=1)
    result = api.post("/v1/shops/card-matches", json={"card_ids": [str(shop["card_id"])]})
    assert result.status_code == 200, result.text
    assert _slug(admin, shop) in {row["slug"] for row in result.json()}


def test_owner_can_refresh_prices(api: TestClient, admin: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    # Cards have JSON columns, which PostgreSQL cannot compare for a DISTINCT.
    shop = _make_shop(admin)
    first = admin.get(models.Stock, shop["stock_id"])
    settings = admin.get(models.TenantSettings, shop["tenant_id"])
    assert first is not None and settings is not None
    settings.scryfall_pricing = {"enabled": True, "minimum_price_minor": 1_000, "markup_percent": 10}
    foil = models.Stock(
        id=uuid.uuid4(),
        tenant_id=shop["tenant_id"],
        card_id=shop["card_id"],
        finish="foil",
        quantity=1,
        price_minor=100,
        currency="RSD",
        is_online=True,
    )
    admin.add(foil)
    admin.commit()
    monkeypatch.setattr(
        scryfall_pricing,
        "_fetch_scryfall_cards",
        lambda _client, ids: {
            card_id: {"id": card_id, "cmc": 4.0, "prices": {"usd": "2.00", "usd_foil": "3.00"}} for card_id in ids
        },
    )
    monkeypatch.setattr(scryfall_pricing, "_exchange_rate", lambda _source, _target: Decimal("100"))

    _owner, headers = _make_owner(admin, shop)
    response = api.post("/v1/staff/settings/scryfall-refresh", headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["cards_refreshed"] == 1
    assert response.json()["repriced_stock"] == 2
    admin.refresh(first)
    admin.refresh(foil)
    assert foil.price_minor > first.price_minor > 20_000
    card = admin.get(models.Card, shop["card_id"])
    assert card is not None
    admin.refresh(card)
    assert card.cmc == 4


def test_a_shared_phone_can_register_for_the_next_customer(api: TestClient, admin: Session) -> None:
    suffix = uuid.uuid4().hex
    first = _make_customer(admin, f"first-{suffix}@example.com")
    second = _make_customer(admin, f"second-{suffix}@example.com")
    body = {"token": f"device-{suffix}", "platform": "android"}
    for customer in (first, second):
        response = api.post("/v1/me/push-tokens", json=body, headers=_customer_headers(customer))
        assert response.status_code == 201, response.text
    row = admin.scalar(select(models.PushToken).where(models.PushToken.token == body["token"]))
    assert row is not None and row.user_id == second.id

    assert api.post("/v1/me/sessions/revoke-all", headers=_customer_headers(second)).status_code == 204
    admin.refresh(row)
    assert row.revoked_at is not None


def test_a_hold_update_reaches_the_phone_right_away(
    api: TestClient, admin: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent: list[tuple[str, str]] = []

    class Sender:
        def send(self, *, token: str, platform: str, title: str, body: str, url: str | None = None) -> None:
            sent.append((token, url or ""))

    monkeypatch.setattr(push, "default_sender", Sender)
    shop = _make_shop(admin, quantity=2)
    _owner, headers = _make_owner(admin, shop)
    customer = _make_customer(admin, f"push-{uuid.uuid4().hex}@example.com")
    device = {"token": f"device-{uuid.uuid4().hex}", "platform": "android"}
    assert api.post("/v1/me/push-tokens", json=device, headers=_customer_headers(customer)).status_code == 201
    created = api.post(
        f"/v1/shops/{_slug(admin, shop)}/reservations",
        json=_payload(shop["stock_id"], 1).model_dump(mode="json"),
        headers=_customer_headers(customer),
    )
    assert created.status_code == 201, created.text
    hold_id = created.json()["id"]
    assert sent == []

    confirmed = api.post(f"/v1/staff/reservations/{hold_id}/status", json={"status": "CONFIRMED"}, headers=headers)

    assert confirmed.status_code == 200, confirmed.text
    assert [(token, url.rsplit("/", 1)[-1]) for token, url in sent] == [(device["token"], hold_id)]


def test_confirming_and_cancelling_at_once_stay_consistent(
    api: TestClient, admin: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    shop = _make_shop(admin, quantity=5)
    _owner, headers = _make_owner(admin, shop)
    customer = _make_customer(admin, f"race-{uuid.uuid4().hex}@example.com")
    created = api.post(
        f"/v1/shops/{_slug(admin, shop)}/reservations",
        json=_payload(shop["stock_id"], 2).model_dump(mode="json"),
        headers=_customer_headers(customer),
    )
    assert created.status_code == 201, created.text
    hold_id = created.json()["id"]
    cancelled: list[int] = []

    def cancel() -> None:
        url = f"/v1/me/reservations/{hold_id}/cancel"
        cancelled.append(
            api.post(url, json={"reason": "CHANGED_MIND"}, headers=_customer_headers(customer)).status_code
        )

    thread = threading.Thread(target=cancel)
    record = audit.record

    def record_while_customer_cancels(*args, **kwargs):
        if kwargs.get("action") == "reservation.status":
            thread.start()
            thread.join(timeout=1)
        return record(*args, **kwargs)

    monkeypatch.setattr(audit, "record", record_while_customer_cancels)
    confirmed = api.post(f"/v1/staff/reservations/{hold_id}/status", json={"status": "CONFIRMED"}, headers=headers)
    thread.join(timeout=10)

    assert confirmed.status_code == 200, confirmed.text
    assert cancelled == [409]
    hold = admin.get(models.Reservation, uuid.UUID(hold_id))
    stock = admin.get(models.Stock, shop["stock_id"])
    assert hold is not None and stock is not None
    admin.refresh(stock)
    assert (hold.status, hold.lines[0].cancelled_quantity, stock.reserved) == ("CONFIRMED", 0, 2)


def test_converting_a_special_order_twice_makes_one_hold(
    app_engine: Engine, admin_engine: Engine, admin: Session
) -> None:
    shop = _make_shop(admin, quantity=10)
    order = models.CardRequest(
        id=uuid.uuid4(),
        tenant_id=shop["tenant_id"],
        public_ref=f"Q-{uuid.uuid4().hex[:6]}",
        customer_name="Ana",
        email="ana@example.com",
        card_id=shop["card_id"],
        requested_name="Card",
        quantity=2,
        status="ACCEPTED",
        currency="RSD",
        finish="nonfoil",
        condition="NM",
        language="en",
    )
    admin.add(order)
    admin.commit()
    maker = sessionmaker(bind=app_engine, autoflush=False, expire_on_commit=False)
    barrier = threading.Barrier(2)
    results: list[str] = []

    def convert() -> None:
        with maker() as session:
            set_tenant_context(session, shop["tenant_id"])
            tenant = session.get(models.Tenant, shop["tenant_id"])
            row = session.get(models.CardRequest, order.id)
            assert tenant is not None and row is not None
            barrier.wait(timeout=10)
            try:
                card_requests.convert(session, tenant, row)
                results.append("ok")
            except card_requests.CardRequestError as exc:
                results.append(exc.code)

    threads = [threading.Thread(target=convert) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)

    assert sorted(results) == ["invalid_status", "ok"]
    with Session(admin_engine) as check:
        stock = check.get(models.Stock, shop["stock_id"])
        assert stock is not None and stock.reserved == 2


def test_two_workers_remind_a_shop_once_and_release_a_request_once(app_engine: Engine, admin: Session) -> None:
    shop = _make_shop(admin, quantity=2, reserved=0)
    tenant = admin.get_one(models.Tenant, shop["tenant_id"])
    admin.add(models.User(id=uuid.uuid4(), tenant_id=tenant.id, email="owner@example.com", role="owner"))
    admin.commit()
    request, _token = reservations.create_reservation(admin, tenant, _payload(shop["stock_id"]))

    def count(kind: str) -> int:
        admin.rollback()
        rows = select(func.count()).select_from(models.Notification)
        return (
            admin.scalar(rows.where(models.Notification.tenant_id == tenant.id, models.Notification.kind == kind)) or 0
        )

    def twice(job) -> None:
        def run(_index: int) -> None:
            with Session(app_engine, expire_on_commit=False) as session:
                job(session)

        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(run, range(2)))

    request.created_at = models.utcnow() - timedelta(days=1)
    admin.commit()
    twice(reservations.remind_about_waiting_requests)
    assert count("RESERVATION_REMINDER") == 1

    request.created_at = models.utcnow() - timedelta(days=3)
    admin.commit()
    twice(reservations.expire_due_reservations)
    assert count("RESERVATION_EXPIRED") == 1
    admin.refresh(request)
    assert (request.status, admin.get_one(models.Stock, shop["stock_id"]).reserved) == ("EXPIRED", 0)


def test_deleting_stock_keeps_its_movements(api: TestClient, admin: Session) -> None:
    shop = _make_shop(admin, quantity=3)
    _owner, headers = _make_owner(admin, shop)
    sale = {"quantity": 1, "reason": "in store"}
    assert api.post(f"/v1/staff/stock/{shop['stock_id']}/sell", json=sale, headers=headers).status_code == 200
    assert api.post("/v1/staff/stock/archive", headers=headers).status_code == 200
    assert api.delete("/v1/staff/stock/archive", headers=headers).json()["deleted"] == 1
    movement = admin.scalar(select(models.StockMovement).where(models.StockMovement.tenant_id == shop["tenant_id"]))
    assert movement is not None
    assert (movement.stock_id, movement.unit_price_minor) == (None, 125000)


def test_concurrent_attempts_are_all_counted(admin_engine: Engine, app_engine: Engine) -> None:
    shared = DatabaseLimiter(app_engine)
    shared.reset()
    with ThreadPoolExecutor(max_workers=8) as pool:
        waits = list(pool.map(lambda _: shared.hit("k", limit=10, window_seconds=60), range(30)))
    assert waits.count(None) == 10
    assert shared.peek("k", limit=10, window_seconds=60) is not None


def test_two_currency_changes_at_once_convert_prices_once(
    api: TestClient, admin: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    def rate(source: str, target: str) -> exchange_rates.ExchangeRate:
        value = {("RSD", "EUR"): "0.0085"}[source, target]
        return exchange_rates.ExchangeRate(source, target, Decimal(value), date(2026, 12, 30))

    monkeypatch.setattr(exchange_rates, "get_latest_rate", rate)
    shop = _make_shop(admin, quantity=3)
    _owner, headers = _make_owner(admin, shop)
    sale = {"quantity": 1, "reason": "in store"}
    assert api.post(f"/v1/staff/stock/{shop['stock_id']}/sell", json=sale, headers=headers).status_code == 200

    def change(_: int) -> int:
        return api.patch("/v1/staff/settings", json={"currency": "EUR"}, headers=headers).status_code

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert list(pool.map(change, range(2))) == [200, 200]
    stock = admin.get_one(models.Stock, shop["stock_id"], populate_existing=True)
    assert (stock.price_minor, stock.currency) == (1063, "EUR")
    today = api.get("/v1/staff/dashboard", headers=headers).json()
    assert (today["today_sales_total_minor"], today["currency"]) == (1063, "EUR")
