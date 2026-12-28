import { describe, expect, it } from "vitest";

import type { CustomerReliability, ReservationLine } from "../api/types";
import { cancelRisk, collectedLines, copiesLeft, describeReliability, missingLines, shownCopies, summarize } from "./holds";
import { getText } from "./locale";

const interpolate = (key: string, params?: Record<string, string | number>) => getText("en", key, params);

function line(id: string, quantity: number, price: number, done = 0, cancelled = 0): ReservationLine {
  return {
    line_id: id,
    quantity,
    completed_quantity: done,
    cancelled_quantity: cancelled,
    unit_price: { amount_minor: price, currency: "RSD" },
  } as ReservationLine;
}

const lines = [line("a", 1, 500), line("b", 3, 100), line("closed", 2, 900, 1, 1)];

describe("hold lines", () => {
  it("counts the copies that are still open", () => {
    expect(lines.map(copiesLeft)).toEqual([1, 3, 0]);
    expect(copiesLeft(line("odd", 1, 1, 1, 1))).toBe(0);
  });

  it("shows what stayed on the hold, as its total does", () => {
    const off = line("off", 2, 100, 0, 2);
    expect(shownCopies(line("open", 3, 100, 1), lines)).toEqual({ copies: 2, counts: true });
    expect(shownCopies(line("part", 2, 100, 1, 1), lines)).toEqual({ copies: 1, counts: true });
    expect(shownCopies(off, [...lines, off])).toEqual({ copies: 2, counts: false });
    // Nothing stayed: the hold shows what was asked for.
    expect(shownCopies(off, [off])).toEqual({ copies: 2, counts: true });
  });

  it("adds up copies, checks and money", () => {
    expect(summarize(lines, {})).toEqual({ copies: 4, picked: 0, unchecked: 2, totalMinor: 800 });
    expect(summarize(lines, { a: 0, b: 2 })).toEqual({ copies: 4, picked: 2, unchecked: 0, totalMinor: 200 });
  });

  it("releases what is missing and names the found cards, so they stay on hold", () => {
    expect(missingLines(lines, { a: 1, b: 2 })).toEqual([
      { line_id: "a", complete_quantity: 0, cancel_quantity: 0 },
      { line_id: "b", complete_quantity: 0, cancel_quantity: 1 },
    ]);
    expect(missingLines(lines, {})).toEqual([]);
  });

  it("collects what was taken and returns the rest", () => {
    expect(collectedLines(lines, { a: 0, b: 2 }, false)).toEqual([
      { line_id: "a", complete_quantity: 0, cancel_quantity: 1 },
      { line_id: "b", complete_quantity: 2, cancel_quantity: 1 },
    ]);
  });

  it("can keep the rest on hold", () => {
    expect(collectedLines(lines, { a: 0 }, true)).toEqual([
      { line_id: "a", complete_quantity: 0, cancel_quantity: 0 },
      { line_id: "b", complete_quantity: 3, cancel_quantity: 0 },
    ]);
  });
});

describe("cancelRisk", () => {
  const past = (label: string, completed = 3) =>
    ({ label, completed, customer_cancelled: 0, confirmed_then_expired: 0 }) as CustomerReliability;

  it("names the risk behind each label", () => {
    expect(cancelRisk(past("RELIABLE"))).toEqual({ label: "Low", tone: "good" });
    expect(cancelRisk(past("SOME_CANCELLATIONS"))).toEqual({ label: "Medium", tone: "plain" });
    expect(cancelRisk(past("FREQUENT_CANCELLATIONS"))).toEqual({ label: "High", tone: "risk" });
  });

  it("does not guess from too few holds", () => {
    expect(cancelRisk(past("NEW", 1)).label).toBe("Not known yet");
    // Several open holds, none of them finished yet.
    expect(cancelRisk(past("RELIABLE", 0)).label).toBe("Not known yet");
  });
});

describe("describeReliability", () => {
  const none = { total: 9, completed: 0, customer_cancelled: 0, confirmed_then_expired: 0 } as CustomerReliability;

  it("says when there is nothing to tell", () => {
    expect(describeReliability(none, "Ana", interpolate)).toBe(
      "Ana has no finished holds here in the last 30 days.",
    );
  });

  it("does not claim to know somebody without an account", () => {
    expect(describeReliability({ ...none, total: 0 }, "Ana", interpolate)).toBe(
      "Ana has no account, so earlier holds can’t be shown.",
    );
  });

  it("mentions only what happened", () => {
    expect(describeReliability({ ...none, completed: 1 }, "Ana", interpolate)).toBe(
      "In the last 30 days Ana collected 1 of 1 finished hold.",
    );
    expect(
      describeReliability({ ...none, completed: 2, customer_cancelled: 1, confirmed_then_expired: 3 }, "Ana", interpolate),
    ).toBe("In the last 30 days Ana collected 2 of 6 finished holds. Cancelled: 1. Not collected in time: 3.");
  });
});
