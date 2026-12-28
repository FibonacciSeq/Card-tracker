import { describe, expect, it } from "vitest";

import { hasRunOut, holdEnd, isOpenHold } from "./holdTime";

const PAST = "2026-12-28T11:00:00Z";
const LATER = "2026-12-28T13:00:00Z";
const NOW = Date.parse("2026-12-28T12:00:00Z");

describe("hold time", () => {
  it("knows which holds the shop still keeps", () => {
    expect(["REQUESTED", "CONFIRMED", "READY"].every(isOpenHold)).toBe(true);
    expect(["COMPLETED", "CANCELLED", "EXPIRED"].some(isOpenHold)).toBe(false);
  });

  it("has not started while the request waits for the shop", () => {
    expect(holdEnd({ status: "REQUESTED", expires_at: null })).toBeNull();
    expect(holdEnd({ status: "REQUESTED", expires_at: PAST })).toBeNull();
    expect(hasRunOut({ status: "REQUESTED", expires_at: PAST }, NOW)).toBe(false);
  });

  it("runs from the shop's confirmation", () => {
    expect(holdEnd({ status: "CONFIRMED", expires_at: LATER })).toBe(LATER);
    expect(hasRunOut({ status: "CONFIRMED", expires_at: LATER }, NOW)).toBe(false);
    expect(hasRunOut({ status: "READY", expires_at: PAST }, NOW)).toBe(true);
  });

  it("stays empty for a request cancelled before the shop confirmed it", () => {
    expect(holdEnd({ status: "CANCELLED" })).toBeNull();
  });
});
