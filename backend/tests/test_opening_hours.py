"""Opening hours: set by the owner, shown to customers."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from app import models
from app.services.opening_hours import hold_end

WEEK = {
    "mon": {"open": "10:00", "close": "20:00"},
    "tue": {"open": "10:00", "close": "20:00"},
    "wed": None,
    "thu": None,
    "fri": {"open": "18:00", "close": "01:30"},
    "sat": {"open": "00:00", "close": "23:59"},
    "sun": None,
}

ALWAYS_OPEN = dict.fromkeys(WEEK, {"open": "00:00", "close": "24:00"})


def _save(client, auth, hours):
    return client.patch("/v1/staff/settings", headers=auth, json={"hours": hours})


def _public(client, tenant):
    listed = next(shop for shop in client.get("/v1/shops").json() if shop["slug"] == tenant.slug)
    assert client.get(f"/v1/shops/{tenant.slug}").json()["hours"] == listed["hours"]
    return listed["hours"]


def test_owner_sets_hours_that_can_change_but_not_go(client, auth, tenant):
    assert _public(client, tenant) is None

    saved = _save(client, auth, WEEK)
    assert saved.status_code == 200, saved.text
    assert saved.json()["hours"] == WEEK
    assert _public(client, tenant) == WEEK

    # Other settings leave the hours alone, and days left out are closed.
    assert client.patch("/v1/staff/settings", headers=auth, json={"hold_hours": 48}).json()["hours"] == WEEK
    assert _save(client, auth, {"mon": WEEK["mon"]}).json()["hours"] == {**dict.fromkeys(WEEK), "mon": WEEK["mon"]}

    assert _save(client, auth, WEEK).status_code == 200
    assert _save(client, auth, None).status_code == 422
    assert _public(client, tenant) == WEEK


def test_shop_open_around_the_clock(client, auth, tenant):
    assert _save(client, auth, ALWAYS_OPEN).json()["hours"] == ALWAYS_OPEN
    assert _public(client, tenant) == ALWAYS_OPEN


@pytest.mark.parametrize(
    "hours",
    [
        {"monday": {"open": "10:00", "close": "20:00"}},
        {"mon": {"open": "10:00"}},
        {"mon": {"open": "10:00", "close": "10:00"}},
        {"mon": {"open": "9:00", "close": "20:00"}},
        # 24:00 is only for a shop that never closes.
        {"mon": {"open": "00:00", "close": "24:00"}},
        {**ALWAYS_OPEN, "sun": {"open": "10:00", "close": "24:00"}},
        {**ALWAYS_OPEN, "sun": None},
        {"mon": {"open": "10:00", "close": "20:00", "note": "x"}},
        {"mon": "10-20"},
    ],
)
def test_hours_in_another_shape_are_refused(client, auth, hours):
    assert _save(client, auth, hours).status_code == 422


def test_hours_saved_before_the_format_was_fixed_are_not_shown(client, db, auth, tenant):
    tenant.settings.hours = {"monday": "10-20"}
    db.commit()
    assert _public(client, tenant) is None
    assert client.get("/v1/staff/settings", headers=auth).json()["hours"] is None


BELGRADE = ZoneInfo("Europe/Belgrade")
TEN_TO_EIGHT = {"open": "10:00", "close": "20:00"}
# 2026-12-28 is a Monday. Closed on Sunday, open past midnight on Friday.
SHOP_WEEK = {
    **dict.fromkeys(("mon", "tue", "wed", "thu", "sat"), TEN_TO_EIGHT),
    "fri": {"open": "18:00", "close": "01:30"},
}


@pytest.mark.parametrize(
    ("hours", "would_end", "ends"),
    [
        # While the shop is open, closing time included, nothing changes.
        (SHOP_WEEK, "2026-12-29T10:01", "2026-12-29T10:01"),
        (SHOP_WEEK, "2026-12-29T20:00", "2026-12-29T20:00"),
        # Before opening: until closing time that day.
        (SHOP_WEEK, "2026-12-29T00:30", "2026-12-29T20:00"),
        (SHOP_WEEK, "2026-12-29T10:00", "2026-12-29T20:00"),
        # After closing, or on a closed day: until closing time on the next open day.
        (SHOP_WEEK, "2026-12-29T20:01", "2026-12-30T20:00"),
        (SHOP_WEEK, "2027-01-02T21:00", "2027-01-04T20:00"),
        (SHOP_WEEK, "2027-01-03T12:00", "2027-01-04T20:00"),
        # Friday closes after midnight.
        (SHOP_WEEK, "2027-01-01T09:00", "2027-01-02T01:30"),
        (SHOP_WEEK, "2027-01-02T01:00", "2027-01-02T01:00"),
        (SHOP_WEEK, "2027-01-02T01:31", "2027-01-02T20:00"),
        # Open once a week, and just closed.
        ({"mon": TEN_TO_EIGHT}, "2026-12-28T20:01", "2027-01-04T20:00"),
        # The clocks go forward on 2027-03-28; closing time stays local.
        ({"mon": TEN_TO_EIGHT}, "2027-03-27T12:00", "2027-03-29T20:00"),
        # Open 24/7, no hours, no open day, or an old format: the plain duration.
        (ALWAYS_OPEN, "2026-12-29T00:00", "2026-12-29T00:00"),
        (ALWAYS_OPEN, "2026-12-29T03:00", "2026-12-29T03:00"),
        ({}, "2026-12-29T03:00", "2026-12-29T03:00"),
        ({"mon": None}, "2026-12-29T03:00", "2026-12-29T03:00"),
        ({"monday": "10-20"}, "2026-12-29T03:00", "2026-12-29T03:00"),
    ],
)
def test_hold_does_not_end_while_the_shop_is_closed(hours, would_end, ends):
    shop = models.Tenant(timezone="Europe/Belgrade", settings=models.TenantSettings(hold_hours=24, hours=hours))
    start = datetime.fromisoformat(would_end).replace(tzinfo=BELGRADE).astimezone(UTC) - timedelta(hours=24)
    assert hold_end(shop, start) == datetime.fromisoformat(ends).replace(tzinfo=BELGRADE)


def test_hold_without_settings_or_with_an_unknown_zone():
    start = datetime(2026, 12, 28, 3, 0, tzinfo=UTC)
    assert hold_end(models.Tenant(timezone="Europe/Belgrade"), start) == start + timedelta(hours=24)
    lost = models.Tenant(timezone="Not/AZone", settings=models.TenantSettings(hold_hours=24, hours=SHOP_WEEK))
    assert hold_end(lost, start) == datetime(2026, 12, 29, 20, 0, tzinfo=UTC)


def test_confirmed_hold_lasts_until_closing_time(client, auth, tenant, stock, reservation_payload):
    # The only open day is the one after a plain 24-hour hold would end.
    zone = ZoneInfo(tenant.timezone)
    open_day = (datetime.now(zone) + timedelta(days=2)).date()
    key = ("mon", "tue", "wed", "thu", "fri", "sat", "sun")[open_day.weekday()]
    assert _save(client, auth, {key: TEN_TO_EIGHT}).status_code == 200

    created = client.post(f"/v1/shops/{tenant.slug}/reservations", json=reservation_payload)
    assert created.status_code == 201, created.text
    confirmed = client.post(
        f"/v1/staff/reservations/{created.json()['id']}/status", headers=auth, json={"status": "CONFIRMED"}
    )
    assert confirmed.status_code == 200, confirmed.text
    closing = datetime(open_day.year, open_day.month, open_day.day, 20, 0, tzinfo=zone)
    assert datetime.fromisoformat(confirmed.json()["expires_at"]) == closing
