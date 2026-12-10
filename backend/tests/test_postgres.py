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
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import Engine, create_engine, func, make_url, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session, sessionmaker

from app import models, schemas
from app.constants import RESERVATION_ACTIVE_STATUSES
from app.db import (
    set_customer_context,
    set_push_worker_context,
    set_tenant_context,
    set_wishlist_worker_context,
)
from app.services import accounts, audit, reservations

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
