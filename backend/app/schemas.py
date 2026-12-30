"""Pydantic request and response models."""

from __future__ import annotations

import re
import uuid
from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator
from pydantic_core import PydanticCustomError

from app.constants import (
    CONDITIONS,
    DEFAULT_AUDIT_LOG_RETENTION_DAYS,
    DEFAULT_HOLD_HOURS,
    DEFAULT_LOCALE,
    DEFAULT_ROUNDING_INCREMENT_MINOR,
    FINISHES,
    MAX_ARCHIVE_RETENTION_DAYS,
    MAX_AUDIT_LOG_RETENTION_DAYS,
    MAX_HOLD_HOURS,
    MAX_MARKUP_PERCENT,
    MAX_PRICE_MINOR,
    MAX_ROUNDING_INCREMENT_MINOR,
    MINOR_UNITS_PER_MAJOR,
    RELIABILITY_WINDOW_DAYS,
    CancellationReason,
    CancelSource,
    Condition,
    Finish,
    NotificationStatus,
    PushPlatform,
    ReservationStatusUpdate,
    ShopCurrency,
    StaffRole,
)
from app.services.email_validation import EmailValidationError, validate_email_address
from app.timeutils import as_utc


def _deliverable_email(value: str) -> str:
    try:
        return validate_email_address(value)
    except EmailValidationError as exc:
        raise PydanticCustomError("email_not_deliverable", str(exc)) from exc


def _required_phone(value: str) -> str:
    phone = value.strip()
    if not phone:
        raise PydanticCustomError("phone_required", "Phone number is required.")

    digits = "".join(ch for ch in phone if ch.isdigit())
    allowed = set("+0123456789 ()-./")
    has_invalid_chars = any(ch not in allowed for ch in phone)
    has_bad_plus = phone.count("+") > 1 or ("+" in phone and not phone.startswith("+"))
    if has_invalid_chars or has_bad_plus or not (7 <= len(digits) <= 15):
        raise PydanticCustomError("phone_invalid", "Enter a valid phone number.")
    return phone


def _optional_required_phone(value: str | None) -> str | None:
    if value is None:
        return None
    return _required_phone(value)


# Input addresses that must point at a domain able to receive mail. Login and
# OTP-verification payloads deliberately keep plain EmailStr: an existing
# account must still be able to sign in if its DNS records are temporarily
# unavailable, and OTP verification already proves control of the mailbox.
# SQLite returns times without a zone, which browsers would read as local time.
UtcDatetime = Annotated[datetime, AfterValidator(as_utc)]

DeliverableEmail = Annotated[EmailStr, AfterValidator(_deliverable_email)]

# Both order forms (holds and special orders) share CustomerIn, so a non-empty
# phone is required for every customer order.
RequiredPhone = Annotated[str, Field(min_length=1, max_length=50), AfterValidator(_required_phone)]

# Account PATCHes stay partial, but a phone that is sent cannot clear the field.
OptionalRequiredPhone = Annotated[str | None, Field(max_length=50), AfterValidator(_optional_required_phone)]


class Money(BaseModel):
    amount_minor: int
    currency: str


ClockTime = Annotated[str, Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$", examples=["10:00"])]


class DayHours(BaseModel):
    """One day's hours on the shop's own clock. A close before the open is after midnight.

    00:00 to 24:00 is the whole day, for a shop that never closes.
    """

    model_config = ConfigDict(extra="forbid")

    open: ClockTime
    close: Annotated[str, Field(pattern=r"^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$", examples=["20:00"])]

    @model_validator(mode="after")
    def _has_length(self) -> DayHours:
        if self.open == self.close:
            raise ValueError("Opening and closing time must differ")
        return self


class OpeningHours(BaseModel):
    """A usual week. A day without hours is a closed day.

    A shop open 24/7 has 00:00 to 24:00 on every day; 24:00 is not used otherwise.
    """

    model_config = ConfigDict(extra="forbid")

    mon: DayHours | None = None
    tue: DayHours | None = None
    wed: DayHours | None = None
    thu: DayHours | None = None
    fri: DayHours | None = None
    sat: DayHours | None = None
    sun: DayHours | None = None

    @model_validator(mode="after")
    def _always_open_all_week(self) -> OpeningHours:
        days = [self.mon, self.tue, self.wed, self.thu, self.fri, self.sat, self.sun]
        whole_days = [day is not None and (day.open, day.close) == ("00:00", "24:00") for day in days]
        if any(day is not None and day.close == "24:00" for day in days) and not all(whole_days):
            raise ValueError("Close at 24:00 only when open 00:00 to 24:00 every day")
        return self

    @property
    def always_open(self) -> bool:
        return self.mon is not None and self.mon.close == "24:00"


class ShopOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    slug: str
    name: str
    locale: str
    currency: str
    timezone: str
    brand_name: str | None = None
    logo_url: str | None = None
    colors: dict = Field(default_factory=dict)
    hero: dict = Field(default_factory=dict)
    contact: dict = Field(default_factory=dict)
    hours: OpeningHours | None = Field(
        default=None, description="Null until the shop sets its hours. Treat it as open 24/7 until then."
    )
    payment_instructions: str = ""
    hold_hours: int = DEFAULT_HOLD_HOURS
    allow_backorders: bool = False
    directory_opt_in: bool = False


class ShopSearchOut(ShopOut):
    """Directory row enriched with availability for a product search.

    ``product_variant_count`` is zero when the caller did not search by
    product. A positive count with ``product_available`` of zero means the
    product is listed by the shop but is currently sold out.
    """

    product_variant_count: int = 0
    product_available: int = 0
    product_from_price: Money | None = None


class StaffShopOut(ShopOut):
    """Staff view: adds settings that must not appear on the public profile."""

    show_address: bool = False
    scryfall_pricing_enabled: bool = False
    scryfall_min_price_minor: int = 0
    scryfall_markup_percent: int = 0
    scryfall_rounding_increment: int = DEFAULT_ROUNDING_INCREMENT_MINOR // MINOR_UNITS_PER_MAJOR
    repriced_stock: int | None = None
    stock_without_scryfall_prices: int | None = None
    archive_retention_days: int = 0
    audit_log_retention_days: int = DEFAULT_AUDIT_LOG_RETENTION_DAYS
    allow_customer_cancel_after_confirm: bool = False


class CardOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    set_code: str
    set_name: str
    collector_number: str
    rarity: str
    type_line: str
    cmc: float = 0.0
    colors: list[str] = Field(default_factory=list)
    image_small: str | None = None
    image_normal: str | None = None
    image_large: str | None = None
    finishes: list[Finish] = Field(default_factory=lambda: [FINISHES[0]])


class StockItemOut(BaseModel):
    stock_id: uuid.UUID
    card: CardOut
    finish: str
    condition: str
    language: str
    price: Money
    available: int
    is_online: bool
    updated_at: UtcDatetime


class StockListOut(BaseModel):
    items: list[StockItemOut]
    next_cursor: str | None = None


class FacetValueOut(BaseModel):
    value: str
    count: int


class FacetsOut(BaseModel):
    sets: list[FacetValueOut]
    rarities: list[FacetValueOut]
    finishes: list[FacetValueOut]
    conditions: list[FacetValueOut]
    languages: list[FacetValueOut]


class CustomerIn(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    email: DeliverableEmail
    phone: RequiredPhone


class ReservationItemIn(BaseModel):
    stock_id: uuid.UUID
    quantity: int = Field(gt=0, le=999)


class ReservationCreate(BaseModel):
    customer: CustomerIn
    note: str = Field(default="", max_length=2000)
    items: list[ReservationItemIn] = Field(min_length=1, max_length=50)


class ReservationLineOut(BaseModel):
    line_id: uuid.UUID
    stock_id: uuid.UUID | None
    name: str
    set_code: str
    collector_number: str
    finish: str
    condition: str
    language: str
    quantity: int
    completed_quantity: int
    cancelled_quantity: int
    unit_price: Money
    image_small: str | None = None
    image_normal: str | None = None


class ReservationCancelIn(BaseModel):
    reason: CancellationReason
    note: str = Field(default="", max_length=200)

    @model_validator(mode="after")
    def _note_required_for_other(self):
        if self.reason == "OTHER" and not self.note.strip():
            raise ValueError("A note is required when the reason is OTHER.")
        return self


class ReservationOut(BaseModel):
    id: uuid.UUID
    public_ref: str
    status: str
    expires_at: UtcDatetime | None = Field(
        default=None, description="When the hold ends. Null until the shop confirms the request."
    )
    confirm_by: UtcDatetime | None = Field(
        default=None, description="When a waiting request is released. Null once the shop has answered."
    )
    created_at: UtcDatetime
    total: Money
    shop: dict
    customer_name: str
    lines: list[ReservationLineOut]
    access_token: str | None = None
    can_cancel: bool = True
    cancel_source: CancelSource | None = None
    cancel_reason_code: CancellationReason | None = None
    cancel_note: str | None = None
    confirmed_at: UtcDatetime | None = None
    ready_at: UtcDatetime | None = None


class CustomerReliabilityOut(BaseModel):
    """Staff-only reliability summary. Never returned to customers."""

    window_days: int = RELIABILITY_WINDOW_DAYS
    total: int
    completed: int
    customer_cancelled: int
    confirmed_then_expired: int
    staff_cancelled: int
    expired_before_confirm: int
    label: str


class StaffReservationOut(ReservationOut):
    """Staff view: adds the contact details and note needed to act on a hold."""

    customer_email: EmailStr
    customer_phone: str
    note: str


class ReservationSummaryOut(BaseModel):
    id: uuid.UUID
    public_ref: str
    customer_name: str
    status: str
    expires_at: UtcDatetime | None = Field(
        default=None, description="When the hold ends. Null until the shop confirms the request."
    )
    confirm_by: UtcDatetime | None = Field(
        default=None, description="When a waiting request is released. Null once the shop has answered."
    )
    created_at: UtcDatetime
    total: Money
    line_count: int


class StaffReservationSummaryOut(ReservationSummaryOut):
    copy_count: int = Field(description="Copies in the reservation, without the cancelled ones.")


class StaffLoginIn(BaseModel):
    tenant_slug: str
    email: EmailStr
    password: str


class StaffShopDetails(BaseModel):
    """Shop and owner details shared by staff signup request and verification."""

    tenant_name: str = Field(min_length=2, max_length=200)
    tenant_slug: str = Field(min_length=2, max_length=80)
    email: DeliverableEmail
    display_name: str | None = Field(default=None, max_length=200)

    @field_validator("tenant_name", "display_name", mode="before")
    @classmethod
    def _strip_optional_text(cls, value: object) -> object:
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value

    @field_validator("tenant_slug", mode="before")
    @classmethod
    def _normalize_slug(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("tenant_slug")
    @classmethod
    def _validate_slug(cls, value: str) -> str:
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", value):
            raise ValueError("Use lowercase letters, numbers, and single hyphens.")
        return value


class StaffSignupRequestIn(StaffShopDetails):
    pass


class StaffSignupVerifyIn(StaffShopDetails):
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    password: str = Field(min_length=8, max_length=128)


class StaffSignupIn(StaffShopDetails):
    """Legacy direct shop signup payload retained for existing admin clients."""

    password: str = Field(min_length=10, max_length=200)


class StaffPasswordResetRequestIn(BaseModel):
    tenant_slug: str = Field(min_length=2, max_length=80)
    email: DeliverableEmail

    @field_validator("tenant_slug", mode="before")
    @classmethod
    def _normalize_slug(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("tenant_slug")
    @classmethod
    def _validate_slug(cls, value: str) -> str:
        if not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", value):
            raise ValueError("Use lowercase letters, numbers, and single hyphens.")
        return value


class StaffPasswordResetVerifyIn(StaffPasswordResetRequestIn):
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    password: str = Field(min_length=8, max_length=128)


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int


class StaffMeOut(BaseModel):
    id: uuid.UUID
    tenant_id: uuid.UUID
    email: EmailStr
    role: str
    display_name: str | None = None


class OtpRequestIn(BaseModel):
    email: DeliverableEmail


class OtpRequestOut(BaseModel):
    expires_in: int
    resend_after: int
    debug_code: str | None = None


class OtpVerifyIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class PasswordLoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class SignupVerifyIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    password: str = Field(min_length=8, max_length=128)


class PasswordResetVerifyIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    password: str = Field(min_length=8, max_length=128)


class PasswordChangeIn(BaseModel):
    """Set a password, or replace one after proving the current password.

    ``current_password`` is omitted only for a legacy account that signed in
    through a one-time code and does not have a password yet.
    """

    current_password: str | None = Field(default=None, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class EmailChangeRequestIn(BaseModel):
    email: DeliverableEmail


class EmailChangeVerifyIn(BaseModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class CustomerRefreshIn(BaseModel):
    refresh_token: str = Field(min_length=16, max_length=512)


class CustomerLogoutIn(BaseModel):
    """Optional body for a single-device logout.

    Omitting the refresh token keeps the legacy account-wide logout behavior for
    old clients. The mobile app always sends the current device's token.
    """

    refresh_token: str | None = Field(default=None, min_length=16, max_length=512)


class CustomerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: EmailStr
    display_name: str | None = None
    phone: str | None = None
    has_password: bool = False
    push_notifications_enabled: bool = True
    email_notifications_enabled: bool = True
    quiet_hours_enabled: bool = False
    notifications_opt_out: bool = False
    email_verified_at: UtcDatetime | None = None
    created_at: UtcDatetime


class CustomerProfileUpdateIn(BaseModel):
    display_name: str | None = Field(default=None, max_length=200)
    phone: OptionalRequiredPhone = None
    push_notifications_enabled: bool | None = None
    email_notifications_enabled: bool | None = None
    quiet_hours_enabled: bool | None = None
    notifications_opt_out: bool | None = None


class ClaimedOut(BaseModel):
    reservations: int = 0
    restock_alerts: int = 0
    card_requests: int = 0


class CustomerTokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in: int
    refresh_token: str | None = None
    refresh_expires_in: int | None = None
    is_new_account: bool
    customer: CustomerOut
    claimed: ClaimedOut


class PushTokenIn(BaseModel):
    token: str = Field(min_length=16, max_length=4096)
    platform: PushPlatform


class PushTokenOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    platform: str
    created_at: UtcDatetime
    last_seen_at: UtcDatetime
    revoked_at: UtcDatetime | None = None
    failure_count: int = 0
    last_failure_at: UtcDatetime | None = None
    last_error: str | None = None


class PushTokenListOut(BaseModel):
    items: list[PushTokenOut]


class FavoriteShopIn(BaseModel):
    slug: str = Field(min_length=1, max_length=100)


class FavoriteShopsIn(BaseModel):
    slugs: list[FavoriteShopIn] = Field(default_factory=list, max_length=200)


class FavoriteShopOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    slug: str
    name: str
    created_at: UtcDatetime


class FavoriteShopListOut(BaseModel):
    items: list[FavoriteShopOut]


class WishlistAddIn(BaseModel):
    card_ids: list[uuid.UUID] = Field(default_factory=list, max_length=200)


class WishlistItemOut(BaseModel):
    card_id: uuid.UUID
    name: str
    set_code: str
    set_name: str
    collector_number: str
    rarity: str
    image_small: str | None = None
    created_at: UtcDatetime


class WishlistListOut(BaseModel):
    items: list[WishlistItemOut]


class MeNotificationOut(BaseModel):
    id: int
    kind: str
    channel: str
    status: NotificationStatus
    title: str
    shop: dict
    attempts: int
    created_at: UtcDatetime
    sent_at: UtcDatetime | None = None
    next_attempt_at: UtcDatetime | None = None
    error: str | None = None


class MeNotificationListOut(BaseModel):
    items: list[MeNotificationOut]
    next_cursor: str | None = None


class StaffNotificationOut(BaseModel):
    id: int
    kind: str
    title: str
    body: str
    link: str
    read_at: UtcDatetime | None = None
    created_at: UtcDatetime


class StaffNotificationListOut(BaseModel):
    items: list[StaffNotificationOut]
    next_cursor: str | None = None
    unread_count: int


class NotificationReadResultOut(BaseModel):
    updated: int


class MeReservationSummaryOut(ReservationSummaryOut):
    shop: dict


class MeReservationListOut(BaseModel):
    items: list[MeReservationSummaryOut]


class MeRestockAlertOut(BaseModel):
    id: uuid.UUID
    card_id: uuid.UUID
    stock_id: uuid.UUID | None = None
    card_name: str
    set_code: str
    collector_number: str
    finish: str
    condition: str
    language: str
    email: EmailStr
    shop: dict
    created_at: UtcDatetime
    notified_at: UtcDatetime | None = None


class MeRestockAlertListOut(BaseModel):
    items: list[MeRestockAlertOut]


class StaffStockOut(BaseModel):
    stock_id: uuid.UUID
    card: CardOut
    finish: str
    condition: str
    language: str
    on_hand: int
    reserved: int
    available: int
    sold_30d: int
    restock_waiting: int = 0
    price: Money
    keep_price: bool = False
    is_online: bool
    archived_at: UtcDatetime | None = None
    updated_at: UtcDatetime


class StaffStockListOut(BaseModel):
    items: list[StaffStockOut]


class StockArchiveResultOut(BaseModel):
    archived: int
    reserved: int


class StockDeleteResultOut(BaseModel):
    deleted: int
    kept: int = 0


class StockConfirmStaleResultOut(BaseModel):
    confirmed: int


class StockRestoreIn(BaseModel):
    quantity: int | None = Field(default=None, ge=0)


class StockCreateIn(BaseModel):
    card_id: uuid.UUID
    finish: Finish = FINISHES[0]
    condition: Condition = CONDITIONS[0]
    language: str = DEFAULT_LOCALE
    quantity: int = Field(default=0, ge=0)
    price_minor: int = Field(default=0, ge=0)
    currency: str | None = None
    # Leaves the price alone when prices follow Scryfall. Unset: on for a price typed in such a shop.
    keep_price: bool | None = None
    is_online: bool = True


class StockUpdateIn(BaseModel):
    quantity: int | None = Field(default=None, ge=0)
    # The count the editor started from. The save is refused when it has changed
    # since, so a recount cannot undo a sale made in the meantime.
    expected_quantity: int | None = Field(default=None, ge=0)
    price_minor: int | None = Field(default=None, ge=0)
    keep_price: bool | None = None
    is_online: bool | None = None


class StockAdjustIn(BaseModel):
    delta: int
    reason: str = Field(default="manual adjustment", max_length=500)


class StockSellIn(BaseModel):
    quantity: int = Field(gt=0)
    reason: str = Field(default="in-store sale", max_length=500)


class StatusUpdateIn(BaseModel):
    status: ReservationStatusUpdate
    reason: str | None = Field(default=None, max_length=2000)
    reason_code: CancellationReason | None = None
    note: str = Field(default="", max_length=200)


class CompleteLineIn(BaseModel):
    line_id: uuid.UUID
    complete_quantity: int = Field(default=0, ge=0)
    cancel_quantity: int = Field(default=0, ge=0)


class CompleteIn(BaseModel):
    lines: list[CompleteLineIn] | None = None


class RestockAlertCreateIn(BaseModel):
    email: DeliverableEmail
    name: str | None = Field(default=None, max_length=200)
    card_id: uuid.UUID
    finish: Finish = FINISHES[0]
    condition: Condition = CONDITIONS[0]
    language: str = Field(default=DEFAULT_LOCALE, min_length=2, max_length=5)


class RestockUnsubscribeIn(BaseModel):
    email: EmailStr


class RestockAlertOut(BaseModel):
    id: uuid.UUID
    card_id: uuid.UUID
    email: EmailStr
    finish: str
    condition: str
    language: str
    already_subscribed: bool = False
    # Returned once at subscribe time; used by the app to manage the alert.
    manage_token: str | None = None
    created_at: UtcDatetime


class CardRequestCreateIn(BaseModel):
    customer: CustomerIn
    card_id: uuid.UUID | None = None
    requested_name: str = Field(default="", max_length=300)
    set_code: str = Field(default="", max_length=20)
    collector_number: str = Field(default="", max_length=40)
    finish: Finish = FINISHES[0]
    condition: Condition = CONDITIONS[0]
    language: str = Field(default=DEFAULT_LOCALE, min_length=2, max_length=5)
    quantity: int = Field(default=1, ge=1, le=999)
    target_price_minor: int | None = Field(default=None, ge=0)
    note: str = Field(default="", max_length=2000)


class CardRequestOut(BaseModel):
    id: uuid.UUID
    public_ref: str
    status: str
    card_id: uuid.UUID | None = None
    requested_name: str
    set_code: str
    collector_number: str
    finish: str
    condition: str
    language: str
    quantity: int
    target_price: Money | None = None
    quote_price: Money | None = None
    quote_expires_at: UtcDatetime | None = None
    vendor_note: str
    customer_name: str
    reservation_id: uuid.UUID | None = None
    reservation_ref: str | None = None
    created_at: UtcDatetime
    updated_at: UtcDatetime
    access_token: str | None = None
    image_small: str | None = None
    image_normal: str | None = None


class MeCardRequestOut(CardRequestOut):
    shop: dict


class MeCardRequestListOut(BaseModel):
    items: list[MeCardRequestOut]


class StaffCardRequestOut(CardRequestOut):
    customer_email: EmailStr
    customer_phone: str
    customer_note: str


class QuoteIn(BaseModel):
    quote_price_minor: int = Field(ge=0)
    quote_expires_at: UtcDatetime | None = None
    vendor_note: str = Field(default="", max_length=2000)


class DeclineIn(BaseModel):
    vendor_note: str = Field(default="", max_length=2000)


class ConvertIn(BaseModel):
    quantity: int | None = Field(default=None, ge=1, le=999)
    # Which stock row is meant, for an order that has only a typed card name.
    stock_id: uuid.UUID | None = None


class StaffUserOut(BaseModel):
    id: uuid.UUID
    email: EmailStr
    display_name: str | None = None
    role: str
    is_active: bool
    created_at: UtcDatetime


class StaffUserCreateIn(BaseModel):
    email: DeliverableEmail
    display_name: str | None = Field(default=None, max_length=200)
    password: str = Field(min_length=10, max_length=200)
    role: StaffRole = "staff"


class StaffUserUpdateIn(BaseModel):
    display_name: str | None = Field(default=None, max_length=200)
    password: str | None = Field(default=None, min_length=10, max_length=200)
    role: StaffRole | None = None
    is_active: bool | None = None


class AuditEventOut(BaseModel):
    id: int
    action: str
    entity_type: str
    entity_id: str
    summary: str
    actor_id: uuid.UUID | None = None
    actor_email: EmailStr | None = None
    data: dict
    created_at: UtcDatetime


class AuditLogCleanupOut(BaseModel):
    """Result of an owner-triggered activity-log cleanup."""

    deleted: int
    retention_days: int


class StockImportErrorOut(BaseModel):
    row: int
    message: str
    field: str | None = None


class StockCountChangeOut(BaseModel):
    name: str
    set_code: str
    collector_number: str
    finish: str
    condition: str
    language: str
    before: int
    after: int


class ExchangeRateOut(BaseModel):
    source_currency: str
    target_currency: str
    rate: str
    rate_date: str


class StockImportReportOut(BaseModel):
    dry_run: bool
    rows: int
    created: int
    updated: int
    unchanged: int
    errors: list[StockImportErrorOut]
    count_changes_total: int
    # The first of them; a long list would be too much to read.
    count_changes: list[StockCountChangeOut]
    exchange_rates: list[ExchangeRateOut]


class StockImportPricingIn(BaseModel):
    threshold_minor: int = Field(ge=0, le=MAX_PRICE_MINOR)
    fixed_price_minor: int = Field(ge=0, le=MAX_PRICE_MINOR)
    markup_percent: int = Field(ge=0, le=MAX_MARKUP_PERCENT)


class StockImportPricingOut(BaseModel):
    currency: str
    configured: bool
    threshold_minor: int | None = None
    fixed_price_minor: int | None = None
    markup_percent: int | None = None


class DashboardOut(BaseModel):
    pending_reservations: int
    active_reservations: int
    open_requests: int = 0
    today_sales_minor: int
    today_sales_total_minor: int
    currency: str
    low_stock: int
    stale_stock: int


class SettingsUpdateIn(BaseModel):
    currency: ShopCurrency | None = Field(
        default=None, description="Changing it converts stock prices and price rules at the daily rate."
    )
    brand_name: str | None = Field(default=None, max_length=200)
    logo_url: str | None = None
    colors: dict | None = None
    hero: dict | None = None
    contact: dict | None = None
    show_address: bool | None = None
    # Left out of a change, but never null: a shop cannot go back to having no hours.
    hours: OpeningHours = Field(  # type: ignore[assignment]
        default=None, description="The whole week. Hours can be changed but not removed."
    )
    payment_instructions: str | None = Field(default=None, max_length=4000)
    hold_hours: int | None = Field(default=None, ge=1, le=MAX_HOLD_HOURS)
    allow_backorders: bool | None = None
    directory_opt_in: bool | None = None
    scryfall_pricing_enabled: bool | None = None
    scryfall_min_price_minor: int | None = Field(default=None, ge=0, le=MAX_PRICE_MINOR)
    scryfall_markup_percent: int | None = Field(default=None, ge=0, le=MAX_MARKUP_PERCENT)
    scryfall_rounding_increment: int | None = Field(
        default=None, ge=1, le=MAX_ROUNDING_INCREMENT_MINOR // MINOR_UNITS_PER_MAJOR
    )
    archive_retention_days: int | None = Field(default=None, ge=0, le=MAX_ARCHIVE_RETENTION_DAYS)
    audit_log_retention_days: int | None = Field(default=None, ge=0, le=MAX_AUDIT_LOG_RETENTION_DAYS)
    allow_customer_cancel_after_confirm: bool | None = None


class ScryfallRefreshOut(BaseModel):
    """Result of an owner-triggered Scryfall price refresh and stock reprice."""

    cards_refreshed: int
    cards_unavailable: int
    repriced_stock: int
    stock_without_scryfall_prices: int


class WantListMatchIn(BaseModel):
    text: str = Field(min_length=1, max_length=20000)
    format: str | None = Field(default=None, pattern="^(txt|csv)$")


class WantListInputRowOut(BaseModel):
    line: int
    raw: str
    quantity: int
    name: str = ""
    set_code: str = ""
    collector_number: str = ""
    finish: str = ""
    condition: str = ""
    language: str = ""
    error: str | None = None


class WantListCandidateOut(BaseModel):
    card: CardOut


class WantListMatchRowOut(BaseModel):
    line: int
    raw: str
    quantity: int
    status: str
    any_version: bool = Field(description="The line names a card with several printings but no set, so any will do.")
    selected_card_id: uuid.UUID | None = None
    candidates: list[WantListCandidateOut] = Field(default_factory=list)
    error: str | None = None


class WantListMatchOut(BaseModel):
    rows: list[WantListMatchRowOut]
    summary: dict[str, int]


class WantListAvailabilityItemIn(BaseModel):
    card_id: uuid.UUID
    any_version: bool = Field(default=False, description="Count every printing with the same name as this card.")
    quantity: int = Field(default=1, ge=1, le=999)
    finish: str | None = None
    condition: str | None = None
    language: str | None = None


class WantListAvailabilityIn(BaseModel):
    items: list[WantListAvailabilityItemIn] = Field(min_length=1, max_length=200)
    shop_slug: str | None = Field(default=None, max_length=100)


class WantListShopStockOut(BaseModel):
    shop: ShopOut
    card: CardOut
    stock_id: uuid.UUID
    price: Money
    quantity: int
    available: int
    finish: Finish
    condition: Condition
    language: str


class WantListCardAvailabilityOut(BaseModel):
    card: CardOut
    any_version: bool
    requested_quantity: int
    total_available: int
    shop_count: int
    min_price: Money | None = None
    shops: list[WantListShopStockOut] = Field(default_factory=list)


class WantListAvailabilityOut(BaseModel):
    items: list[WantListCardAvailabilityOut]
    summary: dict[str, int]


class ShopCardMatchesIn(BaseModel):
    card_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)


class ShopCardMatchOut(BaseModel):
    card_id: uuid.UUID
    stock_id: uuid.UUID = Field(description="The cheapest copy that can be reserved now.")


class ShopCardMatchesOut(BaseModel):
    """Which of the asked cards one shop has. Quantities are left out on purpose."""

    slug: str
    cards: list[ShopCardMatchOut]
