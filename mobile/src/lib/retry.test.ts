import { describe, expect, it } from "vitest";

import { retryLoad } from "./retry";

describe("retryLoad", () => {
  it("tries twice more when the connection or the server failed", () => {
    for (const error of [new TypeError("Network request failed"), { status: 503 }, null]) {
      expect(retryLoad(0, error)).toBe(true);
      expect(retryLoad(1, error)).toBe(true);
      expect(retryLoad(2, error)).toBe(false);
    }
  });

  it("takes the server's no for an answer", () => {
    expect(retryLoad(0, { status: 401 })).toBe(false);
    expect(retryLoad(0, { status: 404 })).toBe(false);
  });
});
