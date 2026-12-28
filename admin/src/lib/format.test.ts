import { describe, expect, it, vi } from "vitest";

import { describeHold, describeRemaining, formatDateTime, formatMoney, interpolateEnglish, percent } from "./format";

describe("format helpers", () => {
  it("formats money and dates", () => {
    expect(formatMoney(125050, "RSD")).toMatch(/1[.,]250[.,]50/);
    expect(formatDateTime("2026-10-29T10:30:00Z")).toBeTruthy();
    expect(formatDateTime(new Date("2026-10-29T10:30:00Z"))).toBeTruthy();
  });

  it("honours 12-hour, 24-hour and automatic clock preferences", () => {
    const value = "2026-10-29T10:30:00Z";
    expect(formatDateTime(value, { locale: "en-US", timeFormat: "12h" })).toBeTruthy();
    expect(formatDateTime(value, { locale: "en-GB", timeFormat: "24h" })).toBeTruthy();
    expect(formatDateTime(value, { locale: "en", timeFormat: "auto" })).toBeTruthy();
  });

  it("interpolates English hold labels", () => {
    expect(interpolateEnglish("{count} left")).toBe("{count} left");
    expect(interpolateEnglish("{count} {missing}", { count: 2 })).toBe("2 {missing}");
    expect(interpolateEnglish("{count} left", { count: 2 })).toBe("2 left");
  });

  it("describes a future hold with hours and minutes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-29T10:00:00Z"));
    expect(describeRemaining("2026-10-29T12:30:00Z")).toEqual({
      label: "2h 30m left",
      overdue: false,
    });
    vi.useRealTimers();
  });

  it("says how long a request or a hold has left", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-29T10:00:00Z"));
    expect(describeHold({ confirm_by: "2026-10-31T12:30:00Z" })).toEqual({
      label: "50h 30m left to confirm",
      overdue: false,
    });
    expect(describeHold({ confirm_by: "2026-10-29T09:30:00Z" })).toEqual({ label: "expired 30m ago", overdue: true });
    expect(describeHold({ expires_at: "2026-10-29T12:30:00Z" }).label).toBe("2h 30m left");
    expect(describeHold({ expires_at: null })).toEqual({ label: "—", overdue: false });
    vi.useRealTimers();
  });

  it("describes a short future hold in minutes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-29T10:00:00Z"));
    expect(describeRemaining("2026-10-29T10:05:00Z")).toEqual({
      label: "5m left",
      overdue: false,
    });
    vi.useRealTimers();
  });

  it("never labels a future hold as zero minutes", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-29T10:00:00Z"));
    expect(describeRemaining("2026-10-29T10:00:01Z").label).toBe("1m left");
    vi.useRealTimers();
  });

  it("describes overdue holds", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-29T10:00:00Z"));
    expect(describeRemaining("2026-10-29T09:30:00Z")).toEqual({
      label: "expired 30m ago",
      overdue: true,
    });
    vi.useRealTimers();
  });

  it("calculates a bounded percentage", () => {
    expect(percent(1, 4)).toBe(25);
    expect(percent(1, 0)).toBe(0);
    expect(percent(1, -2)).toBe(0);
  });
});
