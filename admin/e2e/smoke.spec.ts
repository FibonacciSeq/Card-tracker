import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { E2E } from "./constants";

function nav(page: Page, name: string) {
  return page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true });
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByTestId("login-slug").fill(E2E.slug);
  await page.getByTestId("login-email").fill(E2E.email);
  await page.getByTestId("login-password").fill(E2E.password);
  await page.getByTestId("login-submit").click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

type PublicStock = { items: Array<{ stock_id: string; available: number; card: { id: string; name: string } }> };

async function publicStock(request: APIRequestContext): Promise<PublicStock> {
  const response = await request.get(`${E2E.apiUrl}/v1/shops/${E2E.slug}/stock?limit=50`);
  expect(response.ok()).toBeTruthy();
  return (await response.json()) as PublicStock;
}

test("rejects a wrong password and then signs in", async ({ page }) => {
  await page.goto("/login");
  await page.getByTestId("login-slug").fill(E2E.slug);
  await page.getByTestId("login-email").fill(E2E.email);
  await page.getByTestId("login-password").fill("wrong-password");
  await page.getByTestId("login-submit").click();

  await expect(page.getByTestId("login-error")).toContainText("Invalid credentials");

  await page.getByTestId("login-password").fill(E2E.password);
  await page.getByTestId("login-submit").click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.getByText("Waiting for you")).toBeVisible();
});

function debugCode(text: string | null): string {
  const code = text?.match(/\b\d{6}\b/)?.[0];
  expect(code, "expected a 6-digit development code").toBeTruthy();
  return code!;
}

test("creates a new shop account with email verification and resets its password", async ({ page }) => {
  const slug = `new-shop-${Date.now()}`;
  await page.goto("/login");
  await page.getByTestId("login-tab-signup").click();
  await page.getByTestId("signup-name").fill("New Shop");
  await expect(page.getByTestId("signup-slug")).toHaveValue("new-shop");
  await page.getByTestId("signup-slug").fill(slug);
  await page.getByTestId("signup-display-name").fill("New Owner");
  await page.getByTestId("signup-email").fill("owner@example.com");
  await page.getByTestId("signup-request-code").click();

  await expect(page.getByTestId("signup-notice")).toContainText("We sent a verification code to");
  await page.getByTestId("signup-code").fill(debugCode(await page.getByTestId("signup-debug-code").textContent()));
  await page.getByTestId("signup-new-password").fill("new-shop-password-123");
  await page.getByTestId("signup-confirm-password").fill("new-shop-password-123");
  await page.getByTestId("signup-submit").click();

  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await nav(page, "Team").click();
  await expect(page.getByText("owner@example.com")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByTestId("login-forgot").click();
  await page.getByTestId("reset-slug").fill(slug);
  await page.getByTestId("reset-email").fill("owner@example.com");
  await page.getByTestId("reset-request-code").click();
  await expect(page.getByTestId("reset-notice")).toContainText("We sent a reset code to");
  await page.getByTestId("reset-code").fill(debugCode(await page.getByTestId("reset-debug-code").textContent()));
  await page.getByTestId("reset-new-password").fill("reset-shop-password-456");
  await page.getByTestId("reset-confirm-password").fill("reset-shop-password-456");
  await page.getByTestId("reset-submit").click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByTestId("login-slug").fill(slug);
  await page.getByTestId("login-email").fill("owner@example.com");
  await page.getByTestId("login-password").fill("reset-shop-password-456");
  await page.getByTestId("login-submit").click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
});

test("adjusts stock and records a sale", async ({ page, request }) => {
  const before = await publicStock(request);
  const target = before.items.find((item) => item.card.name === "Lightning Bolt");
  expect(target).toBeTruthy();
  const availableBefore = target!.available;

  await signIn(page);
  await nav(page, "Stock").click();
  await page.getByTestId("stock-search").fill("Lightning Bolt");

  const table = page.getByTestId("stock-table");
  // Wait for the debounced search so the row we act on is the card we checked.
  await expect(table.getByRole("row")).toHaveCount(2); // header + one card
  const row = table.getByRole("row", { name: /Lightning Bolt/ });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Manage" }).click();
  const editor = page.locator(".row-editor");
  await expect(editor).toBeVisible();

  await editor.getByRole("button", { name: "Add", exact: true }).click();
  await expect(editor.getByText("Added 1 to stock.")).toBeVisible();

  await page.getByRole("button", { name: "Refresh" }).click();

  const after = await publicStock(request);
  const updated = after.items.find((item) => item.stock_id === target!.stock_id);
  expect(updated?.available).toBe(availableBefore + 1);
});

test("confirms and completes a reservation, releasing the hold", async ({ page, request }) => {
  const stock = await publicStock(request);
  const item = stock.items.find((entry) => entry.available > 0);
  expect(item).toBeTruthy();

  const created = await request.post(`${E2E.apiUrl}/v1/shops/${E2E.slug}/reservations`, {
    data: {
      customer: { name: "E2E Customer", email: "e2e@example.com", phone: "+381600000000" },
      note: "Pickup on Saturday",
      items: [{ stock_id: item!.stock_id, quantity: 1 }],
    },
  });
  expect(created.ok()).toBeTruthy();
  const reservation = (await created.json()) as { public_ref: string };

  await signIn(page);
  const notificationsLink = page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: /^Notifications/ });
  await expect(notificationsLink.locator(".nav__badge")).toBeVisible();
  await notificationsLink.click();
  await expect(page.getByRole("heading", { name: "Notifications" })).toBeVisible();
  const notifications = page.getByTestId("notification-list");
  await expect(notifications).toContainText(`New reservation ${reservation.public_ref}`);
  await page.getByRole("button", { name: "Mark all read" }).click();
  await expect(page.getByRole("button", { name: "Mark all read" })).toBeDisabled();

  await nav(page, "Reservations").click();
  await page.getByRole("tab", { name: "Requested" }).click();

  const row = page.getByRole("row", { name: new RegExp(reservation.public_ref) });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Open" }).click();

  const detail = page.getByTestId("reservation-detail");
  await expect(detail).toBeVisible();
  await expect(detail.getByText("e2e@example.com")).toBeVisible();
  await expect(detail.getByText("Pickup on Saturday")).toBeVisible();

  await expect(detail.getByText(/^7[12]h \d+m left to confirm$/)).toBeVisible();
  await detail.getByRole("button", { name: "Confirm request" }).click();
  await expect(detail.getByText("Confirmed")).toBeVisible();
  await expect(detail.getByText(/^\d+h \d+m left$/)).toBeVisible();

  await detail.getByRole("button", { name: "Mark ready for pickup" }).click();
  await expect(detail.getByText("Ready", { exact: true })).toBeVisible();

  const notFound = detail.getByLabel(`Mark ${item!.card.name} as not found`);
  const completeQty = detail.getByLabel(`Copies of ${item!.card.name} to complete`);
  const cancelQty = detail.getByLabel(`Copies of ${item!.card.name} to cancel`);
  await notFound.check();
  await expect(completeQty).toHaveValue("0");
  await expect(cancelQty).toHaveValue("1");
  await notFound.uncheck();
  await expect(completeQty).toHaveValue("1");
  await expect(cancelQty).toHaveValue("0");

  await detail.getByRole("button", { name: "Complete reservation" }).click();
  await expect(detail.getByText("This reservation is closed.")).toBeVisible();

  const after = await publicStock(request);
  const updated = after.items.find((entry) => entry.stock_id === item!.stock_id);
  expect(updated?.available).toBe(item!.available - 1);
});

test("saves shop settings", async ({ page }) => {
  await signIn(page);
  await nav(page, "Settings").click();

  const qr = page.getByTestId("shop-qr-panel");
  await expect(qr).toBeVisible();
  await expect(qr).toContainText("cardtracker://shop/bolt-shop");
  await expect(qr.locator("canvas")).toBeVisible();

  const [printable] = await Promise.all([
    page.waitForEvent("download"),
    qr.getByRole("button", { name: "Download PNG" }).click(),
  ]);
  expect(printable.suggestedFilename()).toBe("bolt-shop-cardtracker-qr.png");

  const name = page.getByLabel("Display name");
  await expect(name).toBeVisible();
  await name.fill("Bolt Shop Deluxe");
  await page.getByLabel("Hold duration (hours)").fill("48");
  await page.getByLabel("Delete archived cards after (days)").fill("0");
  await page.getByLabel("Delete activity entries after (days)").fill("45");
  const specialOrders = page.getByLabel("Accept special orders for cards that are out of stock");
  await expect(specialOrders).toBeChecked();
  await specialOrders.uncheck();
  await page.getByRole("button", { name: "Save settings" }).click();

  await expect(page.getByText("Settings saved.")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Display name")).toHaveValue("Bolt Shop Deluxe");
  await expect(page.getByLabel("Hold duration (hours)")).toHaveValue("48");
  await expect(page.getByLabel("Delete archived cards after (days)")).toHaveValue("0");
  await expect(page.getByLabel("Delete activity entries after (days)")).toHaveValue("45");
  await expect(page.getByLabel("Accept special orders for cards that are out of stock")).not.toBeChecked();

  await page.getByTestId("audit-cleanup").click();
  await expect(page.getByTestId("audit-cleanup-result")).toHaveText(/^Removed \d+ old activity entries\.$/);

  // Restore the seeded setting for the special-order test that follows.
  await page.getByLabel("Accept special orders for cards that are out of stock").check();
  await page.getByRole("button", { name: "Save settings" }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
});

test("sets opening hours that customers can see", async ({ page, request }) => {
  const publicHours = async () => (await (await request.get(`${E2E.apiUrl}/v1/shops/${E2E.slug}`)).json()).hours;
  await signIn(page);
  await nav(page, "Settings").click();
  const hours = page.getByTestId("opening-hours");
  const save = page.getByRole("button", { name: "Save settings" });
  const shown = hours.getByLabel("Show opening hours to customers");

  await expect(shown).not.toBeChecked();
  const holdNote = page.getByText("A hold that would end while you are closed");
  await expect(holdNote).toBeHidden();
  await shown.check();
  await expect(holdNote).toBeVisible();
  // Nothing is filled in for the owner, and half a day cannot be saved.
  await expect(save).toBeDisabled();
  await hours.getByLabel("Monday opens at").fill("10:00");
  await hours.getByLabel("Monday closes at").fill("20:00");
  await expect(save).toBeDisabled();
  await hours.getByRole("button", { name: "Use Monday's times for every open day" }).click();
  await hours.getByLabel("Friday closes at").fill("01:00");
  await expect(hours.getByText("Closes after midnight.")).toBeVisible();
  await hours.getByLabel("Saturday", { exact: true }).uncheck();
  await save.click();
  await expect(page.getByText("Settings saved.")).toBeVisible();

  const day = { open: "10:00", close: "20:00" };
  const week = { mon: day, tue: day, wed: day, thu: day, fri: { open: "10:00", close: "01:00" }, sat: null, sun: null };
  expect(await publicHours()).toEqual(week);
  await page.reload();
  await expect(hours.getByLabel("Friday closes at")).toHaveValue("01:00");
  await expect(hours.getByLabel("Sunday", { exact: true })).not.toBeChecked();

  await shown.uncheck();
  await save.click();
  await expect(page.getByText("Settings saved.")).toBeVisible();
  expect(await publicHours()).toBeNull();
});

test("exports the stock template and imports a checked change", async ({ page }) => {
  await signIn(page);
  await nav(page, "Stock").click();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export CSV" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/stock.*\.csv/);

  const csv =
    "card_name,set_code,collector_number,finish,condition,language,quantity,price,currency,is_online\n" +
    "Lightning Bolt,LEB,161,nonfoil,NM,en,7,1250.00,RSD,true\n";

  await page.getByTestId("import-toggle").click();
  await page.getByTestId("import-file").setInputFiles({
    name: "stock.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv, "utf-8"),
  });
  await page.getByTestId("import-check").click();

  const report = page.getByTestId("import-report");
  await expect(report).toContainText("Check only");
  await expect(report).toContainText("1 row: 0 new, 1 updated, 0 unchanged, 0 problems.");
  await expect(page.getByTestId("import-apply")).toBeEnabled();

  await page.getByTestId("import-apply").click();
  await expect(report).toContainText("Import applied.");

  await page.getByTestId("stock-search").fill("Lightning Bolt");
  const table = page.getByTestId("stock-table");
  const row = table.getByRole("row", { name: /Lightning Bolt/ });
  await expect(row).toBeVisible();
  await expect(row.locator("dd").first()).toHaveText("7");
});

test("adds a team member and records it in activity", async ({ page }) => {
  await signIn(page);
  await nav(page, "Team").click();

  await page.getByTestId("member-email").fill("new-staff@example.com");
  await page.getByTestId("member-name").fill("New Staff");
  await page.getByTestId("member-password").fill("long-enough-password");
  await page.getByTestId("member-submit").click();

  await expect(page.getByRole("status")).toContainText("new-staff@example.com");
  await expect(page.getByRole("cell", { name: /New Staff/ })).toBeVisible();

  await nav(page, "Activity").click();
  await expect(page.getByTestId("activity-table")).toContainText("Team member added");
  await expect(page.getByTestId("activity-table")).toContainText("new-staff@example.com");

  await page.getByTestId("activity-filter").selectOption("staff");
  await expect(page.getByTestId("activity-table")).toContainText("Team member added");
  await expect(page.getByTestId("activity-table")).not.toContainText("Stock adjusted");
});

test("quotes a special order and converts it into a reservation", async ({ page, request }) => {
  const before = await publicStock(request);
  const item = before.items.find((entry) => entry.available > 0);
  expect(item).toBeTruthy();

  const created = await request.post(`${E2E.apiUrl}/v1/shops/${E2E.slug}/card-requests`, {
    data: {
      customer: { name: "E2E Requester", email: "requester@example.com", phone: "+381600000001" },
      card_id: item!.card.id,
      quantity: 1,
      target_price_minor: 100000,
      note: "Looking for a clean copy.",
    },
  });
  expect(created.ok()).toBeTruthy();
  const special = (await created.json()) as {
    id: string;
    public_ref: string;
    access_token: string;
  };

  await signIn(page);
  await nav(page, "Special orders").click();

  const row = page.getByTestId(`request-row-${special.public_ref}`);
  await expect(row).toBeVisible();
  await expect(row).toContainText("E2E Requester");

  // On a tablet the table is wider than the screen; its buttons stay in view.
  await page.setViewportSize({ width: 1097, height: 900 });
  await expect(page.getByTestId(`quote-btn-${special.public_ref}`)).toBeInViewport({ ratio: 1 });
  await page.getByTestId(`quote-btn-${special.public_ref}`).click();
  await page.getByTestId("quote-price").fill("1250.00");
  await page.getByTestId("quote-submit").click();

  await expect(row.getByText("Quoted", { exact: true })).toBeVisible();

  const headers = {
    "X-Shop-Slug": E2E.slug,
    "X-Card-Request-Token": special.access_token,
  };
  const quoted = await request.get(`${E2E.apiUrl}/v1/card-requests/${special.id}`, { headers });
  expect(quoted.ok()).toBeTruthy();
  expect((await quoted.json()) as { status: string }).toMatchObject({ status: "QUOTED" });

  const accepted = await request.post(`${E2E.apiUrl}/v1/card-requests/${special.id}/accept`, { headers });
  const failure = accepted.ok() ? "" : `${accepted.status()} ${await accepted.text()}`;
  expect(accepted.ok(), `accept failed: ${failure}`).toBeTruthy();

  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(row.getByText("Accepted", { exact: true })).toBeVisible();

  await page.getByTestId(`convert-btn-${special.public_ref}`).click();
  await page.getByTestId("convert-submit").click();

  await expect(row.getByText("Converted", { exact: true })).toBeVisible();
  await expect(row).toContainText(/Reservation R-/);

  const after = await publicStock(request);
  const updated = after.items.find((entry) => entry.stock_id === item!.stock_id);
  expect(updated?.available).toBe(item!.available - 1);
});

test("shows how many customers are waiting for a sold-out variant", async ({ page, request }) => {
  const stock = await publicStock(request);
  const item = stock.items.find((entry) => entry.card.name === "Black Lotus");
  expect(item).toBeTruthy();

  const subscribed = await request.post(`${E2E.apiUrl}/v1/shops/${E2E.slug}/restock-alerts`, {
    data: {
      email: "waiting@example.com",
      name: "Waiting Customer",
      card_id: item!.card.id,
      finish: "nonfoil",
      condition: "NM",
      language: "en",
    },
  });
  expect(subscribed.ok()).toBeTruthy();

  await signIn(page);
  await nav(page, "Stock").click();
  await page.getByTestId("stock-search").fill("Black Lotus");

  const table = page.getByTestId("stock-table");
  const row = table.getByRole("row", { name: /Black Lotus/ });
  await expect(row).toBeVisible();
  await expect(row.getByTestId("restock-waiting")).toContainText("1 waiting");
});

test("opens the archive confirmation and the archived stock view", async ({ page }) => {
  await signIn(page);
  await nav(page, "Stock").click();

  await page.getByTestId("archive-all").click();
  const panel = page.getByTestId("archive-panel");
  await expect(panel).toContainText("Archive all stock?");
  await expect(page.getByTestId("archive-confirm")).toBeVisible();
  await page.getByTestId("archive-cancel").click();
  await expect(panel).toHaveCount(0);

  await page.getByTestId("stock-tab-archived").click();
  await expect(page.getByTestId("stock-tab-archived")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("archive-all")).toHaveCount(0);
  await expect(page.getByTestId("stock-table")).toBeVisible();

  await page.getByTestId("archive-delete-all").click();
  const deletePanel = page.getByTestId("archive-delete-panel");
  await expect(deletePanel).toContainText("Delete the whole archive?");
  await page.getByTestId("archive-delete-cancel").click();
  await expect(deletePanel).toHaveCount(0);
});

test("saved default filters can be cleared and always match something", async ({ page }) => {
  await signIn(page);
  await nav(page, "Settings").click();
  await page.locator("#pref-res-status").selectOption("REQUESTED");
  await page.locator("#pref-req-status").selectOption("REQUESTED");
  await page.locator("#pref-activity").selectOption("stock");

  for (const name of ["Reservations", "Special orders"]) {
    await nav(page, name).click();
    await expect(page.getByRole("tab", { name: "Requested" })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("tab", { name: "All" }).click();
    await expect(page.getByRole("tab", { name: "All" })).toHaveAttribute("aria-selected", "true");
  }
  await nav(page, "Activity").click();
  await expect(page.getByTestId("activity-filter")).toHaveValue("stock");
});

test("adds one card from the catalog", async ({ page }) => {
  await signIn(page);
  await nav(page, "Stock").click();
  await page.getByTestId("add-card-toggle").click();
  const panel = page.getByTestId("add-card-panel");
  await panel.getByLabel("Find a card").fill("Lightning Bolt");
  await panel.getByTestId("add-card-result").first().click();
  await panel.getByLabel("Finish").selectOption("etched");
  await panel.getByLabel("Quantity").fill("3");
  await expect(panel.getByRole("button", { name: "Add to stock" })).toBeDisabled();
  await panel.getByLabel(/^Price/).fill("12.50");
  await panel.getByRole("button", { name: "Add to stock" }).click();
  await expect(page.getByTestId("add-card-notice")).toHaveText("Added 3 × Lightning Bolt.");

  const row = page.getByTestId("stock-table").getByRole("row", { name: /Lightning Bolt.*etched/ });
  await expect(row).toContainText("12.50");
});

async function apiHeaders(request: APIRequestContext) {
  const login = await request.post(`${E2E.apiUrl}/v1/staff/auth/login`, {
    data: { tenant_slug: E2E.slug, email: E2E.email, password: E2E.password },
  });
  return { Authorization: `Bearer ${((await login.json()) as { access_token: string }).access_token}` };
}

test("a recount is refused when a sale happened meanwhile", async ({ page, request }) => {
  const headers = await apiHeaders(request);
  await signIn(page);
  await nav(page, "Stock").click();
  await page.getByTestId("stock-search").fill("Black Lotus");
  const table = page.getByTestId("stock-table");
  await expect(table.getByRole("row")).toHaveCount(2);
  await table.getByRole("button", { name: "Manage" }).click();
  const count = page.locator(".row-editor").getByLabel("On hand");
  const before = Number(await count.inputValue());
  await count.fill(String(before + 5));

  const list = await request.get(`${E2E.apiUrl}/v1/staff/stock?query=Black%20Lotus`, { headers });
  const { items } = (await list.json()) as { items: Array<{ stock_id: string }> };
  const sold = await request.post(`${E2E.apiUrl}/v1/staff/stock/${items[0]!.stock_id}/sell`, {
    headers,
    data: { quantity: 1 },
  });
  expect(sold.ok()).toBeTruthy();

  const save = page.locator(".row-editor").getByRole("button", { name: "Save" }).first();
  await save.click();
  await expect(page.locator(".row-editor").getByText(/The count changed/)).toBeVisible();
  await expect(count).toHaveValue(String(before - 1));
  await count.fill(String(before));
  await save.click();
  await expect(page.locator(".row-editor").getByText("On-hand count saved.")).toBeVisible();
});

// Keep this one last: it fills the shop with rows.
test("a long stock list loads page by page", async ({ page, request }) => {
  const headers = await apiHeaders(request);
  const cards = await request.get(`${E2E.apiUrl}/v1/staff/cards?query=Lightning`, { headers });
  const [card] = (await cards.json()) as Array<{ id: string }>;
  for (let index = 0; index < 105; index += 1) {
    const language = `x${String.fromCharCode(97 + Math.floor(index / 26), 97 + (index % 26))}`;
    const created = await request.post(`${E2E.apiUrl}/v1/staff/stock`, {
      headers,
      data: { card_id: card!.id, language, quantity: 1, price_minor: 100 },
    });
    expect(created.ok()).toBeTruthy();
  }
  await signIn(page);
  await nav(page, "Stock").click();
  await expect(page.getByText("100+ cards")).toBeVisible();
  await page.getByTestId("load-more").click();
  await expect(page.getByTestId("load-more")).toHaveCount(0);
  expect(await page.getByTestId("stock-table").getByRole("button", { name: "Manage" }).count()).toBeGreaterThan(104);
});

test("every page fits a phone screen and shows where you are", async ({ page }) => {
  await signIn(page);
  await page.setViewportSize({ width: 360, height: 740 });
  for (const name of ["Dashboard", "Stock", "Reservations", "Special orders", "Team", "Activity", "Settings"]) {
    const link = nav(page, name);
    await link.click();
    await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
    await expect(link).toBeInViewport({ ratio: 1 });
    await page.waitForLoadState("networkidle");
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, name).toBe(360);
    const menu = await page.locator(".sidebar").boundingBox();
    expect(menu!.height, name).toBeLessThan(110);
  }
});
