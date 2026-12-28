import { describe, expect, it } from "vitest";

import {
  DEFAULT_ADMIN_PREFERENCES,
  THEME_OPTIONS,
  TIME_FORMAT_OPTIONS,
  normalizeAdminPreferences,
  type AdminPreferences,
} from "./preferences";

describe("admin preferences", () => {
  it("exposes the defaults and supported options", () => {
    expect(DEFAULT_ADMIN_PREFERENCES).toEqual({
      theme: "system",
      timeFormat: "auto",
      stockOnlyOnline: false,
    });
    expect(THEME_OPTIONS).toEqual([
      { value: "system", labelKey: "System" },
      { value: "light", labelKey: "Light" },
      { value: "dark", labelKey: "Dark" },
    ]);
    expect(TIME_FORMAT_OPTIONS).toEqual([
      { value: "auto", labelKey: "Automatic" },
      { value: "12h", labelKey: "12-hour" },
      { value: "24h", labelKey: "24-hour" },
    ]);
  });

  it("fills defaults for missing and invalid values", () => {
    expect(normalizeAdminPreferences(null)).toEqual(DEFAULT_ADMIN_PREFERENCES);
    expect(normalizeAdminPreferences(undefined)).toEqual(DEFAULT_ADMIN_PREFERENCES);
    expect(normalizeAdminPreferences({})).toEqual(DEFAULT_ADMIN_PREFERENCES);
    expect(
      normalizeAdminPreferences({
        theme: "neon",
        timeFormat: "fractional",
        stockOnlyOnline: "yes",
      } as unknown as Partial<AdminPreferences>),
    ).toEqual(DEFAULT_ADMIN_PREFERENCES);
  });

  it("keeps every supported value", () => {
    for (const { value } of THEME_OPTIONS) {
      expect(normalizeAdminPreferences({ theme: value }).theme).toBe(value);
    }
    for (const { value } of TIME_FORMAT_OPTIONS) {
      expect(normalizeAdminPreferences({ timeFormat: value }).timeFormat).toBe(value);
    }
    expect(normalizeAdminPreferences({ stockOnlyOnline: true })).toEqual({
      ...DEFAULT_ADMIN_PREFERENCES,
      stockOnlyOnline: true,
    });
  });

  it("drops the saved filters of the old design", () => {
    const old = { theme: "dark", reservationsDefaultStatus: "CONFIRMED", stockDefaultView: "archived" };
    expect(normalizeAdminPreferences(old as Partial<AdminPreferences>)).toEqual({
      ...DEFAULT_ADMIN_PREFERENCES,
      theme: "dark",
    });
  });
});
