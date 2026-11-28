import { describe, expect, it } from "vitest";

import {
  countActiveFilters,
  formatMinorAmount,
  normalizeStockFilters,
  parseDecimal,
  toMinorUnits,
} from "./stockFilters";

describe("stock filters", () => {
  it("counts only active filters", () => {
    expect(countActiveFilters({})).toBe(0);
    expect(countActiveFilters({ setCode: "LEB", rarity: "", cmcMin: 0, colors: [] })).toBe(2);
    expect(countActiveFilters({ colors: ["W", "U"], condition: "NM" })).toBe(3);
  });

  it("normalizes filter keys in a stable order", () => {
    expect(normalizeStockFilters({})).toEqual({
      setCode: undefined,
      rarity: undefined,
      finish: undefined,
      condition: undefined,
      language: undefined,
      colors: undefined,
      cmcMin: undefined,
      cmcMax: undefined,
      typeLine: undefined,
      minPriceMinor: undefined,
      maxPriceMinor: undefined,
    });
    expect(
      JSON.stringify(
        normalizeStockFilters({
          maxPriceMinor: 100,
          minPriceMinor: 0,
          typeLine: "Instant",
          cmcMax: 5,
          cmcMin: 0,
          colors: ["R", "W", "R"],
          language: "en",
          condition: "NM",
          finish: "nonfoil",
          rarity: "common",
          setCode: "LEB",
        }),
      ),
    ).toBe(
      JSON.stringify({
        setCode: "LEB",
        rarity: "common",
        finish: "nonfoil",
        condition: "NM",
        language: "en",
        colors: ["R", "W"],
        cmcMin: 0,
        cmcMax: 5,
        typeLine: "Instant",
        minPriceMinor: 0,
        maxPriceMinor: 100,
      }),
    );
    expect(normalizeStockFilters({ colors: [] }).colors).toBeUndefined();
  });

  it("parses decimal input including comma separators", () => {
    expect(parseDecimal("1.5")).toBe(1.5);
    expect(parseDecimal(" 2,25 ")).toBe(2.25);
    expect(parseDecimal("")).toBeUndefined();
    expect(parseDecimal("  ")).toBeUndefined();
    expect(parseDecimal("abc")).toBeUndefined();
    expect(parseDecimal("-1")).toBeUndefined();
  });

  it("converts between major and minor amounts", () => {
    expect(toMinorUnits(1.25)).toBe(125);
    expect(toMinorUnits(undefined)).toBeUndefined();
    expect(formatMinorAmount(1250)).toBe("12.5");
    expect(formatMinorAmount(undefined)).toBe("");
  });
});
