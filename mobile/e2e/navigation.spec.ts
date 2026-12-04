import { expect, test } from "@playwright/test";

const account = {
  id: "00000000-0000-0000-0000-000000000001",
  email: "test@example.com",
  display_name: "Test Customer",
  phone: null,
  has_password: true,
  push_notifications_enabled: true,
  email_notifications_enabled: true,
  quiet_hours_enabled: false,
  notifications_opt_out: false,
  email_verified_at: "2026-01-01T00:00:00Z",
  created_at: "2026-01-01T00:00:00Z",
};

test("signed-in customers get persistent top-level navigation", async ({ page }) => {
  await page.addInitScript(() => {
    window.localStorage.setItem("cardtracker.customer.access.token", "test-access");
    window.localStorage.setItem("cardtracker.customer.refresh.token", "test-refresh");
  });
  await page.route("**/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/v1/me") return route.fulfill({ json: account });
    if (path === "/v1/shops") return route.fulfill({ json: [] });
    if (path === "/v1/me/push-tokens") return route.fulfill({ json: { items: [] } });
    if (path === "/v1/me/favorite-shops") return route.fulfill({ json: { items: [] } });
    if (path === "/v1/me/wishlist") return route.fulfill({ json: { items: [] } });
    if (path === "/v1/me/reservations") return route.fulfill({ json: { items: [] } });
    if (path === "/v1/me/card-requests") return route.fulfill({ json: { items: [] } });
    if (path === "/v1/me/restock-alerts") return route.fulfill({ json: { items: [] } });
    if (path === "/v1/me/notifications") {
      return route.fulfill({ json: { items: [], next_cursor: null } });
    }
    return route.fulfill({ json: {} });
  });

  await page.goto("/");
  await expect(page.getByTestId("tab-home")).toBeVisible();
  await expect(page.getByTestId("tab-favorites")).toBeVisible();
  await expect(page.getByTestId("tab-wishlist")).toBeVisible();
  await expect(page.getByTestId("tab-alerts")).toBeVisible();
  await expect(page.getByTestId("tab-requests")).toBeVisible();
  await expect(page.getByTestId("tab-account")).toBeVisible();

  await page.getByTestId("tab-wishlist").click();
  await expect(page).toHaveURL(/\/wishlist$/);
  await page.getByTestId("tab-account").click();
  await expect(page).toHaveURL(/\/account$/);
  await page.getByTestId("tab-home").click();
  await expect(page).toHaveURL(/\/$/);
});
