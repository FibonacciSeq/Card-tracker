"""Notification outbox helpers and plain-text message rendering.

Notifications are queued inside the same transaction as the business event.
Event notifications are delivered in-app (the customer feed) plus optional
push, so a slow SMTP server never slows down a reservation. Email is reserved
for account-security codes, which the worker delivers straight from the OTP
challenge tables.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from sqlalchemy import String, cast, select

from app import models
from app.config import settings
from app.constants import (
    CARD_REQUEST_ACCEPTED,
    CARD_REQUEST_CANCELLED,
    CARD_REQUEST_CONVERTED,
    CARD_REQUEST_CREATED,
    CARD_REQUEST_DECLINED,
    CARD_REQUEST_EXPIRED,
    CARD_REQUEST_QUOTED,
    FAVORITE_SHOP_STOCK,
    REQUEST_ANSWER_DAYS,
    RESERVATION_CANCELLED,
    RESERVATION_COMPLETED,
    RESERVATION_CONFIRMED,
    RESERVATION_CREATED,
    RESERVATION_EXPIRED,
    RESERVATION_READY,
    RESERVATION_REMINDER,
    RESERVATION_UPDATED,
    RESTOCK_AVAILABLE,
    STAFF_ROLES,
    WISHLIST_STOCK,
    NotificationStatus,
)
from app.security import restock_unsubscribe_token
from app.timeutils import as_utc, shop_zone

# Key in ``Session.info`` for the shops whose pushes this session queued.
PUSH_QUEUED = "push_queued"


def enqueue(
    db,
    tenant_id: uuid.UUID,
    kind: str,
    payload: dict,
    *,
    recipient: str | None = None,
    user_id: uuid.UUID | None = None,
    push: bool = False,
) -> models.Notification:
    # In-app rows are delivered the moment they are created: the customer's
    # feed is the delivery. Email rows wait for the worker. Push rows go out
    # right after the request or job that queued them, see ``send_queued_pushes``.
    row = models.Notification(
        tenant_id=tenant_id,
        kind=kind,
        payload=payload,
        recipient=recipient,
        user_id=user_id,
        channel="email" if recipient else "in_app",
        sent_at=None if recipient else models.utcnow(),
    )
    db.add(row)
    if push and user_id is not None:
        db.add(
            models.Notification(
                tenant_id=tenant_id,
                kind=kind,
                payload=payload,
                user_id=user_id,
                channel="push",
            )
        )
        db.info.setdefault(PUSH_QUEUED, set()).add(tenant_id)
    return row


def enqueue_staff(db, tenant_id: uuid.UUID, kind: str, payload: dict) -> list[models.Notification]:
    """Queue an in-app notification for every active staff member of a shop.

    Staff notifications are per-user so each team member has their own unread
    state. They never use the email or push channels: the admin inbox is the
    delivery, and an owner may be working from a desktop browser.
    """
    user_ids = db.scalars(
        select(models.User.id).where(
            models.User.tenant_id == tenant_id,
            models.User.role.in_(STAFF_ROLES),
            models.User.is_active.is_(True),
        )
    ).all()
    return [enqueue(db, tenant_id, kind, payload, user_id=user_id) for user_id in user_ids]


# A card that comes back after this long is news again.
STOCK_NOTICE_REPEAT_DAYS = 30


def recently_told_about(db, tenant_id: uuid.UUID, kind: str, stock_id: uuid.UUID) -> set[uuid.UUID]:
    """Customers who already got a ``kind`` notice covering this stock row."""
    return set(
        db.scalars(
            select(models.Notification.user_id).where(
                models.Notification.tenant_id == tenant_id,
                models.Notification.kind == kind,
                models.Notification.channel == "in_app",
                models.Notification.created_at >= models.utcnow() - timedelta(days=STOCK_NOTICE_REPEAT_DAYS),
                cast(models.Notification.payload, String).like(f"%{stock_id}%"),
            )
        ).all()
    )


SKIPPED_DELIVERY_ERRORS = (
    "Customer notification preferences disabled",
    "No active push token",
)


def delivery_status(row: models.Notification) -> NotificationStatus:
    """Human-readable status for the customer delivery log."""
    if row.sent_at is None:
        return "retrying" if row.attempts else "pending"
    if not row.error:
        return "sent"
    if row.error in SKIPPED_DELIVERY_ERRORS:
        return "skipped"
    return "failed"


def shop_label(tenant: models.Tenant) -> str:
    if tenant.settings and tenant.settings.brand_name:
        return tenant.settings.brand_name
    return tenant.name


def _money(amount_minor: int | None, currency: str | None) -> str:
    if amount_minor is None:
        return "—"
    return f"{amount_minor / 100:.2f} {currency or ''}".strip()


def _when(value: str | None, tenant: models.Tenant) -> str:
    """The time on the shop's clock, for example "Wed 1 Jul, 18:00"."""
    moment = as_utc(datetime.fromisoformat(value)) if value else None
    if moment is None:
        return "—"
    local = moment.astimezone(shop_zone(tenant.timezone))
    return f"{local:%a} {local.day} {local:%b}, {local:%H:%M}"


def _taken_off(payload: dict) -> str:
    """The cards that left a hold, for example "2 x Opt, 1 x Shock", or nothing."""
    return ", ".join(f"{card['quantity']} x {card['name']}" for card in payload.get("taken_off") or [])


def _app_url(path: str) -> str:
    base = (settings.public_app_url or "").rstrip("/")
    if not base:
        return f"cardtracker:/{path}"
    if "://" not in base:
        base = f"https://{base}"
    return f"{base}{path}"


def app_card_url(tenant: models.Tenant, payload: dict) -> str:
    """Canonical public URL that opens the card (or shop) in the customer app."""
    path = f"/shop/{payload.get('shop_slug') or tenant.slug}"
    if payload.get("stock_id"):
        path = f"{path}/card/{payload['stock_id']}"
    return _app_url(path)


def push_url(row: models.Notification, tenant: models.Tenant) -> str:
    """What a tap on the notification opens: the hold, the special order, the card or the shop."""
    payload = row.payload or {}
    if payload.get("reservation_id"):
        return _app_url(f"/reservation/{payload['reservation_id']}")
    if payload.get("request_id"):
        return _app_url(f"/requests/{payload['request_id']}")
    return app_card_url(tenant, payload)


def unsubscribe_url(
    row: models.Notification,
    tenant: models.Tenant,
    *,
    one_click: bool = False,
) -> str | None:
    payload = row.payload or {}
    alert_id = payload.get("alert_id")
    if not alert_id:
        return None
    token = restock_unsubscribe_token(tenant.id, str(alert_id))
    slug = payload.get("shop_slug") or tenant.slug
    base = settings.public_api_url.rstrip("/")
    action = "unsubscribe/one-click" if one_click else "unsubscribe"
    return f"{base}/v1/shops/{slug}/restock-alerts/{alert_id}/{action}?token={token}"


def headers(row: models.Notification, tenant: models.Tenant) -> dict[str, str]:
    """Extra transport headers for one queued notification."""
    if row.kind != RESTOCK_AVAILABLE:
        return {}
    url = unsubscribe_url(row, tenant, one_click=True)
    if not url:
        return {}
    return {
        "List-Unsubscribe": f"<{url}>",
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    }


def render_otp(code: str, expires_seconds: int) -> tuple[str, str]:
    """Render an OTP email without putting the code in a queue payload."""
    subject = "Your Card Tracker sign-in code"
    minutes = max(1, expires_seconds // 60)
    body = (
        f"Your sign-in code is: {code}\n\n"
        f"It expires in {minutes} minute(s). If you did not request this code, "
        f"you can ignore this email."
    )
    return subject, body


def render_email_change_otp(code: str, expires_seconds: int) -> tuple[str, str]:
    """Render the confirmation code for a customer's new email address."""
    subject = "Confirm your new Card Tracker email"
    minutes = max(1, expires_seconds // 60)
    body = (
        f"Your email confirmation code is: {code}\n\n"
        f"It expires in {minutes} minute(s). If you did not request this change, "
        f"you can ignore this email and keep your current address."
    )
    return subject, body


def render_signup_otp(code: str, expires_seconds: int) -> tuple[str, str]:
    """Render the code that verifies a new customer's email address."""
    subject = "Verify your Card Tracker email"
    minutes = max(1, expires_seconds // 60)
    body = (
        f"Your verification code is: {code}\n\n"
        f"It expires in {minutes} minute(s). If you did not create an account, "
        f"you can ignore this email."
    )
    return subject, body


def render_password_reset_otp(code: str, expires_seconds: int) -> tuple[str, str]:
    """Render the code that lets a customer choose a new password."""
    subject = "Reset your Card Tracker password"
    minutes = max(1, expires_seconds // 60)
    body = (
        f"Your password reset code is: {code}\n\n"
        f"It expires in {minutes} minute(s). If you did not request a reset, "
        f"you can ignore this email; your password will not change."
    )
    return subject, body


def render_staff_signup_otp(code: str, expires_seconds: int) -> tuple[str, str]:
    """Render the code that verifies a new shop owner's email address."""
    subject = "Verify your Card Tracker shop email"
    minutes = max(1, expires_seconds // 60)
    body = (
        f"Your shop verification code is: {code}\n\n"
        f"It expires in {minutes} minute(s). If you did not create a shop account, "
        f"you can ignore this email."
    )
    return subject, body


def render_staff_password_reset_otp(code: str, expires_seconds: int) -> tuple[str, str]:
    """Render the code that lets a shop owner or staff choose a new password."""
    subject = "Reset your Card Tracker shop password"
    minutes = max(1, expires_seconds // 60)
    body = (
        f"Your shop password reset code is: {code}\n\n"
        f"It expires in {minutes} minute(s). If you did not request a reset, "
        f"you can ignore this email; your password will not change."
    )
    return subject, body


_OTP_RENDERERS = {
    "login": render_otp,
    "signup": render_signup_otp,
    "password_reset": render_password_reset_otp,
    "email_change": render_email_change_otp,
    "staff_signup": render_staff_signup_otp,
    "staff_password_reset": render_staff_password_reset_otp,
}


def render_otp_for_purpose(
    purpose: str,
    code: str,
    expires_seconds: int,
) -> tuple[str, str]:
    """Pick the email copy that matches the challenge's purpose."""
    renderer = _OTP_RENDERERS.get(purpose, render_otp)
    return renderer(code, expires_seconds)


def render(row: models.Notification, tenant: models.Tenant) -> tuple[str, str]:
    """Return (subject, body) for one queued notification."""
    payload = row.payload or {}
    shop = shop_label(tenant)
    ref = payload.get("public_ref", "")
    kind = row.kind

    if kind == RESERVATION_CREATED:
        subject = f"New reservation {ref} at {shop}"
        body = (
            f"{payload.get('customer_name', 'A customer')} requested "
            f"{payload.get('line_count', 0)} card line(s).\n\n"
            f"Reservation: {ref}\n"
            f"Total: {_money(payload.get('total_minor'), payload.get('currency'))}\n\n"
            f"Open the admin to confirm it. The hold time starts when you do."
        )
        return subject, body

    if kind == RESERVATION_CONFIRMED:
        subject = f"Reservation {ref} confirmed"
        body = (
            f"Good news — your reservation {ref} at {shop} is confirmed.\n"
            f"Please collect it before {_when(payload.get('expires_at'), tenant)}.\n"
            f"The shop has seen the order, so cancel it directly with the shop."
        )
        return subject, body

    if kind == RESERVATION_READY:
        subject = f"Your cards are ready — {ref}"
        body = (
            f"Your reservation {ref} at {shop} is ready for pickup.\n"
            f"We will hold it until {_when(payload.get('expires_at'), tenant)}."
        )
        return subject, body

    if kind == RESERVATION_CANCELLED:
        subject = f"Reservation {ref} cancelled"
        body = f"Reservation {ref} at {shop} has been cancelled and the cards released."
        if payload.get("reason"):
            body += f" Reason: {payload['reason']}."
        if _taken_off(payload):
            body += f"\nThe shop took these off: {_taken_off(payload)}."
        return subject, body

    if kind == RESERVATION_EXPIRED:
        subject = f"Reservation {ref} expired"
        if payload.get("unanswered"):
            subject = f"Reservation {ref} was not confirmed"
            body = (
                f"Your request {ref} at {shop} was not confirmed in time, so the cards were released.\n"
                f"Reserve them again in the app if you still want them."
            )
            return subject, body
        body = (
            f"The hold on reservation {ref} at {shop} has expired and the cards were released.\n"
            f"Reserve them again in the app if you still want them."
        )
        return subject, body

    if kind == RESERVATION_COMPLETED:
        subject = f"Thanks for collecting {ref}"
        body = f"Reservation {ref} at {shop} is complete. The cards are now marked as sold."
        if _taken_off(payload):
            body += f"\nNot included: {_taken_off(payload)}."
        return subject, body

    if kind == RESERVATION_UPDATED:
        subject = f"Reservation {ref} updated"
        if _taken_off(payload):
            subject = f"Cards taken off reservation {ref}"
            body = (
                f"{shop} took these off your reservation {ref}: {_taken_off(payload)}.\n"
                f"Your other cards are still on it."
            )
        else:
            body = f"Part of your reservation {ref} at {shop} is collected.\nYour other cards are still on it."
        return subject, body

    if kind == CARD_REQUEST_CREATED:
        subject = f"Special-order request {ref} at {shop}"
        body = (
            f"{payload.get('customer_name', 'A customer')} asked for "
            f"{payload.get('quantity', 1)} x {payload.get('requested_name', 'a card')}.\n\n"
            f"Reference: {ref}\n"
            f"Customer note: {payload.get('customer_note') or '—'}\n\n"
            f"Open the admin to quote or decline."
        )
        return subject, body

    if kind == CARD_REQUEST_QUOTED:
        subject = f"We found your card — quote for {ref}"
        body = (
            f"{shop} can source {payload.get('requested_name', 'your card')} "
            f"({payload.get('finish', 'nonfoil')}, {payload.get('condition', 'NM')}).\n\n"
            f"Quote: {_money(payload.get('quote_price_minor'), payload.get('currency'))}\n"
            f"Valid until: {_when(payload.get('quote_expires_at'), tenant)}\n"
            f"Note from the shop: {payload.get('vendor_note') or '—'}\n\n"
            f"Accept or cancel the quote in the app."
        )
        return subject, body

    if kind == CARD_REQUEST_EXPIRED:
        subject = f"Your quote for {ref} expired"
        body = (
            f"The quote for {payload.get('requested_name', 'your card')} at {shop} has expired.\n"
            f"Ask the shop for a fresh quote if you are still interested."
        )
        return subject, body

    if kind == CARD_REQUEST_DECLINED:
        subject = f"Update on your request {ref}"
        body = (
            f"{shop} could not source {payload.get('requested_name', 'your card')} this time.\n\n"
            f"Note from the shop: {payload.get('vendor_note') or '—'}"
        )
        return subject, body

    if kind == CARD_REQUEST_ACCEPTED:
        subject = f"Customer accepted quote {ref}"
        body = (
            f"{payload.get('customer_name', 'The customer')} accepted the quote for "
            f"{payload.get('requested_name', 'a card')}.\n\n"
            f"Reference: {ref}\n"
            f"Source the card, add it to stock, then convert the request to a reservation."
        )
        return subject, body

    if kind == CARD_REQUEST_CONVERTED:
        subject = f"Your special order {ref} is reserved"
        body = (
            f"The card you asked for is in and reserved under {payload.get('reservation_ref', '')}.\n"
            f"Please collect it before {_when(payload.get('expires_at'), tenant)}."
        )
        return subject, body

    if kind == FAVORITE_SHOP_STOCK and payload.get("count"):
        subject = f"{payload['count']} new cards at {shop}"
        body = (
            f"New in stock at {shop}: {', '.join(payload.get('names') or [])} and more.\n\n"
            f"Open the shop in the app: {app_card_url(tenant, payload)}\n"
        )
        return subject, body

    if kind == FAVORITE_SHOP_STOCK:
        name = payload.get("name", "a card")
        subject = f"New stock at {shop}: {name}"
        link = app_card_url(tenant, payload)
        body = (
            f"{name} is now in stock at {shop}.\n\n"
            f"Price: {_money(payload.get('price_minor'), payload.get('currency'))}\n"
            f"Open it in the app: {link}\n"
        )
        return subject, body

    if kind == WISHLIST_STOCK:
        name = payload.get("name", "a card")
        subject = f"Wishlist card in stock at {shop}: {name}"
        link = app_card_url(tenant, payload)
        body = (
            f"{name} from your wishlist is now in stock at {shop}.\n\n"
            f"Price: {_money(payload.get('price_minor'), payload.get('currency'))}\n"
            f"Open it in the app: {link}\n\n"
            f"Manage your wishlist in the app."
        )
        return subject, body

    if kind == RESTOCK_AVAILABLE:
        subject = f"Back in stock at {shop}: {payload.get('name', 'a card')}"
        link = app_card_url(tenant, payload)
        unsubscribe = unsubscribe_url(row, tenant)
        body = (
            f"{payload.get('name', 'A card')} ({payload.get('finish', 'nonfoil')}, "
            f"{payload.get('condition', 'NM')}, {payload.get('language', 'en')}) is available again.\n\n"
            f"Price: {_money(payload.get('price_minor'), payload.get('currency'))}\n"
            f"Reserve it in the {shop} app: {link}\n"
        )
        if unsubscribe:
            body += f"\nYou asked {shop} to tell you when this card returned.\nUnsubscribe: {unsubscribe}\n"
        return subject, body

    return f"{shop}: {kind}", str(payload)


def staff_link(kind: str, public_ref: str = "") -> str:
    """Admin page that lets staff act on a queued notification."""
    if kind == RESERVATION_REMINDER:
        return "/reservations?status=REQUESTED"
    if kind.startswith("RESERVATION_"):
        return f"/reservations?find={public_ref}" if public_ref else "/reservations"
    if kind.startswith("CARD_REQUEST_"):
        return "/requests"
    return "/"


def render_staff(row: models.Notification, tenant: models.Tenant) -> tuple[str, str]:
    """Return (title, body) for the staff inbox.

    These are deliberately action-oriented: each message says what changed and
    where the owner or team member can respond.
    """
    payload = row.payload or {}
    shop = shop_label(tenant)
    ref = payload.get("public_ref", "")
    kind = row.kind

    if kind == RESERVATION_CREATED:
        title = f"New hold {ref}"
        body = (
            f"{payload.get('customer_name', 'A customer')} wants "
            f"{payload.get('line_count', 0)} {'card' if payload.get('line_count') == 1 else 'different cards'} worth "
            f"{_money(payload.get('total_minor'), payload.get('currency'))}.\n"
            f"Confirm it to start the hold time."
        )
        return title, body

    if kind == RESERVATION_REMINDER:
        count = payload.get("count", 1)
        customer = payload.get("customer_name", "a customer")
        after = f"A request is released {REQUEST_ANSWER_DAYS} days after it was sent."
        if count == 1:
            return "1 request is waiting for you", f"{customer} is waiting for an answer to {ref}.\n{after}"
        body = f"{customer} has waited longest, for an answer to {ref}.\n{after}"
        return f"{count} requests are waiting for you", body

    if kind == RESERVATION_CANCELLED:
        title = f"Hold {ref} cancelled"
        reason = payload.get("reason")
        body = f"{payload.get('customer_name', 'The customer')} cancelled the hold. The cards are back in stock."
        if reason:
            body += f" Reason: {reason}."
        return title, body

    if kind == RESERVATION_EXPIRED:
        if payload.get("unanswered"):
            title = f"Request {ref} was released"
            body = (
                f"{payload.get('customer_name', 'A customer')} waited {REQUEST_ANSWER_DAYS} days for an answer. "
                f"The cards are back in stock."
            )
            return title, body
        title = f"Hold {ref} expired"
        body = f"The hold for {payload.get('customer_name', 'a customer')} expired and the cards are back in stock."
        return title, body

    if kind == CARD_REQUEST_CREATED:
        title = f"New special order {ref}"
        body = (
            f"{payload.get('customer_name', 'A customer')} asked for "
            f"{payload.get('quantity', 1)} x {payload.get('requested_name', 'a card')}.\n"
            f"Open Special orders to quote or decline it."
        )
        return title, body

    if kind == CARD_REQUEST_ACCEPTED:
        title = f"Quote {ref} accepted"
        body = (
            f"{payload.get('customer_name', 'The customer')} accepted the quote for "
            f"{payload.get('requested_name', 'a card')}.\n"
            f"Once the card is in stock, put it on hold for them."
        )
        return title, body

    if kind == CARD_REQUEST_CANCELLED:
        title = f"Special order {ref} cancelled"
        body = (
            f"{payload.get('customer_name', 'The customer')} cancelled the request for "
            f"{payload.get('requested_name', 'a card')}."
        )
        return title, body

    return f"{shop}: {kind}", str(payload)
