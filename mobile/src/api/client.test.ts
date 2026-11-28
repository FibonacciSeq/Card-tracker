import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("expo-constants", () => ({ default: { expoConfig: {} } }));
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

function mockFetch() {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => ({
    ok: true,
    text: async () => JSON.stringify({ items: [], next_cursor: null }),
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("getStock", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("sends every card-specific filter as an API query parameter", async () => {
    vi.stubEnv("EXPO_PUBLIC_API_BASE_URL", "https://cards.example");
    const fetchMock = mockFetch();
    const { getStock } = await import("./client");

    await getStock("bolt shop", {
      query: "bolt",
      setCode: "LEB",
      rarity: "common",
      finish: "foil",
      condition: "NM",
      language: "en",
      colors: ["R", "W"],
      cmcMin: 1,
      cmcMax: 3,
      typeLine: "Instant",
      minPriceMinor: 100,
      maxPriceMinor: 500,
      availableOnly: true,
      sort: "price_asc",
      limit: 20,
    });

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe("/v1/shops/bolt%20shop/stock");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      query: "bolt",
      set_code: "LEB",
      rarity: "common",
      finish: "foil",
      condition: "NM",
      language: "en",
      colors: "R,W",
      cmc_min: "1",
      cmc_max: "3",
      type_line: "Instant",
      min_price_minor: "100",
      max_price_minor: "500",
      sort: "price_asc",
      available_only: "true",
      limit: "20",
    });
  });

  it("omits unset filters", async () => {
    vi.stubEnv("EXPO_PUBLIC_API_BASE_URL", "https://cards.example");
    const fetchMock = mockFetch();
    const { getStock } = await import("./client");

    await getStock("bolt-shop");

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(Object.fromEntries(url.searchParams)).toEqual({ sort: "relevance", limit: "40" });
  });
});

describe("customer session refresh", () => {
  afterEach(async () => {
    const client = await import("./client");
    client.setAccountRefreshHandler(null);
    client.setAccountUnauthorizedHandler(null);
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("retries a 401 once with the refreshed bearer token", async () => {
    vi.stubEnv("EXPO_PUBLIC_API_BASE_URL", "https://cards.example");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () => JSON.stringify({ detail: "Invalid token" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        text: async () => JSON.stringify({ id: "customer-1", email: "ana@example.com" }),
      });
    vi.stubGlobal("fetch", fetchMock);
    const { getMe, setAccountRefreshHandler } = await import("./client");
    const refresh = vi.fn(async () => "fresh-token");
    setAccountRefreshHandler(refresh);

    await getMe("old-token");

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({
      Authorization: "Bearer old-token",
    });
    expect(fetchMock.mock.calls[1][1]?.headers).toMatchObject({
      Authorization: "Bearer fresh-token",
    });
  });

  it("does not retry again when the refreshed token is still rejected", async () => {
    vi.stubEnv("EXPO_PUBLIC_API_BASE_URL", "https://cards.example");
    const fetchMock = vi.fn(async () => ({
      ok: false,
      status: 401,
      text: async () => JSON.stringify({ detail: "Invalid token" }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const unauthorized = vi.fn();
    const { getMe, setAccountRefreshHandler, setAccountUnauthorizedHandler } =
      await import("./client");
    setAccountRefreshHandler(async () => "still-invalid");
    setAccountUnauthorizedHandler(unauthorized);

    await expect(getMe("old-token")).rejects.toMatchObject({ status: 401 });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(unauthorized).toHaveBeenCalledTimes(1);
  });
});
