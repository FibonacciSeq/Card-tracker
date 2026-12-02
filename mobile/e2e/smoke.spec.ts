import { expect, test } from "@playwright/test";

test("customers must sign in before browsing", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByText("Your card list, secured.")).toBeVisible();
  await expect(page.getByText("Shops on Card Tracker")).toHaveCount(0);
  await expect(page.getByLabel("Email")).toBeVisible();
  await expect(page.getByLabel("Password")).toBeVisible();
});

test("a protected route redirects to the sign-in screen", async ({ page }) => {
  await page.goto("/account");

  await expect(page.getByText("Your card list, secured.")).toBeVisible();
});
