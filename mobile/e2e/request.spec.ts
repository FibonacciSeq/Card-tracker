import { expect, test } from "@playwright/test";

const SETS = Array.from({ length: 30 }, (_, index) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  name: "Lightning Bolt",
  set_code: `s${index}`,
  set_name: `Set ${index}`,
  collector_number: String(100 + index),
  finishes: ["nonfoil", "foil"],
}));

test("picking a set keeps the form in place, and the request can be sent", async ({ page }) => {
  let sent: Record<string, unknown> | null = null;
  await page.route("**/v1/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === "/v1/cards") return route.fulfill({ json: SETS });
    if (url.pathname.endsWith("/card-requests") && route.request().method() === "POST") {
      sent = route.request().postDataJSON();
      return route.fulfill({ status: 422, json: { detail: "Seen" } });
    }
    return route.fulfill({ status: 404, json: { detail: "Not found" } });
  });
  await page.goto("/requests/new?shopSlug=bolt&shopName=Bolt");

  await page.getByLabel("Card name").fill("lightning");
  await page.getByRole("button", { name: /Lightning Bolt/ }).click();
  const collector = page.getByLabel("Collector # (optional)");
  const before = await collector.boundingBox();
  await page.getByRole("button", { name: "Select a set" }).click();
  await expect(page.getByRole("button", { name: "Set 0 (S0)" })).toBeVisible();
  expect(await collector.boundingBox()).toEqual(before);
  // The list scrolls by itself, so the rest of the form stays close.
  await expect(page.getByLabel("Quantity")).toBeInViewport();
  await page.screenshot({ path: "test-results/request-list.png" });

  await page.getByRole("button", { name: "Set 25 (S25)" }).click();
  await expect(collector).toHaveValue("125");
  await page.getByRole("button", { name: "English (EN)" }).click();
  await page.getByRole("button", { name: "Deutsch (DE)" }).click();

  await page.getByLabel("Name", { exact: true }).fill("Ana");
  await page.getByLabel("Email").fill("ana@example.com");
  await page.getByLabel("Phone").fill("+381600000000");
  await page.getByRole("button", { name: "Send request to Bolt" }).click();
  await expect.poll(() => sent).toMatchObject({
    card_id: SETS[25].id,
    set_code: "S25",
    collector_number: "125",
    language: "de",
  });
});
