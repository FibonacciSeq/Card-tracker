import { describe, expect, it } from "vitest";

import { toMinor, toPriceText } from "./price";

describe("prices", () => {
  it("shows decimals only when there are any", () => {
    expect(toPriceText(65000)).toBe("650");
    expect(toPriceText(1250)).toBe("12.50");
    expect(toPriceText(0)).toBe("0");
  });

  it("reads a typed price", () => {
    expect(toMinor("650")).toBe(65000);
    expect(toMinor("12.5")).toBe(1250);
    expect(toMinor("0")).toBe(0);
  });

  it("refuses what is not a price", () => {
    for (const text of ["", "  ", "abc", "-1", "Infinity"]) expect(toMinor(text)).toBeNull();
  });
});
