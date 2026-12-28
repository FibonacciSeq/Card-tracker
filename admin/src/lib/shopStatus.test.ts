import { describe, expect, it } from "vitest";

import { getText } from "./locale";
import { describeShopStatus, weekRows } from "./shopStatus";

const interpolate = (key: string, params?: Record<string, string | number>) => getText("en", key, params);

const day = { open: "10:00", close: "20:00" };
const week = { mon: day, tue: day, wed: day, thu: day, fri: { open: "18:00", close: "02:00" }, sat: null, sun: null };
const closed = { mon: null, tue: null, wed: null, thu: null, fri: null, sat: null, sun: null };
const wholeDay = { open: "00:00", close: "24:00" };
const always = { mon: wholeDay, tue: wholeDay, wed: wholeDay, thu: wholeDay, fri: wholeDay, sat: wholeDay, sun: wholeDay };
const clock = (time: string) => time;
const status = (iso: string, hours: Parameters<typeof describeShopStatus>[0] = week, zone = "UTC") =>
  describeShopStatus(hours, zone, Date.parse(iso), clock, interpolate);

// 26 October 2026 is a Monday.
describe("describeShopStatus", () => {
  it("reads open 24/7 when the shop says so or has no hours", () => {
    expect(status("2026-10-26T03:00:00Z", null)).toBe("Open 24/7");
    expect(status("2026-10-26T03:00:00Z", always)).toBe("Open 24/7");
  });

  it("says until when the shop is open", () => {
    expect(status("2026-10-26T10:00:00Z")).toBe("Open till 20:00");
    expect(status("2026-10-30T23:00:00Z")).toBe("Open till 02:00");
    expect(status("2026-10-31T01:59:00Z")).toBe("Open till 02:00");
  });

  it("says when the shop opens next", () => {
    expect(status("2026-10-26T08:00:00Z")).toBe("Opens at 10:00");
    expect(status("2026-10-26T20:00:00Z")).toBe("Opens tomorrow at 10:00");
    expect(status("2026-10-31T02:00:00Z")).toBe("Opens Monday at 10:00");
  });

  it("looks a whole week ahead", () => {
    expect(status("2026-10-26T21:00:00Z", { ...closed, mon: day })).toBe("Opens Monday at 10:00");
    expect(status("2026-10-26T21:00:00Z", closed)).toBe("Closed for now");
  });

  it("uses the clock of the shop, or of this device when the zone is unknown", () => {
    expect(status("2026-10-26T09:30:00Z", week, "Europe/Belgrade")).toBe("Open till 20:00");
    expect(status("2026-10-26T12:00:00Z", { ...week, mon: { open: "00:00", close: "23:59" } }, "No/Where")).toBe(
      "Open till 23:59",
    );
  });
});

describe("weekRows", () => {
  it("lists the usual week", () => {
    const rows = weekRows(week, clock, interpolate);
    expect(rows).toHaveLength(7);
    expect(rows[0]).toEqual({ day: "Monday", text: "10:00 to 20:00" });
    expect(rows[6]).toEqual({ day: "Sunday", text: "Closed" });
    for (const hours of [always, null]) {
      expect(weekRows(hours, clock, interpolate)[6]).toEqual({ day: "Sunday", text: "Open 24 hours" });
    }
  });
});
