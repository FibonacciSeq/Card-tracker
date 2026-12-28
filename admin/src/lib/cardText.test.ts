import { describe, expect, it } from "vitest";

import { cardDetails } from "./cardText";

const printing = { set_code: "sos", collector_number: "138", finish: "nonfoil", condition: "NM", language: "en" };

describe("cardDetails", () => {
  it("leaves out what people expect", () => {
    expect(cardDetails(printing)).toBe("SOS 138, NM");
  });

  it("names a special finish and another language", () => {
    expect(cardDetails({ ...printing, finish: "foil", language: "ja" })).toBe("SOS 138, foil, NM, JA");
  });

  it("copes with a missing set and number", () => {
    expect(cardDetails({ ...printing, set_code: "", collector_number: "" })).toBe("NM");
  });
});
