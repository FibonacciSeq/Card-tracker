import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 1440, height: 820 } });

const price = { amount_minor: 35000, currency: "RSD" };
const stock = Array.from({ length: 12 }, (_, i) => ({
  stock_id: `s${i}`,
  card: {
    id: `c${i}`,
    name: i === 1 ? "A card with a name that needs a second line" : `Card ${i}`,
    set_code: "abc",
    set_name: "A Set",
    collector_number: String(i),
    rarity: "rare",
    type_line: "Creature",
    cmc: 2,
    color_identity: [],
    image_small: null,
    image_normal: null,
    image_large: null,
  },
  condition: "NM",
  finish: "NONFOIL",
  language: "en",
  price,
  available: 3,
  updated_at: "2026-01-01T00:00:00Z",
}));
const shop = (slug: string, name: string) => ({
  slug,
  name,
  brand_name: null,
  locale: "en",
  currency: "RSD",
  timezone: "Europe/Belgrade",
  hold_hours: 24,
  allow_backorders: true,
  contact: { address: `${name} street 1`, email: "shop@example.com" },
});
const SHOPS = [shop("alfa", "Alfa Cards"), shop("bolt", "Bolt Shop"), shop("cedar", "Cedar Games")];

/** A guest with one wishlist card, which Bolt Shop has. Returns the stock searches made. */
async function open(page: Page, path = "/") {
  await page.addInitScript(() => {
    localStorage.setItem(
      "cardtracker.wishlist.v1",
      JSON.stringify([{ cardId: "c1", name: "Castle Doom", savedAt: "2026-01-01T00:00:00Z" }]),
    );
  });
  const asked: URLSearchParams[] = [];
  await page.route("**/v1/**", (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown) => route.fulfill({ json: body });
    if (url.pathname === "/v1/shops/card-matches") {
      return json([{ slug: "bolt", cards: [{ card_id: "c1", stock_id: "s1" }] }]);
    }
    if (url.pathname === "/v1/shops") {
      return json(
        url.searchParams.get("product")
          ? [{ ...SHOPS[2], product_variant_count: 1, product_available: 1, product_from_price: price }]
          : SHOPS,
      );
    }
    if (url.pathname === "/v1/shops/bolt") return json(SHOPS[1]);
    if (url.pathname === "/v1/shops/bolt/facets") {
      const some = (...values: string[]) => values.map((value) => ({ value, count: 1 }));
      return json({
        sets: some("abc"),
        rarities: some("rare"),
        finishes: some("FOIL", "NONFOIL"),
        conditions: some("NM"),
        languages: some("en"),
        colors: [],
      });
    }
    if (url.pathname === "/v1/shops/bolt/stock") {
      asked.push(url.searchParams);
      return json({ items: stock, next_cursor: null, total: stock.length });
    }
    if (url.pathname.startsWith("/v1/shops/bolt/stock/")) {
      return json(stock.find((item) => url.pathname.endsWith(`/${item.stock_id}`)));
    }
    return json({});
  });
  await page.goto(path);
  return asked;
}

const box = async (page: Page, text: string | RegExp) => (await page.getByText(text).first().boundingBox())!;

test("a wide window has one menu at the top instead of the tab bar", async ({ page }) => {
  await open(page);
  await expect(page.getByTestId("menu-home")).toHaveAttribute("aria-current", "page");
  await expect(page.getByTestId("tab-home")).toBeHidden();
  await expect(page.getByRole("button", { name: "Scan a shop code" })).toHaveCount(1);

  for (const name of ["favorites", "wishlist", "home"]) {
    await page.getByTestId(`menu-${name}`).click();
    await expect(page).toHaveURL(name === "home" ? /\/$/ : new RegExp(`/${name}$`));
    await expect(page.getByTestId(`menu-${name}`)).toHaveAttribute("aria-current", "page");
  }

  await page.setViewportSize({ width: 900, height: 800 });
  await expect(page.getByTestId("tab-home")).toBeVisible();
  await expect(page.getByTestId("menu-home")).toHaveCount(0);
});

test("the home page has the shops first and the wishlist beside them", async ({ page }) => {
  await open(page);
  const [shops, wishlist] = [await box(page, "Your shops"), await box(page, "Your wishlist")];
  expect(wishlist.y).toBe(shops.y);
  expect(wishlist.x).toBeGreaterThan(shops.x + 600);

  await page.getByRole("button", { name: /Castle Doom.*At Bolt Shop/ }).click();
  await expect(page).toHaveURL(/\/shop\/bolt\/card\/s1$/);
});

test("the same card can be searched again from another page", async ({ page }) => {
  await open(page);
  const field = page.getByPlaceholder("Find a card");
  const result = page.getByRole("button", { name: /^Cedar Games/ });
  await field.fill("sphinx");
  await expect(result).toBeVisible();

  for (let round = 0; round < 2; round++) {
    await page.getByTestId("menu-favorites").click();
    await expect(page).toHaveURL(/\/favorites$/);
    await expect(field).toHaveValue("");
    await field.fill("sphinx");
    await field.press("Enter");
    await expect(page).toHaveURL(/\?q=sphinx$/);
    await expect(field).toHaveValue("sphinx");
    await expect(result).toBeVisible();
  }

  await field.fill("");
  await expect(page.getByText("Your shops")).toBeVisible();
});

test("a shop keeps its details and filters beside a grid of cards", async ({ page }) => {
  const asked = await open(page, "/shop/bolt");
  const adds = page.getByRole("button", { name: /^Add .* to your hold$/ });
  await expect(adds).toHaveCount(12);
  const boxes = await Promise.all([0, 1, 2, 3, 4].map(async (i) => (await adds.nth(i).boundingBox())!));
  // Four in a row, with their buttons level even when a name takes two lines.
  expect(new Set(boxes.slice(0, 4).map((one) => Math.round(one.y))).size).toBe(1);
  expect(boxes[4].y).toBeGreaterThan(boxes[0].y);

  const name = page.getByRole("heading", { name: "Bolt Shop" });
  const before = await name.boundingBox();
  await adds.nth(11).scrollIntoViewIfNeeded();
  await expect(name).toBeInViewport();
  expect((await name.boundingBox())!.y).toBe(before!.y);

  await page.getByRole("button", { name: "Foil", exact: true }).click();
  await expect.poll(() => asked.at(-1)?.get("finish")).toBe("FOIL");
  await page.getByRole("button", { name: "Clear all" }).click();
  await expect(page.getByRole("button", { name: "Clear all" })).toBeHidden();

  await page.getByPlaceholder("Search this shop").fill("wurm");
  await expect.poll(() => asked.at(-1)?.get("query")).toBe("wurm");
  expect(asked.at(-1)?.get("finish")).toBeNull();
});

test("a card shows its details beside the picture, and leads back to the shop", async ({ page }) => {
  await open(page, "/shop/bolt");
  await page.getByRole("button", { name: "View details for Card 2" }).click();
  const [name, add] = [await box(page, "A Set, "), page.getByText("Add to hold")];
  expect(name.x).toBeGreaterThan(500);
  await expect(add).toBeInViewport();
  await add.click();
  await page.getByRole("button", { name: /Bolt Shop$/ }).click();
  await expect(page).toHaveURL(/\/shop\/bolt$/);
  await expect(page.getByRole("button", { name: /Review your hold/ })).toBeVisible();
});

test("no page is wider than the window", async ({ page }) => {
  await open(page);
  for (const width of [1000, 1280, 1920]) {
    await page.setViewportSize({ width, height: 760 });
    for (const path of ["/", "/shop/bolt", "/shop/bolt/card/s1", "/want-list", "/wishlist", "/login"]) {
      await page.goto(path);
      await expect(page.getByTestId("menu-home")).toBeVisible();
      const wide = await page.evaluate(() => {
        const inner = [...document.querySelectorAll("div")].filter(
          (one) => one.scrollWidth > one.clientWidth + 1 && getComputedStyle(one).overflowX === "auto",
        );
        return [document.documentElement.scrollWidth - window.innerWidth, inner.length];
      });
      expect(wide, `${path} at ${width}`).toEqual([0, 0]);
    }
  }
});
