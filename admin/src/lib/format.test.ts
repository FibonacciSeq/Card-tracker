import { afterEach, describe, expect, it, vi } from "vitest";

import { formatClock, formatDateTime, formatMoney, formatWhen } from "./format";

const plain = (text: string) => text.replace(/\s/g, " ");

afterEach(() => vi.restoreAllMocks());

describe("format helpers", () => {
  it("shows decimals only when an amount has them", () => {
    expect(plain(formatMoney(9000, "RSD", "en"))).toBe("RSD 90");
    expect(plain(formatMoney(125050, "RSD", "en"))).toBe("RSD 1,250.50");
  });

  it("formats a full date and time", () => {
    const date = new Date(2026, 9, 29, 15, 30);
    expect(plain(formatDateTime(date, { locale: "en", timeFormat: "24h" }))).toBe("Oct 29, 2026, 15:30");
    expect(plain(formatDateTime(date.toISOString(), { locale: "en", timeFormat: "12h" }))).toBe("Oct 29, 2026, 3:30 PM");
    expect(formatDateTime(date)).toContain("30");
  });

  it("keeps times as short as stays clear", () => {
    const now = new Date(2026, 9, 29, 9, 0);
    const show = (date: Date | string) => plain(formatWhen(date, { locale: "en", timeFormat: "24h" }, now));
    expect(show(new Date(2026, 9, 29, 15, 30))).toBe("15:30");
    expect(show(new Date(2026, 9, 27, 15, 30).toISOString())).toBe("Tue 15:30");
    expect(show(new Date(2026, 11, 24, 10, 30))).toBe("Dec 24, 10:30");
    expect(formatWhen(new Date())).toBeTruthy();
  });

  it("shows a shop time in the chosen style", () => {
    expect(plain(formatClock("20:00", { locale: "en", timeFormat: "12h" }))).toBe("8:00 PM");
    expect(plain(formatClock("20:00", { locale: "en", timeFormat: "24h" }))).toBe("20:00");
  });

  it("follows the clock of this device when nothing is chosen", () => {
    const device = vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions");
    for (const [hourCycle, text] of [["h12", "8:00 PM"], ["h11", "8:00 PM"], ["h23", "20:00"]] as const) {
      device.mockReturnValue({ hourCycle } as Intl.ResolvedDateTimeFormatOptions);
      expect(plain(formatClock("20:00", { locale: "en" }))).toBe(text);
    }
    device.mockRestore();
    expect(formatClock("20:00")).toBeTruthy();
  });
});
