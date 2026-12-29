import { expect, test, type Page } from "@playwright/test";

const shop = (slug: string, name: string) => ({
  slug,
  name,
  brand_name: null,
  locale: "en",
  currency: "RSD",
  timezone: "Europe/Belgrade",
  hold_hours: 24,
  contact: { address: `${name} street 1` },
});
const SHOPS = [
  shop("alfa", "Alfa Cards"),
  shop("bolt", "Bolt Shop"),
  shop("cedar", "Cedar Games"),
  shop("delta", "Delta Den"),
  shop("echo", "Echo Cards"),
];
const total = { amount_minor: 90000, currency: "RSD" };
const line = (line_id: string, quantity: number) => ({
  line_id,
  name: `Card ${line_id}`,
  quantity,
  completed_quantity: 0,
  cancelled_quantity: 0,
  image_small: null,
  unit_price: total,
});
const hold = (id: string, slug: string, name: string, status: string) => ({
  id,
  public_ref: `R-${id}`,
  status,
  expires_at: new Date(Date.now() + (status === "COMPLETED" ? -1 : 1) * 86_400_000).toISOString(),
  created_at: "2026-01-01T00:00:00Z",
  total,
  shop: { slug, name },
  lines: [line("a", 2), line("b", 1)],
});

/** Hours that hold whenever the test runs: always open, or no open day at all. */
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const week = (day: unknown) => Object.fromEntries(DAYS.map((key) => [key, day]));

/** A signed-out device with these lists saved on it. */
async function open(page: Page, saved: Record<string, unknown> = {}, shops: unknown[] = SHOPS) {
  await page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) {
      if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(value));
    }
  }, saved);
  const asked: string[][] = [];
  await page.route("**/v1/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/v1/shops/card-matches") {
      asked.push(route.request().postDataJSON().card_ids);
      return route.fulfill({ json: [{ slug: "cedar", cards: [{ card_id: "c1", stock_id: "s1" }] }] });
    }
    if (url.pathname === "/v1/shops") {
      return route.fulfill({
        json: url.searchParams.get("product")
          ? [{ ...SHOPS[1], product_variant_count: 3, product_available: 4711, product_from_price: total }]
          : shops,
      });
    }
    return route.fulfill({ json: {} });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  return asked;
}

const shopButton = (page: Page, name: string | RegExp) => page.getByRole("button", { name }).first();
const width = async (page: Page, name: string | RegExp) => (await shopButton(page, name).boundingBox())!.width;

test("a first visit shows every shop alike and grows the one that is hearted", async ({ page }) => {
  await open(page);
  await expect(page.getByText("Looking for certain cards?")).toBeVisible();
  await expect(page.getByRole("heading", { name: "All shops" })).toBeVisible();
  const before = await width(page, /^Delta Den, /);

  await page.getByRole("button", { name: "Add Delta Den to favorites" }).click();
  await expect(shopButton(page, "Delta Den, In your favorites")).toBeVisible();
  expect(await width(page, "Delta Den, In your favorites")).toBeGreaterThan(before * 1.8);
  const [favorite, first] = await Promise.all([
    shopButton(page, "Delta Den, In your favorites").boundingBox(),
    shopButton(page, /^Alfa Cards, /).boundingBox(),
  ]);
  expect(favorite!.y).toBeLessThan(first!.y);

  await page.getByText("Start a wishlist").click();
  await expect(page.getByPlaceholder("Find a card")).toBeFocused();
});

test("shops are arranged by what they have for the customer", async ({ page }) => {
  const asked = await open(page, {
    "cardtracker.reservations.v1": [
      hold("1", "bolt", "Bolt Shop", "READY"),
      hold("2", "delta", "Delta Den", "COMPLETED"),
    ],
    "cardtracker.wishlist.v1": [{ cardId: "c1", name: "Castle Doom", savedAt: "2026-01-01T00:00:00Z" }],
    "cardtracker.favorite-shops.v1": [
      { slug: "echo", name: "Echo Cards", hold_hours: 24, timezone: "", favorited_at: "2026-01-01T00:00:00Z" },
    ],
  });
  await expect(page.getByText("Your 3 cards are ready.")).toBeVisible();
  await expect(page.getByText(/^Collect by \w+, /)).toBeVisible();
  await expect(page.getByText("Has cards you want")).toBeVisible();
  await expect(page.getByText("Looking for certain cards?")).toBeHidden();
  expect(asked[0]).toEqual(["c1"]);

  const order = await Promise.all(
    [
      page.getByRole("heading", { name: "Bolt Shop" }),
      page.getByRole("heading", { name: "Cedar Games" }),
      shopButton(page, "Echo Cards, In your favorites"),
      shopButton(page, "Delta Den, You've reserved here"),
      shopButton(page, /^Alfa Cards, /),
      page.getByRole("heading", { name: "Past holds" }),
    ].map(async (target) => (await target.boundingBox())!.y),
  );
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  await shopButton(page, "Castle Doom").click();
  await expect(page).toHaveURL(/\/shop\/cedar\/card\/s1$/);
  await page.goto("/");
  await page.getByText("Show my code").click();
  await expect(page).toHaveURL(/\/reservation\/1$/);
});

test("a request waits for the shop before its time starts", async ({ page }) => {
  await open(page, {
    "cardtracker.reservations.v1": [{ ...hold("1", "bolt", "Bolt Shop", "REQUESTED"), expires_at: null, confirm_by: "2099-01-02T00:00:00Z", lines: [] }],
  });
  await expect(page.getByText("Waiting for the shop to confirm.")).toBeVisible();
  await expect(page.getByText("Your time to collect starts then.")).toBeVisible();
  await page.getByText("See my hold").click();
  await expect(page.getByText("Your time to collect starts when the shop confirms")).toBeVisible();
  await expect(page.getByText("Waiting until", { exact: true })).toBeVisible();
  await expect(page.getByText("Expires", { exact: true })).toBeHidden();
});

test("a request that was never confirmed says how it ended", async ({ page }) => {
  await open(page, {
    "cardtracker.reservations.v1": [{ ...hold("1", "bolt", "Bolt Shop", "EXPIRED"), expires_at: null, lines: [] }],
  });
  await page.getByRole("button", { name: /R-1/ }).click();
  await expect(page.getByText("This request ended without a confirmation")).toBeVisible();
});

test("the home screen notices that the shop confirmed", async ({ page }) => {
  const waiting = { ...hold("1", "bolt", "Bolt Shop", "REQUESTED"), expires_at: null, lines: [] };
  let answer: Record<string, unknown> = waiting;
  await page.clock.install();
  await open(page, { "cardtracker.reservations.v1": [waiting], "cardtracker.reservation-token.1": "token" });
  await page.route("**/v1/reservations/1", (route) => route.fulfill({ json: answer }));
  await expect(page.getByText("Waiting for the shop to confirm.")).toBeVisible();
  answer = { ...hold("1", "bolt", "Bolt Shop", "CONFIRMED"), lines: [] };
  await page.clock.runFor(61_000);
  await expect(page.getByText(/^Held until \w+, /)).toBeVisible();
});

test("search says whether a shop has the card, not how many", async ({ page }) => {
  await open(page);
  await page.getByPlaceholder("Find a card").fill("castle");
  await expect(page.getByRole("heading", { name: "Shops with this card" })).toBeVisible();
  await expect(page.getByText("In stock", { exact: true })).toBeVisible();
  await expect(page.getByText(/4711/)).toHaveCount(0);
  await expect(page.getByText("All shops")).toBeHidden();
});

test("shops show their hours, and those done for today come last", async ({ page }) => {
  // Overnight hours that overlap leave no moment when the shop is shut.
  const alwaysOpen = week({ open: "12:00", close: "11:59" });
  const shops = SHOPS.map((row) => ({
    ...row,
    hours: row.slug === "alfa" ? week(null) : row.slug === "bolt" ? alwaysOpen : null,
  }));
  await open(page, {}, shops);
  await expect(shopButton(page, /^Bolt Shop, .*Open till /)).toBeVisible();
  // A shop that has not set its hours looks like the others.
  await expect(shopButton(page, /^Echo Cards, .*Open 24\/7$/)).toBeVisible();
  const [closed, last] = await Promise.all([
    shopButton(page, /^Alfa Cards, .*Closed for now$/).boundingBox(),
    shopButton(page, /^Echo Cards, /).boundingBox(),
  ]);
  expect(closed!.y).toBeGreaterThanOrEqual(last!.y);

  await page.route("**/v1/shops/bolt", (route) => route.fulfill({ json: shops[1] }));
  await page.route("**/v1/shops/bolt/stock*", (route) => route.fulfill({ json: { items: [], next_cursor: null } }));
  await page.goto("/shop/bolt");
  const hours = page.getByRole("button", { name: /Open till / });
  await expect(page.getByText("Wednesday")).toBeHidden();
  await hours.click();
  await expect(page.getByText("Wednesday")).toBeVisible();

  await page.route("**/v1/shops/echo", (route) =>
    route.fulfill({ json: shops.find((shop) => shop.slug === "echo") }),
  );
  await page.route("**/v1/shops/echo/stock*", (route) => route.fulfill({ json: { items: [], next_cursor: null } }));
  await page.goto("/shop/echo");
  await page.getByRole("button", { name: "Open 24/7" }).click();
  await expect(page.getByText("Open 24 hours")).toHaveCount(7);
});

const HOLDS = "/v1/me/reservations";

/** Signed in, with one hold that is ready. The lists in `failing` answer with an outage. */
async function openAccount(page: Page, failing: Set<string>) {
  await page.clock.install();
  await page.addInitScript(() => {
    localStorage.setItem("cardtracker.customer.access.token", "A0");
    localStorage.setItem("cardtracker.customer.refresh.token", "R0");
  });
  const asked: Record<string, number> = {};
  await page.route("**/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    asked[path] = (asked[path] ?? 0) + 1;
    if (failing.has(path)) return route.fulfill({ status: 503, json: {} });
    if (path === "/v1/shops") return route.fulfill({ json: SHOPS });
    if (path === "/v1/me") {
      return route.fulfill({
        json: {
          id: "00000000-0000-0000-0000-000000000001",
          email: "ana@example.com",
          display_name: "Ana",
          phone: null,
          has_password: true,
          email_verified_at: "2026-01-01T00:00:00Z",
          created_at: "2026-01-01T00:00:00Z",
        },
      });
    }
    const ready = hold("1", "bolt", "Bolt Shop", "READY");
    if (path === `${HOLDS}/1`) return route.fulfill({ json: ready });
    const items = path === HOLDS ? [ready] : [];
    return route.fulfill({ json: path.startsWith("/v1/me") ? { items, next_cursor: null } : {} });
  });
  return asked;
}

test("holds that could not be loaded are not shown as none", async ({ page }) => {
  const failing = new Set([HOLDS]);
  const asked = await openAccount(page, failing);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect.poll(() => asked[HOLDS]).toBe(1);
  await page.clock.runFor(5_000);
  await expect(page.getByText("We could not load your holds.")).toBeVisible();
  expect(asked[HOLDS]).toBe(3);
  await expect(page.getByText("Looking for certain cards?")).toBeHidden();
  await page.screenshot({ path: "test-results/holds-missing.png" });

  failing.clear();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Your 3 cards are ready.")).toBeVisible();
  await expect(page.getByText("We could not load your holds.")).toBeHidden();
});

test("one failed attempt goes unnoticed", async ({ page }) => {
  const failing = new Set([HOLDS]);
  const asked = await openAccount(page, failing);
  await page.goto("/");
  await expect.poll(() => asked[HOLDS]).toBe(1);
  failing.clear();
  await page.clock.runFor(2_000);
  await expect(page.getByText("Your 3 cards are ready.")).toBeVisible();
  await expect(page.getByText("We could not load your holds.")).toBeHidden();
});

for (const { path, list, message, empty } of [
  { path: "/requests", list: "/v1/me/card-requests", message: "We could not load your special orders.", empty: "No special orders yet" },
  { path: "/alerts", list: "/v1/me/restock-alerts", message: "We could not load your restock alerts.", empty: "No restock alerts" },
]) {
  test(`${path} does not say it is empty when it could not be loaded`, async ({ page }) => {
    const failing = new Set([list]);
    const asked = await openAccount(page, failing);
    await page.goto(path);
    await expect.poll(() => asked[list]).toBeGreaterThan(0);
    await page.clock.runFor(5_000);
    await expect(page.getByText(message)).toBeVisible();
    await expect(page.getByText(empty)).toBeHidden();
    failing.clear();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByText(empty)).toBeVisible();
  });
}

test.describe("on an Android phone", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (Linux; Android 16; K) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36",
  });

  test("the website offers the Android app", async ({ page }) => {
    let asked = "";
    let assets = [{ name: "card-tracker.apk" }, { name: "card-tracker-15.apk" }];
    await page.route("https://api.github.com/**", (route) =>
      route.fulfill({ json: { tag_name: "android-15", assets } }),
    );
    await page.route("https://github.com/**", (route) => {
      asked = route.request().url();
      return route.fulfill({ body: "app" });
    });
    await open(page);
    const link = page.getByRole("button", { name: "Get the Android app" });
    const search = page.getByPlaceholder("Find a card");
    await expect(page.getByText("All shops")).toBeVisible();
    const before = (await search.boundingBox())!;
    expect((await link.boundingBox())!.y).toBeLessThan(before.y);
    await page.screenshot({ path: "test-results/android-link.png" });
    await search.fill("bolt");
    await expect(page.getByText("Shops with this card")).toBeVisible();
    expect((await search.boundingBox())!.y).toBe(before.y);
    await link.click();
    await expect.poll(() => asked).toMatch(/\/releases\/download\/android-15\/card-tracker-15\.apk$/);

    // A release without the numbered file still has the plain one.
    assets = [{ name: "card-tracker.apk" }];
    const answered = page.waitForResponse("https://api.github.com/**");
    await page.goto("/");
    await answered;
    await link.click();
    await expect.poll(() => asked).toMatch(/\/releases\/latest\/download\/card-tracker\.apk$/);
  });
});

test("other devices are not offered the Android app", async ({ page }) => {
  await open(page);
  await expect(page.getByText("All shops")).toBeVisible();
  await expect(page.getByText("Get the Android app")).toHaveCount(0);
});
