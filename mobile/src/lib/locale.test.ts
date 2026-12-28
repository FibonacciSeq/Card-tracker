import { describe, expect, it } from "vitest";

import { DEFAULT_LOCALE, getText, normalizeLocale, translationMap } from "./locale";

describe("mobile locale (English only)", () => {
  it("always normalizes to English", () => {
    expect(DEFAULT_LOCALE).toBe("en");
    expect(normalizeLocale("sr")).toBe("en");
    expect(normalizeLocale("it")).toBe("en");
    expect(normalizeLocale(undefined)).toBe("en");
    expect(normalizeLocale(null)).toBe("en");
  });

  it("returns English text or the key itself", () => {
    expect(getText("en", "loginTitle")).toBe("Your card list, secured.");
    expect(getText("en", "language")).toBe("Language");
    expect(getText("en", "not-a-real-key")).toBe("not-a-real-key");
  });

  it("interpolates translation parameters", () => {
    translationMap.en.greeting = "Hello {name}, you have {count} cards ({missing}).";
    try {
      expect(getText("en", "greeting", { name: "Ana", count: 2 })).toBe(
        "Hello Ana, you have 2 cards ({missing}).",
      );
    } finally {
      delete translationMap.en.greeting;
    }
  });

  it("picks the word that fits the count", () => {
    const cards = (count: number | string) => getText("en", "{count} {count|card|cards}", { count });
    expect([0, 1, 2, "100+"].map(cards)).toEqual(["0 cards", "1 card", "2 cards", "100+ cards"]);
    expect(getText("en", "{a} {a|row|rows}, {b} {b|problem|problems}", { a: 5, b: 1 })).toBe("5 rows, 1 problem");
  });
});
