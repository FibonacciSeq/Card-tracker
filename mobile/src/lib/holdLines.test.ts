import { describe, expect, it } from "vitest";

import { holdLine } from "./holdLines";

const line = (quantity: number, cancelled_quantity = 0) => ({ quantity, cancelled_quantity });

describe("holdLine", () => {
  it("counts the copies that stayed on the hold", () => {
    const lines = [line(2), line(3, 1), line(1, 1)];
    expect(lines.map((row) => holdLine(row, lines))).toEqual([
      { copies: 2, takenOff: 0, counts: true },
      { copies: 2, takenOff: 1, counts: true },
      { copies: 1, takenOff: 1, counts: false },
    ]);
  });

  it("shows what was asked for once the whole hold ended", () => {
    const lines = [line(2, 2), line(1, 1)];
    expect(holdLine(lines[0], lines)).toEqual({ copies: 2, takenOff: 0, counts: true });
  });
});
