import { expect, test } from "@playwright/test";

test("web shell fills the visible viewport without clipping the bottom", async ({ page }) => {
  await page.route("**/v1/**", (route) => route.fulfill({ json: [] }));

  await page.goto("/");
  await expect(page.getByPlaceholder("Find a card")).toBeVisible();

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
    await expect(page.getByPlaceholder("Find a card")).toBeVisible();

    const metrics = await page.evaluate(() => {
      const root = document.getElementById("root");
      const tabHome = document.querySelector('[data-testid="tab-home"]');
      const tabBar = tabHome?.parentElement?.parentElement?.parentElement;
      return {
        innerHeight: window.innerHeight,
        bodyHeight: document.body.getBoundingClientRect().height,
        rootHeight: root?.getBoundingClientRect().height ?? 0,
        rootBottom: root?.getBoundingClientRect().bottom ?? 0,
        tabBarBottom: tabBar?.getBoundingClientRect().bottom ?? 0,
        tabButtonBottom: tabHome?.getBoundingClientRect().bottom ?? 0,
        bodyBackground: getComputedStyle(document.body).backgroundColor,
        reset: document.getElementById("expo-reset")?.textContent ?? "",
        appHeight: document.documentElement.style.getPropertyValue("--app-height"),
        expectedHeight: Math.floor(
          (window.visualViewport?.height ?? window.innerHeight) *
            (window.visualViewport?.scale ?? 1),
        ),
      };
    });

    expect(metrics.reset).toContain("100dvh");
    expect(metrics.reset).toContain("var(--app-height, 100dvh)");
    expect(metrics.appHeight).toBe(`${metrics.expectedHeight}px`);
    expect(metrics.rootHeight).toBe(metrics.expectedHeight);
    expect(metrics.bodyHeight).toBeGreaterThanOrEqual(metrics.innerHeight - 1);
    expect(metrics.rootBottom).toBeGreaterThanOrEqual(metrics.innerHeight - 1);
    expect(metrics.tabBarBottom).toBeGreaterThanOrEqual(metrics.innerHeight - 1);
    expect(metrics.tabBarBottom).toBeLessThanOrEqual(metrics.innerHeight + 1);
    expect(metrics.tabButtonBottom).toBeLessThanOrEqual(metrics.innerHeight);
    expect(metrics.tabButtonBottom).toBeGreaterThanOrEqual(metrics.innerHeight - 1);
    expect(metrics.bodyBackground).toBe("rgb(245, 240, 230)");
  }
});

test("footer follows browser edge changes without a reload", async ({ page }) => {
  await page.route("**/v1/**", (route) => route.fulfill({ json: [] }));
  await page.goto("/");
  await expect(page.getByPlaceholder("Find a card")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 700 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--app-height")))
    .toBe("700px");

  const geometry = await page.evaluate(() => {
    const tabHome = document.querySelector('[data-testid="tab-home"]');
    const tabBar = tabHome?.parentElement?.parentElement?.parentElement;
    return {
      tabBarBottom: tabBar?.getBoundingClientRect().bottom ?? 0,
      tabButtonBottom: tabHome?.getBoundingClientRect().bottom ?? 0,
    };
  });
  expect(geometry.tabBarBottom).toBe(700);
  expect(geometry.tabButtonBottom).toBeLessThanOrEqual(700);
});

test("compact footer keeps its labels just inside the bottom edge under Windows scaling and iOS emulation", async ({
  browser,
}) => {
  for (const options of [
    { viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1.25 },
    {
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
    },
  ] as const) {
    const context = await browser.newContext(options);
    const page = await context.newPage();
    await page.route("**/v1/**", (route) => route.fulfill({ json: [] }));
    await page.goto("/");
    await expect(page.getByPlaceholder("Find a card")).toBeVisible();

    const labelBottom = await page.evaluate(() => {
      const tabHome = document.querySelector('[data-testid="tab-home"]');
      const label = Array.from(tabHome?.children ?? []).find(
        (child) => child.textContent === "Home",
      );
      return label?.getBoundingClientRect().bottom ?? 0;
    });
    expect(labelBottom).toBeLessThanOrEqual(options.viewport.height);
    expect(labelBottom).toBeGreaterThanOrEqual(options.viewport.height - 6);
    await context.close();
  }
});

test("tab labels are tall enough to show their whole text", async ({ page }) => {
  await page.route("**/v1/**", (route) => route.fulfill({ json: [] }));

  for (const size of [
    { width: 390, height: 844 },
    { width: 844, height: 390 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(size);
    await page.goto("/");
    await expect(page.getByPlaceholder("Find a card")).toBeVisible();

    for (const tab of ["home", "favorites", "wishlist", "alerts", "requests", "account"]) {
      const metrics = await page.getByTestId(`tab-${tab}`).evaluate((button) => {
        const label = button.lastElementChild as HTMLElement;
        return {
          visibleHeight: label.clientHeight,
          textHeight: label.scrollHeight,
          labelBottom: label.getBoundingClientRect().bottom,
          buttonBottom: button.getBoundingClientRect().bottom,
        };
      });
      const where = `${tab} label at ${size.width}x${size.height}`;
      expect(metrics.textHeight, where).toBeGreaterThan(0);
      expect(metrics.visibleHeight, where).toBeGreaterThanOrEqual(metrics.textHeight);
      expect(metrics.labelBottom, where).toBeLessThanOrEqual(metrics.buttonBottom);
    }
  }
});

test("title and footer line up with the page in a wide window", async ({ page }) => {
  await page.route("**/v1/**", (route) => route.fulfill({ json: [] }));

  for (const { width, left, right, footer } of [
    { width: 1280, left: 298, right: 982, footer: [298, 982] },
    { width: 390, left: 18, right: 372, footer: [0, 390] },
  ]) {
    await page.setViewportSize({ width, height: 800 });

    await page.goto("/");
    const search = await page.getByPlaceholder("Find a card").locator("..").boundingBox();
    expect(search?.x).toBe(left);
    const scan = await page.getByRole("button", { name: /scan/i }).boundingBox();
    expect((scan?.x ?? 0) + (scan?.width ?? 0)).toBe(right);

    const bar = await page
      .getByTestId("tab-home")
      .locator("xpath=../../..")
      .boundingBox();
    expect([bar?.x, (bar?.x ?? 0) + (bar?.width ?? 0)]).toEqual(footer);

    await page.goto("/favorites");
    const title = await page.getByRole("heading", { name: "Favorites", exact: true }).first().boundingBox();
    expect(title?.x).toBe(left);
  }
});
