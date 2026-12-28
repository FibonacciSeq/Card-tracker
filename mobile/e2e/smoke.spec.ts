import { expect, test } from "@playwright/test";

test("guests can browse the storefront", async ({ page }) => {
  await page.goto("/");

  await expect(page.getByPlaceholder("Find a card")).toBeVisible();
});

test("protected routes redirect to the sign-in screen", async ({ page }) => {
  await page.goto("/account");
  await expect(page.getByText("Your card list, secured.")).toBeVisible();
});
