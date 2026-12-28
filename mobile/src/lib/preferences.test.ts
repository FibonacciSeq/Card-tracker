import { describe, expect, it } from "vitest";

import {
  APPEARANCE_OPTIONS,
  DEFAULT_MOBILE_PREFERENCES,
  SORT_OPTIONS,
  TIME_FORMAT_OPTIONS,
  normalizeMobilePreferences,
  type MobilePreferences,
} from "./preferences";

describe("mobile preferences", () => {
  it("exposes the defaults and supported options", () => {
    expect(DEFAULT_MOBILE_PREFERENCES).toEqual({
      appearance: "system",
      timeFormat: "auto",
      shopSortDefault: "relevance",
      shopAvailableOnlyDefault: false,
    });
    expect(APPEARANCE_OPTIONS).toEqual([
      { value: "system", labelKey: "System" },
      { value: "light", labelKey: "Light" },
      { value: "dark", labelKey: "Dark" },
    ]);
    expect(TIME_FORMAT_OPTIONS).toEqual([
      { value: "auto", labelKey: "Automatic" },
      { value: "12h", labelKey: "12-hour" },
      { value: "24h", labelKey: "24-hour" },
    ]);
    expect(SORT_OPTIONS).toEqual([
      { value: "relevance", labelKey: "Best match" },
      { value: "name", labelKey: "Name" },
      { value: "price_asc", labelKey: "Lowest price" },
      { value: "price_desc", labelKey: "Highest price" },
      { value: "newest", labelKey: "Newest" },
    ]);
  });

  it("fills defaults for missing and invalid values", () => {
    expect(normalizeMobilePreferences(null)).toEqual(DEFAULT_MOBILE_PREFERENCES);
    expect(normalizeMobilePreferences(undefined)).toEqual(DEFAULT_MOBILE_PREFERENCES);
    expect(normalizeMobilePreferences({})).toEqual(DEFAULT_MOBILE_PREFERENCES);
    expect(
      normalizeMobilePreferences({
        appearance: "neon",
        timeFormat: "fractional",
        shopSortDefault: "random",
        shopAvailableOnlyDefault: "yes",
      } as unknown as Partial<MobilePreferences>),
    ).toEqual(DEFAULT_MOBILE_PREFERENCES);
  });

  it("keeps every supported value", () => {
    for (const { value } of APPEARANCE_OPTIONS) {
      expect(normalizeMobilePreferences({ appearance: value }).appearance).toBe(value);
    }
    for (const { value } of TIME_FORMAT_OPTIONS) {
      expect(normalizeMobilePreferences({ timeFormat: value }).timeFormat).toBe(value);
    }
    for (const { value } of SORT_OPTIONS) {
      expect(normalizeMobilePreferences({ shopSortDefault: value }).shopSortDefault).toBe(value);
    }

    expect(normalizeMobilePreferences({ shopAvailableOnlyDefault: true })).toEqual({
      ...DEFAULT_MOBILE_PREFERENCES,
      shopAvailableOnlyDefault: true,
    });
  });
});
