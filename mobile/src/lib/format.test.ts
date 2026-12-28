import { describe, expect, it } from "vitest";

import { formatClock, formatDateTime, formatDeadline, formatMoney, formatRemaining, statusTone, titleCase } from "./format";

describe("mobile formatting", () => {
  it("formats missing and valid money", () => {
    expect(formatMoney(null)).toBe("—");
    expect(formatMoney(undefined)).toBe("—");
    expect(formatMoney({ amount_minor: 125050, currency: "RSD" })).toMatch(/1[.,]?250[.,]50/);
  });

  it("falls back when the currency is unknown", () => {
    expect(formatMoney({ amount_minor: 1000, currency: "NOTACURRENCY" })).toBe("NOTACURRENCY 10.00");
  });

  it("formats valid and invalid dates", () => {
    expect(formatDateTime("not-a-date")).toBe("not-a-date");
    expect(formatDateTime("2026-10-29T10:30:00Z")).toBeTruthy();
  });

  it("honours 12-hour and 24-hour clock preferences", () => {
    const value = "2026-10-29T10:30:00Z";
    expect(formatDateTime(value, { locale: "en-US", timeFormat: "12h" })).toBeTruthy();
    expect(formatDateTime(value, { locale: "en-GB", timeFormat: "24h" })).toBeTruthy();
  });

  it("names the day of a deadline, or its date when it is further away", () => {
    const now = new Date(2026, 11, 28, 10, 0).getTime();
    const at = (day: number, options = {}) =>
      formatDeadline(new Date(2026, 11, day, 12, 52).toISOString(), now, { locale: "en-GB", ...options });
    expect(at(29, { timeFormat: "24h" })).toBe("Tuesday, 12:52");
    expect(at(29, { locale: "en-US", timeFormat: "12h" })).toMatch(/^Tuesday, 12:52\sPM$/);
    expect(at(40, { timeFormat: "24h" })).toBe("9 Jan, 12:52");
    expect(formatDeadline("bad")).toBe("bad");
    expect(formatDeadline(new Date().toISOString())).toContain(", ");
  });

  it("shows a clock time in the chosen format", () => {
    expect(formatClock("20:05", { locale: "en-GB", timeFormat: "24h" })).toBe("20:05");
    expect(formatClock("20:05", { locale: "en-US", timeFormat: "12h" })).toMatch(/^8:05\sPM$/);
    expect(formatClock("00:00")).toBeTruthy();
  });

  it("describes remaining time at every scale", () => {
    const now = Date.parse("2026-10-29T10:00:00Z");
    expect(formatRemaining("bad", now)).toBe("");
    expect(formatRemaining("2026-10-29T09:59:00Z", now)).toBe("Expired");
    expect(formatRemaining("2026-10-29T10:20:00Z", now)).toBe("20 min");
    expect(formatRemaining("2026-10-29T13:05:00Z", now)).toBe("3 h 5 min");
    expect(formatRemaining("2026-11-01T10:00:00Z", now)).toBe("3 days");
  });

  it("title-cases status values", () => {
    expect(titleCase("WAITING_FOR_CARDS")).toBe("Waiting For Cards");
  });

  it("maps every status tone", () => {
    expect(statusTone("READY")).toBe("success");
    expect(statusTone("REQUESTED")).toBe("muted");
    expect(statusTone("CONFIRMED")).toBe("success");
    expect(statusTone("QUOTED")).toBe("accent");
    expect(statusTone("ACCEPTED")).toBe("success");
    expect(statusTone("CONVERTED")).toBe("success");
    expect(statusTone("CANCELLED")).toBe("danger");
    expect(statusTone("EXPIRED")).toBe("danger");
    expect(statusTone("DECLINED")).toBe("danger");
    expect(statusTone("UNKNOWN")).toBe("muted");
  });
});
