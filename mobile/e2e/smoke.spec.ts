import { expect, test } from "@playwright/test";

test("guests can browse the storefront", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByText("CARD TRACKER", { exact: true })).toBeVisible();
});

test("protected routes redirect to the sign-in screen", async ({ page }) => {
  await page.goto("/account");
  await expect(page.getByText("Your card list, secured.")).toBeVisible();
});
