import { describe, expect, it } from "vitest";
import { shopAddress, typedShopAddress } from "./shopAddress";

describe("shopAddress", () => {
  it.each([
    ["Bolt Shop", "bolt-shop"],
    ["Čarobnjak Šabac", "carobnjak-sabac"],
    ["Đorđe Žar i Ćup", "djordje-zar-i-cup"],
    ["Чаробњак Шабац", "carobnjak-sabac"],
    ["Ђорђе Џин Љиљан", "djordje-dzin-ljiljan"],
    ["Café Müller", "cafe-muller"],
    ["  --Kula 7!  ", "kula-7"],
    ["龍", ""],
    // Cyrillic letters Serbian does not use are left out.
    ["Эра", "ra"],
  ])("turns %s into %s", (name, address) => {
    expect(shopAddress(name)).toBe(address);
  });

  it("never ends in a hyphen, also when a long name is cut", () => {
    expect(shopAddress(`${"a".repeat(79)} shop`)).toBe("a".repeat(79));
  });
});

describe("typedShopAddress", () => {
  it("keeps the hyphen someone just typed", () => {
    expect(typedShopAddress("zmajeva-")).toBe("zmajeva-");
    expect(typedShopAddress("zmajeva--")).toBe("zmajeva-");
    expect(typedShopAddress("-")).toBe("");
  });
});
