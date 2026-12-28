import { describe, expect, it } from "vitest";

import { hasOwnSearch, menuPage } from "./menu";

describe("top menu", () => {
  it("marks the entry a page belongs to", () => {
    expect(menuPage("/")).toBe("home");
    for (const page of ["favorites", "wishlist", "alerts", "requests", "account"]) {
      expect(menuPage(`/${page}`)).toBe(page);
    }
    expect(menuPage("/requests/new")).toBe("requests");
    expect(menuPage("/notifications")).toBe("account");
    expect(menuPage("/shop/bolt")).toBeNull();
  });

  it("knows which pages bring their own search field", () => {
    expect(["/", "/shop/bolt"].map(hasOwnSearch)).toEqual([true, true]);
    expect(["/shop/bolt/cart", "/shop/bolt/card/s1", "/wishlist", "/requests/new"].map(hasOwnSearch)).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });
});
