import { describe, expect, it } from "vitest";

import { isValidPhone, normalizePhone } from "./phone";

describe("isValidPhone", () => {
  it("accepts common phone formats", () => {
    expect(isValidPhone("+38160111222")).toBe(true);
    expect(isValidPhone("060 111 2222")).toBe(true);
    expect(isValidPhone("(011) 123-4567")).toBe(true);
    expect(isValidPhone("+1 555-555-5555")).toBe(true);
  });

  it("rejects empty or unrealistic values", () => {
    expect(isValidPhone("")).toBe(false);
    expect(isValidPhone("   ")).toBe(false);
    expect(isValidPhone("123")).toBe(false);
    expect(isValidPhone("phone")).toBe(false);
    expect(isValidPhone("123-abc-4567")).toBe(false);
    expect(isValidPhone("++38160111222")).toBe(false);
    expect(isValidPhone("381+60111222")).toBe(false);
  });

  it("normalizes surrounding whitespace", () => {
    expect(normalizePhone("  +38160111222  ")).toBe("+38160111222");
  });
});
