import { describe, expect, it } from "vitest";
import { currencyName } from "./currencies";

describe("currencyName", () => {
  it("names the currencies a shop can choose", () => {
    expect(currencyName("RSD")).toBe("Serbian dinar (RSD)");
  });

  it("shows the code of any other", () => {
    expect(currencyName("BAM")).toBe("BAM");
  });
});
