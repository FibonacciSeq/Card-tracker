"""SQLAlchemy models for the multi-tenant platform."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    false,
    func,
    text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship

from app.constants import (
    CANCEL_SOURCES,
    CANCELLATION_REASONS,
    CARD_REQUEST_STATUSES,
    CONDITIONS,
    DEFAULT_AUDIT_LOG_RETENTION_DAYS,
    DEFAULT_CURRENCY,
    DEFAULT_HOLD_HOURS,
    DEFAULT_LOCALE,
    DEFAULT_TIMEZONE,
    FINISHES,
    MAX_ARCHIVE_RETENTION_DAYS,
    MAX_AUDIT_LOG_RETENTION_DAYS,
    MAX_HOLD_HOURS,
    PUSH_PLATFORMS,
    RESERVATION_STATUSES,
    STOCK_MOVEMENT_KINDS,
    USER_ROLES,
    sql_in,
)


def utcnow() -> datetime:
    return datetime.now(UTC)


class Base(DeclarativeBase):
    pass


class Tenant(Base):
    __tablename__ = "tenants"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    slug: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(20), default="active")
    locale: Mapped[str] = mapped_column(String(10), default=DEFAULT_LOCALE)
    currency: Mapped[str] = mapped_column(String(3), default=DEFAULT_CURRENCY)
    timezone: Mapped[str] = mapped_column(String(64), default=DEFAULT_TIMEZONE)
    plan_code: Mapped[str] = mapped_column(String(40), default="starter")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    settings: Mapped[TenantSettings | None] = relationship(
        back_populates="tenant", cascade="all, delete-orphan", uselist=False
    )


class TenantSettings(Base):
    __tablename__ = "tenant_settings"

    tenant_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), primary_key=True)
    brand_name: Mapped[str | None] = mapped_column(String(200))
    logo_url: Mapped[str | None] = mapped_column(Text)
    colors: Mapped[dict] = mapped_column(JSON, default=dict)
    hero: Mapped[dict] = mapped_column(JSON, default=dict)
    contact: Mapped[dict] = mapped_column(JSON, default=dict)
    show_address: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    hours: Mapped[dict] = mapped_column(JSON, default=dict)
    payment_instructions: Mapped[str] = mapped_column(Text, default="")
    hold_hours: Mapped[int] = mapped_column(Integer, default=DEFAULT_HOLD_HOURS)
    allow_backorders: Mapped[bool] = mapped_column(Boolean, default=False)
    directory_opt_in: Mapped[bool] = mapped_column(Boolean, default=True)
    notification_email: Mapped[str | None] = mapped_column(String(320))
    features: Mapped[dict] = mapped_column(JSON, default=dict)
    stock_import_pricing: Mapped[dict | None] = mapped_column(JSON)
    scryfall_pricing: Mapped[dict | None] = mapped_column(JSON)
    archive_retention_days: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    audit_log_retention_days: Mapped[int] = mapped_column(
        Integer,
        default=DEFAULT_AUDIT_LOG_RETENTION_DAYS,
        server_default=str(DEFAULT_AUDIT_LOG_RETENTION_DAYS),
    )
    allow_customer_cancel_after_confirm: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    tenant: Mapped[Tenant] = relationship(back_populates="settings")

    __table_args__ = (
        CheckConstraint(f"hold_hours >= 1 AND hold_hours <= {MAX_HOLD_HOURS}", name="ck_settings_hold_hours"),
        CheckConstraint(
            f"archive_retention_days >= 0 AND archive_retention_days <= {MAX_ARCHIVE_RETENTION_DAYS}",
            name="ck_settings_archive_retention_days",
        ),
        CheckConstraint(
            f"audit_log_retention_days >= 0 AND audit_log_retention_days <= {MAX_AUDIT_LOG_RETENTION_DAYS}",
            name="ck_settings_audit_log_retention_days",
        ),
    )


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    email: Mapped[str] = mapped_column(String(320), index=True)
    password_hash: Mapped[str | None] = mapped_column(Text)
    role: Mapped[str] = mapped_column(String(20), default="customer")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    display_name: Mapped[str | None] = mapped_column(String(200))
    phone: Mapped[str | None] = mapped_column(String(50))
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    push_notifications_enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    email_notifications_enabled: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    quiet_hours_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    notifications_opt_out: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    @property
    def has_password(self) -> bool:
        """True when this customer can sign in with a password."""
        return bool(self.password_hash)

    __table_args__ = (
        UniqueConstraint("tenant_id", "email", name="uq_users_tenant_email"),
        CheckConstraint(sql_in("role", USER_ROLES), name="ck_users_role"),
        Index(
            "uq_users_customer_global_email",
            func.lower(email),
            unique=True,
            postgresql_where=text("role = 'customer' AND tenant_id IS NULL"),
            sqlite_where=text("role = 'customer' AND tenant_id IS NULL"),
        ),
    )


class CustomerOtpChallenge(Base):
    """A short-lived email login code.

    The challenge row doubles as the email job. The six-digit code is derived
    from the challenge id and server secret, so no plaintext code is stored.
    """

    __tablename__ = "customer_otp_challenges"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(320), index=True)
    # login, signup, password_reset, email_change, staff_signup, or
    # staff_password_reset. Scoping the challenge stops a code issued for one
    # flow from being redeemed by another.
    purpose: Mapped[str] = mapped_column(String(20), default="login", server_default="login")
    # Set for an email-change challenge; other customer flows leave it NULL.
    user_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    # Set for staff challenges so a code is bound to one shop.
    tenant_slug: Mapped[str | None] = mapped_column(String(80))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    email_sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    email_attempts: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    next_email_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    email_error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (
        Index("ix_otp_email_created", "email", "created_at"),
        Index("ix_otp_email_purpose_created", "email", "purpose", "created_at"),
        Index("ix_otp_pending_email", "email_sent_at", "next_email_attempt_at"),
        Index("ix_otp_expires", "expires_at"),
        Index("ix_otp_user_created", "user_id", "created_at"),
        Index("ix_otp_tenant_slug", "tenant_slug"),
    )


class PushToken(Base):
    """A native APNs or FCM registration owned by one customer."""

    __tablename__ = "push_tokens"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token: Mapped[str] = mapped_column(Text)
    # Index the digest instead of the token: platform token lengths vary and
    # SQL Server cannot index a long text column.
    token_hash: Mapped[str] = mapped_column(String(64))
    platform: Mapped[str] = mapped_column(String(20))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Delivery diagnostics: the token itself is never stored in the error.
    failure_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    last_failure_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_error: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (
        UniqueConstraint("token_hash", name="uq_push_tokens_hash"),
        CheckConstraint(sql_in("platform", PUSH_PLATFORMS), name="ck_push_tokens_platform"),
        Index("ix_push_tokens_user_active", "user_id", "revoked_at"),
    )


class FavoriteShop(Base):
    """A shop a signed-in customer wants stock updates about.

    The customer app keeps the visible favorites on the device; these rows are
    the account-linked notification subscriptions synced from it.
    """

    __tablename__ = "favorite_shops"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    # Dedupe marker: one notification per stock row per follower.
    last_notified_stock_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("stock.id", ondelete="SET NULL"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (
        UniqueConstraint("tenant_id", "user_id", name="uq_favorite_shops_subscription"),
        Index("ix_favorite_shops_user_created", "user_id", "created_at"),
    )


class WishlistItem(Base):
    """A card a signed-in customer wants to hear about when any shop stocks it."""

    __tablename__ = "wishlist_items"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    card_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("cards.id", ondelete="CASCADE"), index=True)
    # Dedupe marker: one notification per stock row per wishlisted card.
    last_notified_stock_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid, ForeignKey("stock.id", ondelete="SET NULL"), index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (
        UniqueConstraint("user_id", "card_id", name="uq_wishlist_items_card"),
        Index("ix_wishlist_items_user_created", "user_id", "created_at"),
    )


class CustomerRefreshToken(Base):
    """A refresh token used to reissue a customer access token without a new OTP."""

    __tablename__ = "customer_refresh_tokens"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    replaced_by: Mapped[uuid.UUID | None] = mapped_column(
        Uuid,
        ForeignKey("customer_refresh_tokens.id", ondelete="SET NULL"),
        index=True,
    )
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    __table_args__ = (Index("ix_customer_refresh_tokens_user_active", "user_id", "revoked_at"),)


class Card(Base):
    __tablename__ = "cards"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    game_code: Mapped[str] = mapped_column(String(20), default="mtg", index=True)
    provider: Mapped[str] = mapped_column(String(40), default="scryfall")
    provider_card_id: Mapped[str] = mapped_column(String(120))
    name: Mapped[str] = mapped_column(String(300), index=True)
    set_code: Mapped[str] = mapped_column(String(20), default="")
    set_name: Mapped[str] = mapped_column(String(200), default="")
    collector_number: Mapped[str] = mapped_column(String(40), default="")
    rarity: Mapped[str] = mapped_column(String(40), default="")
    type_line: Mapped[str] = mapped_column(String(300), default="")
    colors: Mapped[list] = mapped_column(JSON, default=list)
    cmc: Mapped[float] = mapped_column(Float, default=0.0, server_default=text("0"))
    image_small: Mapped[str | None] = mapped_column(Text)
    image_normal: Mapped[str | None] = mapped_column(Text)
    image_large: Mapped[str | None] = mapped_column(Text)
    scryfall_prices: Mapped[dict | None] = mapped_column(JSON)
    raw: Mapped[dict] = mapped_column(JSON, default=dict)

    __table_args__ = (
        UniqueConstraint("provider", "provider_card_id", name="uq_cards_provider_id"),
        Index("ix_cards_name_lower", "name"),
    )


class Stock(Base):
    __tablename__ = "stock"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    card_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("cards.id"), index=True)
    finish: Mapped[str] = mapped_column(String(20), default=FINISHES[0])
    condition: Mapped[str] = mapped_column(String(10), default=CONDITIONS[0])
    language: Mapped[str] = mapped_column(String(10), default=DEFAULT_LOCALE)
    quantity: Mapped[int] = mapped_column(Integer, default=0)
    reserved: Mapped[int] = mapped_column(Integer, default=0)
    price_minor: Mapped[int] = mapped_column(Integer, default=0)
    currency: Mapped[str] = mapped_column(String(3), default=DEFAULT_CURRENCY)
    # The shop set this price itself, so following Scryfall does not change it.
    keep_price: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    is_online: Mapped[bool] = mapped_column(Boolean, default=True)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # When the shop last worked on this row. A week later it is asked to count
    # the card again, so holds and price updates must leave this alone.
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    card: Mapped[Card] = relationship()

    @property
    def available(self) -> int:
        return max(0, self.quantity - self.reserved)

    __table_args__ = (
        UniqueConstraint("tenant_id", "card_id", "finish", "condition", "language", name="uq_stock_variant"),
        CheckConstraint("quantity >= 0", name="ck_stock_quantity"),
        CheckConstraint("reserved >= 0", name="ck_stock_reserved"),
        CheckConstraint("reserved <= quantity", name="ck_stock_reserved_le_quantity"),
        CheckConstraint("price_minor >= 0", name="ck_stock_price"),
        CheckConstraint(sql_in("finish", FINISHES), name="ck_stock_finish"),
        CheckConstraint(sql_in("condition", CONDITIONS), name="ck_stock_condition"),
        Index("ix_stock_tenant_card", "tenant_id", "card_id"),
        Index("ix_stock_tenant_archived", "tenant_id", "archived_at"),
    )


class Reservation(Base):
    __tablename__ = "reservations"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    public_ref: Mapped[str] = mapped_column(String(20))
    customer_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    customer_name: Mapped[str] = mapped_column(String(200))
    email: Mapped[str] = mapped_column(String(320))
    phone: Mapped[str] = mapped_column(String(50), default="")
    note: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="REQUESTED")
    total_minor: Mapped[int] = mapped_column(Integer, default=0)
    currency: Mapped[str] = mapped_column(String(3), default=DEFAULT_CURRENCY)
    # Empty until the shop confirms: the hold time starts then.
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    source: Mapped[str] = mapped_column(String(10), default="app")
    access_token_hash: Mapped[str | None] = mapped_column(String(64))
    cancel_reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancelled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_source: Mapped[str | None] = mapped_column(String(20))
    cancel_reason_code: Mapped[str | None] = mapped_column(String(30))
    cancel_note: Mapped[str | None] = mapped_column(Text)
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ready_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # Customer-side delete marker. The reservation row stays with the tenant so
    # shops keep their sale/release history; only the customer's own views hide it.
    customer_deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    lines: Mapped[list[ReservationLine]] = relationship(
        back_populates="reservation", cascade="all, delete-orphan", order_by="ReservationLine.name"
    )

    __table_args__ = (
        UniqueConstraint("tenant_id", "public_ref", name="uq_reservations_ref"),
        CheckConstraint(sql_in("status", RESERVATION_STATUSES), name="ck_reservations_status"),
        Index("ix_reservations_due", "status", "expires_at"),
        Index("ix_reservations_tenant_status", "tenant_id", "status", "created_at"),
        Index("ix_reservations_customer", "customer_id", "created_at"),
        Index("ix_reservations_tenant_customer", "tenant_id", "customer_id", "created_at"),
        CheckConstraint(sql_in("cancel_source", CANCEL_SOURCES), name="ck_reservations_cancel_source"),
        CheckConstraint(
            sql_in("cancel_reason_code", CANCELLATION_REASONS),
            name="ck_reservations_cancel_reason_code",
        ),
    )


class ReservationLine(Base):
    __tablename__ = "reservation_lines"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    reservation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid, ForeignKey("reservations.id", ondelete="CASCADE"), index=True
    )
    stock_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("stock.id", ondelete="SET NULL"), index=True)
    card_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("cards.id"))
    name: Mapped[str] = mapped_column(String(300))
    set_code: Mapped[str] = mapped_column(String(20), default="")
    collector_number: Mapped[str] = mapped_column(String(40), default="")
    finish: Mapped[str] = mapped_column(String(20))
    condition: Mapped[str] = mapped_column(String(10))
    language: Mapped[str] = mapped_column(String(10))
    quantity: Mapped[int] = mapped_column(Integer)
    completed_quantity: Mapped[int] = mapped_column(Integer, default=0)
    cancelled_quantity: Mapped[int] = mapped_column(Integer, default=0)
    unit_price_minor: Mapped[int] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3))

    reservation: Mapped[Reservation] = relationship(back_populates="lines")
    stock: Mapped[Stock | None] = relationship()
    card: Mapped[Card] = relationship()

    @property
    def remaining(self) -> int:
        return self.quantity - self.completed_quantity - self.cancelled_quantity

    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_lines_quantity"),
        CheckConstraint("completed_quantity >= 0", name="ck_lines_completed"),
        CheckConstraint("cancelled_quantity >= 0", name="ck_lines_cancelled"),
        CheckConstraint("completed_quantity + cancelled_quantity <= quantity", name="ck_lines_resolved"),
    )


class StockMovement(Base):
    __tablename__ = "stock_movements"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(Uuid, index=True)
    # Empty once archived stock is permanently deleted: the history outlives it.
    stock_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("stock.id", ondelete="SET NULL"), index=True)
    # What an in-store sale was sold for. App sales keep it on the hold's line.
    unit_price_minor: Mapped[int | None] = mapped_column(Integer)
    # Empty means the shop's present currency; changing that fills this in.
    currency: Mapped[str | None] = mapped_column(String(3))
    reservation_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    line_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    kind: Mapped[str] = mapped_column(String(20))
    on_hand_delta: Mapped[int] = mapped_column(Integer, default=0)
    reserved_delta: Mapped[int] = mapped_column(Integer, default=0)
    on_hand_after: Mapped[int] = mapped_column(Integer)
    reserved_after: Mapped[int] = mapped_column(Integer)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    reason: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (
        CheckConstraint(sql_in("kind", STOCK_MOVEMENT_KINDS), name="ck_movements_kind"),
        Index("ix_movements_tenant_time", "tenant_id", "created_at"),
        Index("ix_movements_stock_time", "stock_id", "created_at"),
    )


class Notification(Base):
    __tablename__ = "notifications"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(Uuid, index=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    kind: Mapped[str] = mapped_column(String(60))
    payload: Mapped[dict] = mapped_column(JSON, default=dict)
    channel: Mapped[str] = mapped_column(String(20), default="in_app")
    recipient: Mapped[str | None] = mapped_column(String(320))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    next_attempt_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (
        Index("ix_notifications_pending", "sent_at", "next_attempt_at"),
        Index("ix_notifications_user_id_id", "user_id", "id"),
    )


class CardRequest(Base):
    """A customer asking the shop to source a card it does not have."""

    __tablename__ = "card_requests"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    public_ref: Mapped[str] = mapped_column(String(20))
    customer_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    customer_name: Mapped[str] = mapped_column(String(200))
    email: Mapped[str] = mapped_column(String(320))
    phone: Mapped[str] = mapped_column(String(50), default="")
    card_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("cards.id"))
    requested_name: Mapped[str] = mapped_column(String(300))
    set_code: Mapped[str] = mapped_column(String(20), default="")
    collector_number: Mapped[str] = mapped_column(String(40), default="")
    finish: Mapped[str] = mapped_column(String(20), default=FINISHES[0])
    condition: Mapped[str] = mapped_column(String(10), default=CONDITIONS[0])
    language: Mapped[str] = mapped_column(String(10), default=DEFAULT_LOCALE)
    quantity: Mapped[int] = mapped_column(Integer, default=1)
    target_price_minor: Mapped[int | None] = mapped_column(Integer)
    currency: Mapped[str] = mapped_column(String(3), default=DEFAULT_CURRENCY)
    customer_note: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="REQUESTED")
    quote_price_minor: Mapped[int | None] = mapped_column(Integer)
    quote_currency: Mapped[str | None] = mapped_column(String(3))
    quote_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    vendor_note: Mapped[str] = mapped_column(Text, default="")
    reservation_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("reservations.id", ondelete="SET NULL"))
    access_token_hash: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    reservation: Mapped[Reservation | None] = relationship()
    card: Mapped[Card | None] = relationship()

    __table_args__ = (
        UniqueConstraint("tenant_id", "public_ref", name="uq_card_requests_ref"),
        CheckConstraint("quantity > 0", name="ck_card_requests_quantity"),
        CheckConstraint(sql_in("status", CARD_REQUEST_STATUSES), name="ck_card_requests_status"),
        Index("ix_card_requests_queue", "tenant_id", "status", "created_at"),
        Index("ix_card_requests_customer", "customer_id", "created_at"),
    )


class RestockAlert(Base):
    """A customer waiting for a sold-out variant to come back."""

    __tablename__ = "restock_alerts"

    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    tenant_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("tenants.id", ondelete="CASCADE"), index=True)
    customer_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="SET NULL"))
    customer_name: Mapped[str | None] = mapped_column(String(200))
    email: Mapped[str] = mapped_column(String(320))
    card_id: Mapped[uuid.UUID] = mapped_column(Uuid, ForeignKey("cards.id"), index=True)
    stock_id: Mapped[uuid.UUID | None] = mapped_column(Uuid, ForeignKey("stock.id", ondelete="SET NULL"))
    finish: Mapped[str] = mapped_column(String(20), default=FINISHES[0])
    condition: Mapped[str] = mapped_column(String(10), default=CONDITIONS[0])
    language: Mapped[str] = mapped_column(String(10), default=DEFAULT_LOCALE)
    notified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    manage_token_hash: Mapped[str | None] = mapped_column(String(64))
    manage_token_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (
        UniqueConstraint(
            "tenant_id",
            "email",
            "card_id",
            "finish",
            "condition",
            "language",
            name="uq_restock_alerts_subscription",
        ),
        Index("ix_restock_alerts_variant", "tenant_id", "card_id", "finish", "condition", "language"),
        Index("ix_restock_alerts_customer", "customer_id", "created_at"),
    )


class AuditEvent(Base):
    """Append-only trail of staff actions, used for accountability."""

    __tablename__ = "audit_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(Uuid, index=True)
    actor_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    action: Mapped[str] = mapped_column(String(80), index=True)
    entity_type: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[str] = mapped_column(String(64))
    summary: Mapped[str] = mapped_column(String(500))
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)

    __table_args__ = (Index("ix_audit_events_tenant_created", "tenant_id", "created_at"),)


class CustomerAuditEvent(Base):
    """Append-only trail of global customer account and session events."""

    __tablename__ = "customer_audit_events"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[uuid.UUID] = mapped_column(Uuid, index=True)
    action: Mapped[str] = mapped_column(String(80), index=True)
    entity_type: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[str] = mapped_column(String(64))
    summary: Mapped[str] = mapped_column(String(500))
    data: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)

    __table_args__ = (Index("ix_customer_audit_events_user_created", "user_id", "created_at"),)


class IdempotencyKey(Base):
    __tablename__ = "idempotency_keys"

    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    tenant_id: Mapped[uuid.UUID] = mapped_column(Uuid, index=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(Uuid)
    endpoint: Mapped[str] = mapped_column(String(120))
    request_hash: Mapped[str] = mapped_column(String(64))
    status: Mapped[int] = mapped_column(Integer)
    response: Mapped[dict] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class RateLimit(Base):
    """Attempts counted per limiter key, shared by every API instance.

    Keys are hashes, so the table holds no address or email. It is not tenant
    data: sign-in limits apply before any shop is known.
    """

    __tablename__ = "rate_limits"

    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    hits: Mapped[int] = mapped_column(Integer)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
