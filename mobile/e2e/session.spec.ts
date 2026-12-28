import { expect, test, type BrowserContext, type Page, type Route } from "@playwright/test";

const ACCESS = "cardtracker.customer.access.token";
const REFRESH = "cardtracker.customer.refresh.token";

function account(name: string) {
  return {
    id: `00000000-0000-0000-0000-00000000000${name.length}`,
    email: `${name}@example.com`,
    display_name: name,
    phone: null,
    has_password: true,
    push_notifications_enabled: true,
    email_notifications_enabled: true,
    quiet_hours_enabled: false,
    notifications_opt_out: false,
    email_verified_at: "2026-01-01T00:00:00Z",
    created_at: "2026-01-01T00:00:00Z",
  };
}

const wish = (id: string) => ({
  card_id: id,
  name: `Card ${id}`,
  set_code: "TST",
  set_name: "Test",
  collector_number: "1",
  rarity: "common",
  image_small: null,
  created_at: "2026-01-01T00:00:00Z",
});

/** A small stand-in for the API with single-use refresh tokens. */
class FakeApi {
  outage: "offline" | 503 | null = null;
  access = "A0";
  refresh = "R0";
  rotations = 0;
  user = account("ana");
  wishlist: string[] = [];
  uploads: string[][] = [];

  async install(target: BrowserContext | Page) {
    await target.route("**/v1/**", (route) => this.answer(route));
  }

  private async answer(route: Route) {
    if (this.outage === "offline") return route.abort();
    if (this.outage) return route.fulfill({ status: this.outage, json: {} });
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/v1/auth/refresh") {
      if (request.postDataJSON().refresh_token !== this.refresh) {
        return route.fulfill({ status: 401, json: { detail: "Refresh token expired" } });
      }
      this.rotations += 1;
      this.access = `A${this.rotations}`;
      this.refresh = `R${this.rotations}`;
      return route.fulfill({
        json: {
          access_token: this.access,
          refresh_token: this.refresh,
          expires_in: 900,
          refresh_expires_in: 900,
          is_new_account: false,
          customer: this.user,
          claimed: { reservations: 0, card_requests: 0, restock_alerts: 0 },
        },
      });
    }
    if (!path.startsWith("/v1/me")) return route.fulfill({ json: [] });
    if (request.headers().authorization !== `Bearer ${this.access}`) {
      return route.fulfill({ status: 401, json: { detail: "Invalid token" } });
    }
    if (path === "/v1/me") return route.fulfill({ json: this.user });
    if (path === "/v1/me/wishlist" && request.method() === "POST") {
      const ids = request.postDataJSON().card_ids as string[];
      this.uploads.push(ids);
      this.wishlist = [...new Set([...this.wishlist, ...ids])];
    }
    if (path === "/v1/me/wishlist") return route.fulfill({ json: { items: this.wishlist.map(wish) } });
    return route.fulfill({ json: { items: [], next_cursor: null } });
  }
}

const tokens = (page: Page) =>
  page.evaluate(([a, r]) => [localStorage.getItem(a), localStorage.getItem(r)], [ACCESS, REFRESH]);

const saveTokens = (page: Page, access: string, refresh: string) =>
  page.evaluate(
    ([a, r, x, y]) => {
      localStorage.setItem(a, x);
      localStorage.setItem(r, y);
    },
    [ACCESS, REFRESH, access, refresh],
  );

const savedCards = (page: Page) =>
  page.evaluate(() =>
    (JSON.parse(localStorage.getItem("cardtracker.wishlist.v1") ?? "{}").items ?? []).map(
      (item: { cardId: string }) => item.cardId,
    ),
  );

async function signedIn(page: Page, api: FakeApi) {
  await page.goto("/");
  await saveTokens(page, api.access, api.refresh);
  await page.reload();
  await page.getByTestId("tab-account").click();
  // The home page shows the email too, so check the page as well.
  await expect(page).toHaveURL(/\/account$/);
  await expect(page.getByText(api.user.email).first()).toBeVisible();
}

for (const outage of ["offline", 503] as const) {
  test(`starting the app while ${outage} keeps the customer signed in`, async ({ page }) => {
    const api = new FakeApi();
    await api.install(page);
    await signedIn(page, api);

    api.outage = outage;
    await page.goto("/account");
    await expect(page.getByText("ana@example.com").first()).toBeVisible();
    expect(await tokens(page)).toEqual(["A0", "R0"]);
  });
}

test("an outage while renewing the session does not sign out", async ({ page }) => {
  const api = new FakeApi();
  await api.install(page);
  await signedIn(page, api);
  api.outage = 503;
  await page.getByText("Refresh account data").click();
  await page.waitForTimeout(500);
  expect(await tokens(page)).toEqual(["A0", "R0"]);
});

test("a rejected session still signs out", async ({ page }) => {
  const api = new FakeApi();
  await api.install(page);
  await signedIn(page, api);
  api.access = "gone";
  api.refresh = "gone";
  await page.goto("/account");
  await expect(page.getByText("Your card list, secured.")).toBeVisible();
  expect(await tokens(page)).toEqual([null, null]);
});

test("two open tabs both stay signed in after a renewal", async ({ context }) => {
  const api = new FakeApi();
  await api.install(context);
  const first = await context.newPage();
  await signedIn(first, api);
  const second = await context.newPage();
  await second.goto("/account");
  await expect(second.getByText("ana@example.com").first()).toBeVisible();

  for (const page of [first, second, first]) {
    const before = api.rotations;
    await page.getByText("Refresh account data").click();
    await page.waitForTimeout(1000);
    // At most one renewal: a tab first picks up what the other one saved.
    expect(api.rotations - before).toBeLessThanOrEqual(1);
    expect(await tokens(page)).toEqual([api.access, api.refresh]);
    await expect(page.getByText("ana@example.com").first()).toBeVisible();
  }
  expect(api.rotations).toBeGreaterThan(1);
});

test("a wishlist is not handed to the next account on the device", async ({ page }) => {
  const api = new FakeApi();
  await api.install(page);
  await page.goto("/");
  // Saved as a guest, in the format of earlier versions.
  await page.evaluate(() =>
    localStorage.setItem(
      "cardtracker.wishlist.v1",
      JSON.stringify([{ cardId: "c1", name: "Guest card", savedAt: "2026-01-01T00:00:00Z" }]),
    ),
  );
  await signedIn(page, api);
  await expect.poll(() => api.uploads).toEqual([["c1"]]);

  // Removed on another device: it must go, not be uploaded again.
  api.wishlist = ["c2"];
  await page.reload();
  await expect.poll(() => savedCards(page)).toEqual(["c2"]);

  await page.getByText("Sign out", { exact: true }).first().click();
  const confirm = page.getByText("Sign out", { exact: true }).last();
  if (await confirm.isVisible()) await confirm.click();
  await expect.poll(() => tokens(page)).toEqual([null, null]);
  await expect.poll(() => savedCards(page)).toEqual([]);

  api.user = account("boris");
  api.wishlist = [];
  await signedIn(page, api);
  await page.waitForTimeout(500);
  expect(api.uploads).toEqual([["c1"]]);
});

test("list search shows its errors on the page", async ({ page }) => {
  await page.route("**/v1/**", (route) =>
    route.fulfill({ status: 500, json: { detail: "The list service is down." } }),
  );
  await page.goto("/want-list");
  await page.locator("textarea").first().fill("1 Opt");
  await page.getByText("Check list", { exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("The list service is down.");
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`the back arrow is visible in ${colorScheme} mode`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme });
    const page = await context.newPage();
    await page.route("**/v1/**", (route) => route.fulfill({ json: [] }));
    await page.goto("/want-list");
    const arrow = page.getByRole("button", { name: "Go back" }).first();
    await expect(arrow).toBeVisible();
    const [red] = await arrow
      // Until the icon font has loaded, an empty placeholder is in its place.
      .locator('[style*="ionicons"]')
      .evaluate((node) => getComputedStyle(node).color.match(/\d+/g)!.map(Number));
    if (colorScheme === "light") expect(red).toBeLessThan(80);
    else expect(red).toBeGreaterThan(180);
    await context.close();
  });
}

test("dark mode covers the pages, not only the top bar", async ({ page }) => {
  const api = new FakeApi();
  await api.install(page);
  await signedIn(page, api);
  const brightest = () =>
    page.evaluate(() => {
      let max = 0;
      for (const element of document.querySelectorAll("#root *")) {
        const { width, height } = element.getBoundingClientRect();
        if (width * height < 20_000) continue;
        const [r, g, b, alpha = 1] = getComputedStyle(element).backgroundColor.match(/[\d.]+/g)!.map(Number);
        if (alpha > 0.5) max = Math.max(max, (r! + g! + b!) / 3);
      }
      return max;
    });
  expect(await brightest()).toBeGreaterThan(200);

  await page.getByText("Dark", { exact: true }).click();
  for (const tab of ["account", "home", "favorites", "wishlist", "alerts", "requests"]) {
    await page.getByTestId(`tab-${tab}`).click();
    await expect.poll(brightest).toBeLessThan(110);
  }
  await page.goto("/want-list");
  await expect.poll(brightest).toBeLessThan(110);
});

const hold = {
  id: "00000000-0000-0000-0000-0000000000aa",
  public_ref: "R-TEST01",
  shop: { slug: "bolt-shop", name: "Bolt Shop", logo_url: null },
  status: "REQUESTED",
  expires_at: "2099-01-02T00:00:00Z",
  created_at: "2099-01-01T00:00:00Z",
  customer_name: "Ana",
  can_cancel: true,
  lines: [],
  total: { amount_minor: 2000, currency: "RSD" },
};

for (const size of [
  { width: 686, height: 934, fits: true },
  { width: 412, height: 915, fits: true },
  { width: 360, height: 560, fits: false },
]) {
  test(`the cancel window suits a ${size.width}x${size.height} screen`, async ({ page }) => {
    await page.setViewportSize(size);
    const api = new FakeApi();
    await api.install(page);
    await page.route(`**/v1/me/reservations/${hold.id}`, (route) => route.fulfill({ json: hold }));
    await signedIn(page, api);
    await page.goto(`/reservation/${hold.id}`);
    await page.getByText("Cancel this hold", { exact: true }).click();

    const last = page.getByText("Other reason", { exact: true });
    if (size.fits) await expect(last).toBeInViewport({ ratio: 1 });
    await last.click();
    await expect(page.getByLabel("Cancellation note")).toBeInViewport({ ratio: 1 });
    for (const text of ["Cancel this hold?", "Keep my hold", "Cancel hold"]) {
      await expect(page.getByText(text, { exact: true }).last()).toBeInViewport({ ratio: 1 });
    }
  });
}

test("a hold says which cards the shop took off, and counts only the rest", async ({ page }) => {
  const line = (line_id: string, name: string, quantity: number, cancelled_quantity: number) => ({
    line_id,
    name,
    quantity,
    cancelled_quantity,
    completed_quantity: 0,
    set_code: "LEB",
    collector_number: "1",
    finish: "nonfoil",
    condition: "NM",
    language: "en",
    unit_price: { amount_minor: 100000, currency: "RSD" },
  });
  const changed = {
    ...hold,
    status: "CONFIRMED",
    lines: [line("a", "Opt", 3, 1), line("b", "Shock", 1, 1)],
    total: { amount_minor: 200000, currency: "RSD" },
  };
  const api = new FakeApi();
  await api.install(page);
  await page.route(`**/v1/me/reservations/${hold.id}`, (route) => route.fulfill({ json: changed }));
  await signedIn(page, api);
  await page.goto(`/reservation/${hold.id}`);
  await expect(page.getByText("2 × Opt")).toBeVisible();
  await expect(page.getByText("1 copy taken off this hold")).toBeVisible();
  await expect(page.getByText("Taken off this hold", { exact: true })).toBeVisible();
  // The two copies left, and the total.
  await expect(page.getByText(/^RSD\s2,000/)).toHaveCount(2);
});

test("Enter in the password field signs in", async ({ page }) => {
  const api = new FakeApi();
  await api.install(page);
  let sent: unknown = null;
  await page.route("**/v1/auth/login", (route) => {
    sent = route.request().postDataJSON();
    return route.fulfill({
      json: {
        access_token: api.access,
        refresh_token: api.refresh,
        expires_in: 900,
        refresh_expires_in: 900,
        is_new_account: false,
        customer: api.user,
        claimed: { reservations: 0, card_requests: 0, restock_alerts: 0 },
      },
    });
  });
  await page.goto("/login");
  const password = page.getByLabel("Password", { exact: true });
  await password.press("Enter");
  await page.getByLabel("Email", { exact: true }).fill(api.user.email);
  await password.fill("a-long-password");
  expect(sent).toBeNull();
  await password.press("Enter");
  await expect(page).not.toHaveURL(/login/);
  expect(sent).toEqual({ email: api.user.email, password: "a-long-password" });
});

test("an open hold page shows the shop's answer within seconds", async ({ page }) => {
  const api = new FakeApi();
  await api.install(page);
  let status = "REQUESTED";
  await page.route(`**/v1/me/reservations/${hold.id}`, (route) => route.fulfill({ json: { ...hold, status } }));
  await signedIn(page, api);
  await page.clock.install();
  await page.goto(`/reservation/${hold.id}`);
  await expect(page.getByText("Cancel this hold", { exact: true })).toBeVisible();
  await expect(page.getByText("Confirmed", { exact: true })).toHaveCount(0);

  status = "CONFIRMED";
  await page.clock.runFor(16_000);
  await expect(page.getByText("Confirmed", { exact: true }).first()).toBeVisible();
});
