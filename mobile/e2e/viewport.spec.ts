import { expect, test } from "@playwright/test";

test("web shell fills the visible viewport without clipping the bottom", async ({ page }) => {
  await page.route("**/v1/**", (route) => route.fulfill({ json: [] }));

  await page.goto("/");
  await expect(page.getByText("CARD TRACKER", { exact: true })).toBeVisible();

  const viewportMeta = await page
    .locator('meta[name="viewport"]')
    .getAttribute("content");
  expect(viewportMeta).toContain("viewport-fit=cover");

  for (const size of [
    { width: 390, height: 844 },
    { width: 375, height: 667 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(size);
    await page.goto("/");
    await expect(page.getByText("CARD TRACKER", { exact: true })).toBeVisible();

    const metrics = await page.evaluate(() => {
      const root = document.getElementById("root");
      const tabBar = document.querySelector('[data-testid="tab-home"]')?.parentElement?.parentElement?.parentElement;
      return {
        innerHeight: window.innerHeight,
        bodyHeight: document.body.getBoundingClientRect().height,
        rootHeight: root?.getBoundingClientRect().height ?? 0,
        rootBottom: root?.getBoundingClientRect().bottom ?? 0,
        tabBarBottom: tabBar?.getBoundingClientRect().bottom ?? 0,
        bodyBackground: getComputedStyle(document.body).backgroundColor,
        reset: document.getElementById("expo-reset")?.textContent ?? "",
      };
    });

    expect(metrics.reset).toContain("100dvh");
    expect(metrics.bodyHeight).toBeGreaterThanOrEqual(metrics.innerHeight - 1);
    expect(metrics.rootHeight).toBeGreaterThanOrEqual(metrics.innerHeight - 1);
    expect(metrics.rootBottom).toBeGreaterThanOrEqual(metrics.innerHeight - 1);
    expect(metrics.tabBarBottom).toBeGreaterThanOrEqual(metrics.innerHeight - 1);
    expect(metrics.tabBarBottom).toBeLessThanOrEqual(metrics.innerHeight + 1);
    expect(metrics.bodyBackground).toBe("rgb(245, 240, 230)");
  }
});
