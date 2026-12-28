import { describe, expect, it } from "vitest";

import { getText } from "./locale";
import { describeStatus, isAlwaysOpen, isDoneForToday, shopStatus, weekRows } from "./openingHours";

const day = (open: string, close: string) => ({ open, close });
const HOURS = {
  mon: day("10:00", "20:00"),
  tue: null,
  wed: null,
  thu: day("10:00", "20:00"),
  fri: day("18:00", "01:00"),
  sat: day("12:00", "00:00"),
  sun: null,
};
const SHOP = { hours: HOURS, timezone: "Europe/Belgrade" };
const t = (key: string, params?: Record<string, string | number>) => getText("en", key, params);
const clock = (time: string) => time;
// 2026-12-28 is a Monday; Belgrade is one hour ahead of UTC in winter.
const at = (value: string) => Date.parse(`2026-${value}+01:00`);
const say = (value: string, shop: Parameters<typeof shopStatus>[0] = SHOP) =>
  describeStatus(shopStatus(shop, at(value)), clock, t);

describe("opening hours", () => {
  it("reads the same for a shop open 24/7 and one that has not set them", () => {
    const wholeDay = day("00:00", "24:00");
    const always = Object.fromEntries(Object.keys(HOURS).map((key) => [key, wholeDay]));
    for (const hours of [always, null, undefined, {}]) {
      const shop = { ...SHOP, hours };
      expect(isAlwaysOpen(shop)).toBe(true);
      expect(say("12-28T03:00", shop)).toBe("Open 24/7");
      expect(isDoneForToday(shopStatus(shop, at("12-28T03:00")))).toBe(false);
      const rows = weekRows(shop, at("12-28T03:00"), clock, t);
      expect(rows).toHaveLength(7);
      expect(rows[0]).toEqual({ day: "Monday", text: "Open 24 hours", today: true });
    }
    expect(isAlwaysOpen(SHOP)).toBe(false);
  });

  it("follows the week", () => {
    expect(say("12-28T09:59")).toBe("Opens at 10:00");
    expect(say("12-28T10:00")).toBe("Open till 20:00");
    expect(say("12-28T20:00")).toBe("Opens Thu at 10:00");
    expect(say("12-30T12:00")).toBe("Opens tomorrow at 10:00");
    const mondays = { ...SHOP, hours: { mon: HOURS.mon } };
    expect(say("12-28T21:00", mondays)).toBe("Opens Mon at 10:00");
    expect(say("12-28T12:00", { ...SHOP, hours: { mon: null } })).toBe("Closed for now");
  });

  it("stays open past midnight", () => {
    expect(say("12-25T23:30")).toBe("Open till 01:00");
    expect(say("12-26T00:59")).toBe("Open till 01:00");
    expect(say("12-26T01:00")).toBe("Opens at 12:00");
    expect(say("12-26T23:59")).toBe("Open till 00:00");
    expect(say("12-27T00:00")).toBe("Opens tomorrow at 10:00");
  });

  it("uses the shop's clock, and the device's when the zone is unknown", () => {
    const now = Date.parse("2026-12-28T10:30:00Z");
    expect(shopStatus({ ...SHOP, timezone: "America/New_York" }, now)).toMatchObject({ open: false });
    expect(shopStatus(SHOP, now)).toEqual({ open: true, until: "20:00" });
    expect(shopStatus({ ...SHOP, timezone: "Nowhere/Else" }, now)).toHaveProperty("open");
  });

  it("knows which shops are done for today", () => {
    const done = (value: string) => isDoneForToday(shopStatus(SHOP, at(value)));
    expect(done("12-28T09:00")).toBe(false);
    expect(done("12-28T12:00")).toBe(false);
    expect(done("12-28T20:30")).toBe(true);
    expect(isDoneForToday({ open: false, opens: null })).toBe(true);
  });

  it("lists the week and marks today", () => {
    const rows = weekRows(SHOP, at("12-28T12:00"), clock, t);
    expect(rows).toHaveLength(7);
    expect(rows[0]).toEqual({ day: "Monday", text: "10:00 to 20:00", today: true });
    expect(rows[1]).toEqual({ day: "Tuesday", text: "Closed", today: false });
  });
});
