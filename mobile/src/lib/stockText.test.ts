import { describe, expect, it } from "vitest";

import { copyText, printText, stockText } from "./stockText";

const t = (key: string) => key;

describe("stockText", () => {
  it("says whether a shop has the card, never how many", () => {
    expect(stockText(0, t)).toBe("Sold out");
    expect(stockText(1, t)).toBe("Last one");
    expect(stockText(4711, t)).toBe("In stock");
  });
});

describe("copyText", () => {
  it("names the finish, condition and language", () => {
    expect(copyText({ finish: "foil", condition: "NM", language: "en" }, t)).toBe("Foil, NM, EN");
  });
});

describe("printText", () => {
  it("leaves out the parts that are not known", () => {
    expect(printText({ set_code: "fra", collector_number: "40" })).toBe("FRA #40");
    expect(printText({ set_code: "fra", collector_number: "" })).toBe("FRA");
    expect(printText({ set_code: null, collector_number: "40" })).toBe("#40");
    expect(printText({})).toBe("");
  });
});
