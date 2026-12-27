import { describe, expect, it } from "vitest";
import { joinPages, nextOffset, PAGE_SIZE } from "./paging";

describe("paging", () => {
  it("asks for another page only after a full one", () => {
    const full = Array.from({ length: PAGE_SIZE }, (_, id) => id);
    expect(nextOffset(full, [full])).toBe(PAGE_SIZE);
    expect(nextOffset(full, [full, full])).toBe(PAGE_SIZE * 2);
    expect(nextOffset([1], [full, [1]])).toBeUndefined();
    expect(nextOffset([], [[]])).toBeUndefined();
  });

  it("shows a row once when the pages shifted", () => {
    const pages = [[{ id: 1 }, { id: 2 }], [{ id: 2 }, { id: 3 }]];
    expect(joinPages({ pages, pageParams: [0, 2] }, (row) => row.id)).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
  });
});
