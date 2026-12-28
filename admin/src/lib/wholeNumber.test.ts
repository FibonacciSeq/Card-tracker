import { describe, expect, it } from "vitest";

import { wholeNumber } from "./wholeNumber";

describe("wholeNumber", () => {
  it("accepts whole numbers inside the limits", () => {
    expect(wholeNumber("1", 1, 5)).toBe(1);
    expect(wholeNumber("5", 1, 5)).toBe(5);
  });

  it("refuses everything else", () => {
    for (const text of ["", " ", "0", "6", "2.5", "two"]) expect(wholeNumber(text, 1, 5)).toBeNull();
  });
});
