import { expect, test } from "@playwright/test";

const card = (id: string, set: string, number: string) => ({
  id,
  name: "Lightning Bolt",
  set_code: set,
  set_name: `Set ${set}`,
  collector_number: number,
  rarity: "common",
  type_line: "Instant",
  image_small: null,
  image_normal: null,
  image_large: null,
});
const old = card("c1", "lea", "161");
const newer = card("c2", "m10", "146");

const stock = (n: number) => ({
  shop: { slug: "bolt-shop", name: "Bolt Shop" },
  card: n % 2 ? newer : old,
  stock_id: `s${n}`,
  price: { amount_minor: 100 * n, currency: "EUR" },
  quantity: 1,
  available: 1,
  finish: "nonfoil",
  condition: "NM",
  language: "en",
});

test("any version of a card shows every print that shops have", async ({ page }) => {
  const asked: unknown[] = [];
  await page.route("**/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/v1/cards/want-list/match") {
      return route.fulfill({
        json: {
          rows: [
            {
              line: 1,
              raw: "2 Lightning Bolt",
              quantity: 2,
              status: "ambiguous",
              any_version: true,
              selected_card_id: null,
              candidates: [{ card: old }, { card: newer }],
              error: null,
            },
          ],
          summary: { total: 1, matched: 0, ambiguous: 1, not_found: 0, invalid: 0 },
        },
      });
    }
    if (path === "/v1/want-list/availability") {
      const { items } = route.request().postDataJSON();
      asked.push(items);
      const any = items[0].any_version;
      const shops = any ? [1, 2, 3, 4, 5].map(stock) : [];
      return route.fulfill({
        json: {
          items: [
            {
              card: old,
              any_version: any,
              requested_quantity: 2,
              total_available: shops.length,
              shop_count: any ? 1 : 0,
              min_price: any ? shops[0].price : null,
              shops,
            },
          ],
          summary: { total: 1, available_now: any ? 1 : 0, partial: 0, unavailable: any ? 0 : 1 },
        },
      });
    }
    return route.fulfill({ json: [] });
  });

  await page.goto("/want-list");
  await page.getByLabel("Paste or import your list").fill("2 Lightning Bolt");
  await page.getByText("Check list").click();

  const checkShops = page.getByText("Check shop availability");
  // The list names no set, so any version is chosen without a tap.
  await expect(page.getByRole("radio", { name: "Any version" })).toBeChecked();
  await expect(page.getByText("Found 1/1 cards · 0 need review")).toBeVisible();
  await checkShops.click();
  await expect(page.getByText("Available now · 1 shop · total 5")).toBeVisible();
  await expect(page.getByText("Set m10 (M10 #146)")).toHaveCount(2);
  await expect(page.getByText("Set lea (LEA #161)")).toHaveCount(2);

  await page.getByText("Show all 5").click();
  await expect(page.getByText("Set m10 (M10 #146)")).toHaveCount(3);

  await page.getByRole("radio", { name: "LEA #161" }).click();
  await checkShops.click();
  await expect(page.getByText("Not in stock · 0 shops · total 0")).toBeVisible();
  expect(asked).toEqual([
    [{ card_id: "c1", any_version: true, quantity: 2 }],
    [{ card_id: "c1", any_version: false, quantity: 2 }],
  ]);
});
