import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { E2E } from "./constants";

function nav(page: Page, name: string) {
  // "Today" also says how many people wait: "Today, 2 people to help".
  return page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: new RegExp(`^${name}(,|$)`) });
}

function topic(page: Page, name: string) {
  return page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: new RegExp(`^${name}`) });
}

function onToday(page: Page) {
  return expect(page.getByRole("heading", { name: "Your shop today" })).toBeVisible();
}

function toast(page: Page) {
  return page.getByTestId("toast");
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByTestId("login-slug").fill(E2E.slug);
  await page.getByTestId("login-email").fill(E2E.email);
  await page.getByTestId("login-password").fill(E2E.password);
  await page.getByTestId("login-submit").click();
  await onToday(page);
}

async function signOut(page: Page) {
  await nav(page, "Settings").click();
  await page.getByRole("button", { name: "Sign out" }).click();
}

/** Opens Stock and waits until the search shows only cards with this name. */
async function findInStock(page: Page, name: string) {
  await nav(page, "Stock").click();
  await page.getByTestId("stock-search").fill(name);
  const rows = page.getByTestId("stock-row");
  await expect(rows.filter({ hasNotText: name })).toHaveCount(0);
  await expect(rows.first()).toBeVisible();
  return rows;
}

type PublicItem = { stock_id: string; available: number; card: { id: string; name: string } };

async function publicStock(request: APIRequestContext): Promise<PublicItem[]> {
  const response = await request.get(`${E2E.apiUrl}/v1/shops/${E2E.slug}/stock?limit=50`);
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { items: PublicItem[] }).items;
}

async function available(request: APIRequestContext, stockId: string) {
  return (await publicStock(request)).find((item) => item.stock_id === stockId)?.available ?? 0;
}

async function apiHeaders(request: APIRequestContext) {
  const login = await request.post(`${E2E.apiUrl}/v1/staff/auth/login`, {
    data: { tenant_slug: E2E.slug, email: E2E.email, password: E2E.password },
  });
  return { Authorization: `Bearer ${((await login.json()) as { access_token: string }).access_token}` };
}

async function reserve(
  request: APIRequestContext,
  name: string,
  items: { stock_id: string; quantity: number }[],
  email = "e2e@example.com",
) {
  const created = await request.post(`${E2E.apiUrl}/v1/shops/${E2E.slug}/reservations`, {
    data: {
      customer: { name, email, phone: "+381600000000" },
      note: "Pickup on Saturday",
      items,
    },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  return (await created.json()) as { id: string; public_ref: string; access_token: string };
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
  await onToday(page);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/to help|caught up/);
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
  await page.getByTestId("signup-name").fill("Čarobnjak Šabac");
  await expect(page.getByTestId("signup-slug")).toHaveValue("carobnjak-sabac");
  await page.getByTestId("signup-name").fill("New Shop");
  // Typed key by key, a hyphen stays.
  await page.getByTestId("signup-slug").fill("");
  await page.getByTestId("signup-slug").pressSequentially("my-shop");
  await expect(page.getByTestId("signup-slug")).toHaveValue("my-shop");
  await expect(page.getByText("Customers see this email on your shop page.")).toBeVisible();
  await page.getByTestId("signup-slug").fill(slug);
  await page.getByTestId("signup-display-name").fill("New Owner");
  await page.getByTestId("signup-email").fill("owner@example.com");
  await page.getByTestId("signup-request-code").click();

  await expect(page.getByTestId("signup-notice")).toContainText("We sent a verification code to");
  await page.getByTestId("signup-code").fill(debugCode(await page.getByTestId("signup-debug-code").textContent()));
  await page.getByTestId("signup-new-password").fill("new-shop-password-123");
  await page.getByTestId("signup-confirm-password").fill("new-shop-password-123");
  await page.getByTestId("signup-submit").click();

  await onToday(page);
  await expect(page.getByRole("heading", { name: "You’re all caught up" })).toBeVisible();
  await nav(page, "Stock").click();
  await expect(page.getByText("Add a card or import a list to start selling.")).toBeVisible();
  // The old address of the team page still works.
  await page.goto("/team");
  await expect(page.getByTestId("team-member")).toContainText("owner@example.com");

  await signOut(page);
  await page.getByTestId("login-forgot").click();
  await page.getByTestId("reset-slug").fill(slug);
  await page.getByTestId("reset-email").fill("owner@example.com");
  await page.getByTestId("reset-request-code").click();
  await expect(page.getByTestId("reset-notice")).toContainText("We sent a reset code to");
  await page.getByTestId("reset-code").fill(debugCode(await page.getByTestId("reset-debug-code").textContent()));
  await page.getByTestId("reset-new-password").fill("reset-shop-password-456");
  await page.getByTestId("reset-confirm-password").fill("reset-shop-password-456");
  await page.getByTestId("reset-submit").click();
  await onToday(page);

  await signOut(page);
  await page.getByTestId("login-slug").fill(slug);
  await page.getByTestId("login-email").fill("owner@example.com");
  await page.getByTestId("login-password").fill("reset-shop-password-456");
  await page.getByTestId("login-submit").click();
  await onToday(page);
});

test("changes a count, a price and what the app shows, and records a sale", async ({ page, request }) => {
  const target = (await publicStock(request)).find((item) => item.card.name === "Lightning Bolt")!;
  await signIn(page);
  const rows = await findInStock(page, "Lightning Bolt");

  // A burst of presses is saved once.
  const more = rows.first().getByRole("button", { name: "One more, Copies of Lightning Bolt" });
  await more.click();
  await more.click();
  await expect(toast(page)).toContainText("Lightning Bolt:");
  expect(await available(request, target.stock_id)).toBe(target.available + 2);

  const panel = page.getByTestId("stock-panel");
  await panel.getByRole("button", { name: "Record a sale" }).click();
  await panel.getByRole("button", { name: "One more, Copies sold" }).click();
  await panel.getByRole("button", { name: "Sold 2" }).click();
  await expect(toast(page)).toHaveText("Sale saved.");
  expect(await available(request, target.stock_id)).toBe(target.available);

  const price = panel.getByLabel("Price");
  const before = await price.inputValue();
  await price.fill("777.50");
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(toast(page)).toHaveText("Price saved.");
  await expect(rows.first()).toContainText("777.50");
  await price.fill(before);
  await panel.getByRole("button", { name: "Save" }).click();
  await expect(rows.first()).not.toContainText("777.50");

  const shown = panel.getByLabel("Shown in the app");
  await shown.click();
  await expect(rows.first()).toContainText("Not in the app");
  expect(await available(request, target.stock_id)).toBe(0);
  await shown.click();
  await expect(rows.first()).not.toContainText("Not in the app");

  await page.getByTestId("stock-confirm").click();
  await expect(toast(page)).toHaveText("Lightning Bolt is counted.");

  await nav(page, "Today").click();
  await expect(page.getByTestId("sold-today")).not.toHaveText("Nothing yet");
});

test("takes a hold from the request to the counter", async ({ page, request }) => {
  const [first, second] = (await publicStock(request)).filter((entry) => entry.available > 0);
  const hold = await reserve(request, "Ena Customer", [
    { stock_id: first!.stock_id, quantity: 1 },
    { stock_id: second!.stock_id, quantity: 1 },
  ]);

  await signIn(page);
  await expect(page.getByTestId("unread-dot")).toBeVisible();
  await page.getByRole("link", { name: /^Notifications, \d+ unread$/ }).click();
  await expect(page.getByTestId("notification-list")).toContainText(`New hold ${hold.public_ref}`);
  await page.getByRole("button", { name: "Mark all as read" }).click();
  await expect(page.getByText("You have read everything.")).toBeVisible();
  await page.getByTestId("notification-list").getByRole("link", { name: `New hold ${hold.public_ref}` }).click();
  await expect(page.getByTestId("hold-ref")).toHaveText(hold.public_ref);

  await nav(page, "Today").click();
  await page.getByRole("list", { name: "People to help" }).getByRole("button", { name: /Ena Customer/ }).click();
  const panel = page.getByTestId("hold-panel");
  await expect(panel).toContainText("Wants 2 cards. Which ones do you have?");
  await expect(panel).toContainText("Pickup on Saturday");
  await expect(panel.getByRole("link", { name: "Email" })).toHaveAttribute("href", /e2e@example\.com/);

  // The answer needs a look at every card; one of the two is not there.
  const confirm = page.getByTestId("hold-confirm");
  await expect(confirm).toBeDisabled();
  await panel.getByRole("group", { name: first!.card.name }).getByRole("button", { name: "Found" }).click();
  await expect(panel).toContainText("1 left to check");
  await expect(confirm).toBeDisabled();
  await panel.getByRole("group", { name: second!.card.name }).getByRole("button", { name: "Missing" }).click();
  await expect(page.getByTestId("missing-hint")).toBeVisible();
  await expect(confirm).toHaveText("Confirm 1 card");
  await confirm.click();

  await expect(panel).toContainText("Put 1 card aside.");
  await expect(panel).toContainText("Held until");
  expect(await available(request, second!.stock_id)).toBe(second!.available);
  await panel.getByRole("button", { name: "Ready to collect" }).click();
  await expect(panel).toContainText("1 card is ready to collect.");
  await expect(
    page.getByRole("list", { name: "Ready to collect" }).getByRole("button", { name: /Ena Customer/ }),
  ).toBeVisible();

  // At the counter the customer shows the code.
  await page.getByTestId("pickup-code").fill(hold.public_ref.toLowerCase());
  await page.getByTestId("pickup-code").press("Enter");
  await expect(page.getByTestId("hold-ref")).toHaveText(hold.public_ref);
  await panel.getByRole("button", { name: "Paid and collected" }).click();
  await expect(panel).toContainText("Paid and collected.");
  await expect(panel).toContainText("1 taken off");
  expect(await available(request, first!.stock_id)).toBe(first!.available - 1);
});

test("hands over some cards, keeps the rest, and cancels with a reason", async ({ page, request }) => {
  const item = (await publicStock(request)).find((entry) => entry.available >= 3)!;
  const hold = await reserve(request, "Iva Customer", [{ stock_id: item.stock_id, quantity: 3 }]);

  await signIn(page);
  await nav(page, "Holds").click();
  await page.getByRole("button", { name: "Waiting for you", exact: true }).click();
  await page.getByTestId("holds-list").getByRole("button", { name: /Iva Customer/ }).click();
  const panel = page.getByTestId("hold-panel");
  await panel.getByRole("button", { name: "Found" }).click();
  await page.getByTestId("hold-confirm").click();
  await expect(panel).toContainText("Put 3 cards aside.");

  await panel.getByRole("button", { name: "Change the cards" }).click();
  await panel.getByRole("button", { name: `One less, Copies of ${item.card.name}` }).click();
  await panel.getByLabel("Keep the rest on hold for another day").check();
  await panel.getByRole("button", { name: "Paid and collected" }).click();
  await expect(panel).toContainText("Put 1 card aside.");
  await expect(panel).toContainText("2 collected");

  await panel.getByRole("button", { name: "Cancel hold" }).click();
  await expect(panel.getByRole("button", { name: "Cancel hold" })).toBeDisabled();
  await panel.getByLabel("Reason").selectOption({ label: "They cannot pick it up" });
  await panel.getByRole("button", { name: "Cancel hold" }).click();
  await expect(panel).toContainText("They cannot pick it up");
  await expect(page.getByTestId("hold-ref")).toHaveText(hold.public_ref);
  expect(await available(request, item.stock_id)).toBe(item.available - 2);
});

test("says how likely a customer is to cancel", async ({ page, request }) => {
  const email = "sava@example.com";
  const item = (await publicStock(request)).find((entry) => entry.available > 1)!;
  const ask = () => reserve(request, "Sava Customer", [{ stock_id: item.stock_id, quantity: 1 }], email);
  const cancel = async (hold: { id: string; access_token: string }) => {
    const cancelled = await request.post(`${E2E.apiUrl}/v1/reservations/${hold.id}/cancel`, {
      headers: { "X-Shop-Slug": E2E.slug, "X-Reservation-Token": hold.access_token },
      data: { reason: "CHANGED_MIND" },
    });
    expect(cancelled.ok(), await cancelled.text()).toBeTruthy();
  };

  // Without an account anybody could have typed this email.
  const open = await ask();
  for (let index = 0; index < 3; index += 1) await cancel(await ask());
  await signIn(page);
  await page.getByRole("button", { name: /Sava Customer/ }).click();
  const risk = page.getByTestId("cancel-risk");
  await expect(risk).toContainText("Not known yet");
  await expect(risk).toContainText("Sava has no account");

  // Signing in proves the email, and the earlier holds count.
  const asked = await request.post(`${E2E.apiUrl}/v1/auth/otp/request`, { data: { email } });
  const { debug_code: code } = (await asked.json()) as { debug_code: string };
  const verified = await request.post(`${E2E.apiUrl}/v1/auth/otp/verify`, { data: { email, code } });
  expect(verified.ok(), await verified.text()).toBeTruthy();
  await page.reload();
  await expect(risk).toContainText("High");
  await expect(risk).toContainText("collected 0 of 3 finished holds. Cancelled: 3.");
  await expect(risk).toContainText("Only your team sees this.");
  await cancel(open);
});

test("enlarges a card picture under the mouse and on a click", async ({ page }) => {
  // The seeded cards have no pictures.
  const picture = (color: string) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="63" height="88"><rect width="63" height="88" fill="${color}"/></svg>`)}`;
  await page.route(/\/v1\/staff\/stock\?/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { items: { card: object }[] };
    for (const item of body.items) {
      Object.assign(item.card, { image_small: picture("teal"), image_normal: picture("navy") });
    }
    await route.fulfill({ response, json: body });
  });
  await signIn(page);
  await page.goto("/stock");
  const row = page.getByTestId("stock-row").nth(1);
  const small = row.locator(".thumb");
  const peek = page.getByTestId("picture-peek");
  const zoom = page.getByTestId("picture-zoom");

  await small.hover();
  await expect(peek.locator("img")).toHaveAttribute("src", picture("navy"));
  await expect(peek).toBeInViewport({ ratio: 1 });
  await page.mouse.move(2, 2);
  await expect(peek).toHaveCount(0);

  // A click on the picture enlarges it and does not open the card.
  const address = page.url();
  await small.click();
  await expect(zoom.locator("img")).toHaveAttribute("src", picture("navy"));
  await expect(peek).toHaveCount(0);
  expect(page.url()).toBe(address);
  await zoom.getByRole("button", { name: "Close" }).click();
  await expect(zoom).toHaveCount(0);

  // The opened card's picture works from the keyboard too.
  // Until the click takes effect, the panel still shows the first card.
  await row.getByRole("button").first().locator("strong").click();
  await expect(row).toHaveAttribute("data-current", "true");
  const large = page.getByTestId("stock-panel").getByRole("button", { name: /^Enlarge the picture of / });
  await large.focus();
  await page.keyboard.press("Enter");
  await expect(zoom).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(zoom).toHaveCount(0);
  await expect(large).toBeFocused();
});

test("saves shop settings", async ({ page }) => {
  const saved = page.getByTestId("settings-saved");
  await signIn(page);
  await nav(page, "Settings").click();

  await topic(page, "Shop page").click();
  await page.getByLabel("Shop name").fill("Bolt Shop Deluxe");
  await page.getByTestId("settings-shop").getByRole("button", { name: "Save" }).click();
  await expect(saved).toHaveText(/\S/);
  await expect(page.getByRole("banner")).toContainText("Bolt Shop Deluxe");

  await topic(page, "Holds and orders").click();
  await page.getByLabel("Hours to collect").fill("48");
  await page.getByLabel("Take special orders").uncheck();
  await page.getByTestId("settings-holds").getByRole("button", { name: "Save" }).click();
  await expect(saved).toHaveText(/\S/);

  await topic(page, "Prices and archive").click();
  await page.getByLabel("Delete archived cards after, in days").fill("30");
  await page.getByTestId("settings-prices").getByRole("button", { name: "Save" }).click();
  await expect(saved).toHaveText(/\S/);

  await topic(page, "Activity").click();
  await page.getByLabel("Keep activity for, in days").fill("45");
  await page.getByTestId("settings-activity").getByRole("button", { name: "Save" }).click();
  await expect(saved).toHaveText(/\S/);
  await page.getByTestId("audit-cleanup").click();
  await expect(page.getByTestId("audit-cleanup-result")).toHaveText(/\S/);

  // Each page saves only its own part, so nothing above was overwritten.
  await page.reload();
  await expect(page.getByLabel("Keep activity for, in days")).toHaveValue("45");
  await topic(page, "Prices and archive").click();
  await expect(page.getByLabel("Delete archived cards after, in days")).toHaveValue("30");
  await page.getByLabel("Delete archived cards after, in days").fill("0");
  await page.getByTestId("settings-prices").getByRole("button", { name: "Save" }).click();
  await expect(saved).toHaveText(/\S/);
  await topic(page, "Shop page").click();
  await expect(page.getByLabel("Shop name")).toHaveValue("Bolt Shop Deluxe");
  await topic(page, "Holds and orders").click();
  await expect(page.getByLabel("Hours to collect")).toHaveValue("48");
  await expect(page.getByLabel("Take special orders")).not.toBeChecked();
  // The special-order test that follows needs them.
  await page.getByLabel("Take special orders").check();
  await page.getByTestId("settings-holds").getByRole("button", { name: "Save" }).click();
  await expect(saved).toHaveText(/\S/);
});

test("asks before it changes the shop's currency", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings?topic=currency");
  const form = page.getByTestId("settings-currency");
  const currency = page.getByLabel("Shop currency");
  const change = form.getByRole("button", { name: "Change currency" });
  await expect(currency).toHaveValue("RSD");
  await expect(change).toBeDisabled();

  await currency.selectOption("USD");
  await change.click();
  await page.getByRole("button", { name: "Keep RSD" }).click();
  await expect(currency).toHaveValue("RSD");

  // Answered here: the real change asks an outside service for today's rate.
  let sent: unknown;
  await page.route("**/v1/staff/settings", async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    sent = route.request().postDataJSON();
    const { authorization = "" } = route.request().headers();
    const shop = await (await page.request.get(route.request().url(), { headers: { authorization } })).json();
    await route.fulfill({ json: { ...shop, currency: "USD" } });
  });
  await currency.selectOption("USD");
  await change.click();
  await page.getByTestId("currency-confirm-yes").click();
  await expect(page.getByTestId("settings-saved")).toContainText("USD");
  expect(sent).toEqual({ currency: "USD" });
});

test("prints the shop code", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings?topic=code");
  const qr = page.getByTestId("shop-qr-panel");
  await expect(qr).toContainText("/shop/bolt-shop");
  await expect(qr.locator("canvas")).toBeVisible();
  const [picture] = await Promise.all([
    page.waitForEvent("download"),
    qr.getByRole("button", { name: "Download picture" }).click(),
  ]);
  expect(picture.suggestedFilename()).toBe("bolt-shop-cardtracker-qr.png");
});

test("asks for opening hours until they are set, and shows them to customers", async ({ page, request }) => {
  const publicHours = async () => (await (await request.get(`${E2E.apiUrl}/v1/shops/${E2E.slug}`)).json()).hours;
  const saved = page.getByTestId("settings-saved");
  const reminder = page.getByTestId("hours-reminder");
  await signIn(page);
  expect(await publicHours()).toBeNull();
  await expect(reminder).toContainText("customers see your shop as open 24/7");
  await nav(page, "Stock").click();
  await expect(reminder).toBeVisible();
  await reminder.getByRole("link", { name: "Set hours" }).click();
  await expect(reminder).toBeHidden();
  const hours = page.getByTestId("opening-hours");
  const preview = page.getByTestId("hours-preview");
  const save = hours.getByRole("button", { name: "Save hours" });
  const always = hours.getByLabel("Open 24/7");

  await expect(always).not.toBeChecked();
  // Nothing is filled in for the owner, and half a day cannot be saved.
  await expect(save).toBeDisabled();
  await hours.getByLabel("Monday opens at").fill("10:00");
  await hours.getByLabel("Monday closes at").fill("20:00");
  await expect(save).toBeDisabled();
  await hours.getByRole("button", { name: "Copy Monday to all open days" }).click();
  await hours.getByLabel("Friday closes at").fill("01:00");
  await hours.getByLabel("Saturday", { exact: true }).uncheck();
  await hours.getByLabel("Sunday", { exact: true }).uncheck();
  await expect(preview).toContainText("Closed");
  await save.click();
  await expect(saved).toHaveText(/\S/);

  const day = { open: "10:00", close: "20:00" };
  const week = { mon: day, tue: day, wed: day, thu: day, fri: { open: "10:00", close: "01:00" }, sat: null, sun: null };
  expect(await publicHours()).toEqual(week);
  await page.reload();
  await expect(hours.getByLabel("Friday closes at")).toHaveValue("01:00");
  await expect(hours.getByLabel("Sunday", { exact: true })).not.toBeChecked();

  await nav(page, "Stock").click();
  await expect(page.getByTestId("stock-more")).toBeVisible();
  await expect(reminder).toBeHidden();

  await nav(page, "Settings").click();
  await topic(page, "Opening hours").click();
  await always.check();
  await expect(preview).toContainText("Open 24/7");
  await save.click();
  await expect(saved).toHaveText(/\S/);
  expect((await publicHours()).sun).toEqual({ open: "00:00", close: "24:00" });
});

test("exports the stock list and imports a checked change", async ({ page }) => {
  await signIn(page);
  await nav(page, "Stock").click();

  await page.getByTestId("stock-more").click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export a list" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("stock.csv");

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
  await expect(report).toContainText("Checked, nothing is saved yet");
  await expect(report.getByRole("listitem").filter({ hasText: "Changed" })).toContainText("1");
  // The check names the card and both counts, so a list that is out of date shows.
  await expect(page.getByTestId("import-counts")).toContainText(/Lightning Bolt.*\d+ → 7/);
  await page.getByTestId("import-apply").click();
  await expect(report).toContainText("The list is imported");
  // The file is used up, so the same list cannot be imported twice by accident.
  await expect(page.getByTestId("import-check")).toBeDisabled();

  const rows = await findInStock(page, "Lightning Bolt");
  await expect(rows.first().getByRole("textbox", { name: "Copies of Lightning Bolt" })).toHaveValue("7");
});

test("adds a team member and records it in activity", async ({ page, request }) => {
  const [item] = await publicStock(request);
  const headers = await apiHeaders(request);
  const counted = await request.post(`${E2E.apiUrl}/v1/staff/stock/${item!.stock_id}/confirm`, { headers });
  expect(counted.ok()).toBeTruthy();

  await signIn(page);
  await nav(page, "Settings").click();
  await topic(page, "Team").click();
  await page.getByTestId("member-add").click();
  await page.getByTestId("member-name").fill("New Staff");
  await page.getByTestId("member-email").fill("new-staff@example.com");
  await page.getByTestId("member-password").fill("long-enough-password");
  await page.getByTestId("member-submit").click();
  await expect(page.getByTestId("team-member").filter({ hasText: "New Staff" })).toContainText("new-staff@example.com");

  await page.goto("/activity");
  const list = page.getByTestId("activity-list");
  await expect(list).toContainText("Person added");
  await expect(list).toContainText("new-staff@example.com");
  await expect(list).toContainText("Card counted");

  await page.getByRole("group", { name: "Which activity" }).getByRole("button", { name: "Team" }).click();
  await expect(list).not.toContainText("Card counted");
  await expect(list).toContainText("Person added");
});

test("prices a special order and puts it on hold", async ({ page, request }) => {
  const item = (await publicStock(request)).find((entry) => entry.available > 0)!;
  const created = await request.post(`${E2E.apiUrl}/v1/shops/${E2E.slug}/card-requests`, {
    data: {
      customer: { name: "Rada Requester", email: "requester@example.com", phone: "+381600000001" },
      card_id: item.card.id,
      quantity: 1,
      target_price_minor: 100000,
      note: "Looking for a clean copy.",
    },
  });
  expect(created.ok()).toBeTruthy();
  const special = (await created.json()) as { id: string; public_ref: string; access_token: string };

  await signIn(page);
  await nav(page, "Special orders").click();
  const row = page.getByTestId(`order-${special.public_ref}`);
  await expect(row).toContainText("Rada Requester");
  await expect(row).toContainText("Needs a price");
  await row.click();
  const panel = page.getByTestId("order-panel");
  await expect(panel).toContainText("Looking for a clean copy.");
  // The customer's own limit is a starting point.
  await expect(page.getByTestId("quote-price")).toHaveValue("1000");
  await page.getByTestId("quote-price").fill("1250.00");
  await page.getByTestId("quote-submit").click();
  await expect(row).toContainText("Price sent");
  await expect(panel).toContainText("1,250 for each");

  const headers = { "X-Shop-Slug": E2E.slug, "X-Card-Request-Token": special.access_token };
  const quoted = await request.get(`${E2E.apiUrl}/v1/card-requests/${special.id}`, { headers });
  expect((await quoted.json()) as { status: string }).toMatchObject({ status: "QUOTED" });
  const accepted = await request.post(`${E2E.apiUrl}/v1/card-requests/${special.id}/accept`, { headers });
  expect(accepted.ok(), await accepted.text()).toBeTruthy();

  await page.reload();
  await nav(page, "Today").click();
  await page.getByRole("button", { name: /Rada Requester.*Accepted your price/ }).click();
  await page.getByTestId("convert-submit").click();
  await expect(page.getByTestId("hold-panel")).toContainText("Rada Requester");
  expect(await available(request, item.stock_id)).toBe(item.available - 1);

  await nav(page, "Special orders").click();
  await page.getByRole("button", { name: "Finished", exact: true }).click();
  await expect(row).toContainText("Put on hold");
});

test("puts an order for a typed card name on hold with a card from the stock", async ({ page, request }) => {
  const staff = await apiHeaders(request);
  const listed = await request.get(`${E2E.apiUrl}/v1/staff/stock?limit=50`, { headers: staff });
  const { items } = (await listed.json()) as {
    items: { available: number; finish: string; condition: string; language: string; card: { name: string } }[];
  };
  // A later test sells a Black Lotus, so leave those free.
  const item = items.find((entry) => entry.available > 0 && entry.card.name !== "Black Lotus")!;
  const created = await request.post(`${E2E.apiUrl}/v1/shops/${E2E.slug}/card-requests`, {
    data: {
      customer: { name: "Tara Typed", email: "typed@example.com", phone: "+381600000002" },
      requested_name: "A card nobody knows",
      finish: item.finish,
      condition: item.condition,
      language: item.language,
    },
  });
  const order = (await created.json()) as { id: string; public_ref: string; access_token: string };
  const url = `${E2E.apiUrl}/v1`;
  await request.post(`${url}/staff/card-requests/${order.id}/quote`, {
    headers: staff,
    data: { quote_price_minor: 1000 },
  });
  const accepted = await request.post(`${url}/card-requests/${order.id}/accept`, {
    headers: { "X-Shop-Slug": E2E.slug, "X-Card-Request-Token": order.access_token },
  });
  expect(accepted.ok(), await accepted.text()).toBeTruthy();

  await signIn(page);
  await nav(page, "Special orders").click();
  await page.getByTestId(`order-${order.public_ref}`).click();
  await expect(page.getByTestId("convert-submit")).toBeDisabled();
  await expect(page.getByText("Nothing free in your stock matches")).toBeVisible();
  await page.getByLabel("Tara typed this card’s name").fill(item.card.name);
  await page.getByTestId("order-stock-result").first().click();
  await expect(page.getByTestId("order-picked")).toContainText(item.card.name);
  await page.getByTestId("convert-submit").click();
  await page.getByRole("button", { name: "Finished", exact: true }).click();
  await expect(page.getByTestId(`order-${order.public_ref}`)).toContainText("Put on hold");
});

test("keeps a typed price when prices follow Scryfall", async ({ page, request }) => {
  const headers = await apiHeaders(request);
  const follow = (enabled: boolean) =>
    request.patch(`${E2E.apiUrl}/v1/staff/settings`, { headers, data: { scryfall_pricing_enabled: enabled } });
  const item = (await publicStock(request)).find((entry) => entry.available > 0)!;
  const on = await follow(true);
  expect(on.ok(), await on.text()).toBeTruthy();
  try {
    await signIn(page);
    await (await findInStock(page, item.card.name)).first().click();
    const panel = page.getByTestId("stock-panel");
    const keep = panel.getByRole("checkbox", { name: "Keep my price" });
    await expect(keep).not.toBeChecked();
    await panel.getByLabel("Price", { exact: true }).fill("4321");
    await panel.getByRole("button", { name: "Save", exact: true }).click();
    await expect(toast(page)).toContainText("It stays until you change it");
    await expect(keep).toBeChecked();
    await keep.click();
    await expect(toast(page)).toContainText("follows Scryfall again");
  } finally {
    await follow(false);
  }
});

test("shows how many customers are waiting for a sold-out variant", async ({ page, request }) => {
  const item = (await publicStock(request)).find((entry) => entry.card.name === "Black Lotus")!;
  const subscribed = await request.post(`${E2E.apiUrl}/v1/shops/${E2E.slug}/restock-alerts`, {
    data: {
      email: "waiting@example.com",
      name: "Waiting Customer",
      card_id: item.card.id,
      finish: "nonfoil",
      condition: "NM",
      language: "en",
    },
  });
  expect(subscribed.ok()).toBeTruthy();

  await signIn(page);
  await findInStock(page, "Black Lotus");
  await expect(page.getByTestId("restock-waiting")).toHaveText("1 person is waiting for more");
});

test("adds a card from the catalog, archives it, brings it back and deletes it", async ({ page }) => {
  await signIn(page);
  await nav(page, "Stock").click();
  await page.getByTestId("add-card-toggle").click();
  const panel = page.getByTestId("add-card-panel");
  await panel.getByLabel("Which card?").fill("Lightning Bolt");
  await panel.getByTestId("add-card-result").first().click();
  await panel.getByLabel("Finish").selectOption("etched");
  await panel.getByRole("textbox", { name: "Copies" }).fill("3");
  await expect(panel.getByRole("button", { name: "Add to stock" })).toBeDisabled();
  await panel.getByLabel("Price for one copy").fill("12.50");
  await panel.getByRole("button", { name: "Add to stock" }).click();
  await expect(toast(page)).toHaveText("Added 3 copies of Lightning Bolt.");

  const rows = await findInStock(page, "Lightning Bolt");
  const etched = rows.filter({ hasText: "etched" });
  await expect(etched).toContainText("12.50");
  await etched.getByRole("button", { name: /etched/ }).click();
  await expect(page.getByTestId("stock-copies")).toHaveValue("3");
  await page.getByTestId("stock-archive").click();
  await expect(toast(page)).toHaveText("Lightning Bolt is in the archive.");
  await expect(etched).toHaveCount(0);

  const views = page.getByRole("group", { name: "Which cards" });
  await views.getByRole("button", { name: "Archive" }).click();
  await etched.getByRole("button").click();
  await page.getByTestId("stock-restore").click();
  await expect(toast(page)).toHaveText("Lightning Bolt is back in stock.");
  await expect(etched).toHaveCount(0);
  await views.getByRole("button", { name: "All cards" }).click();
  await etched.getByRole("button", { name: /etched/ }).click();
  await expect(page.getByTestId("stock-copies")).toHaveValue("3");

  await page.getByTestId("stock-archive").click();
  await expect(etched).toHaveCount(0);
  await views.getByRole("button", { name: "Archive" }).click();
  await etched.getByRole("button").click();
  await page.getByTestId("stock-delete").click();
  await expect(page.getByTestId("archived-panel")).toContainText("It can’t be undone.");
  await page.getByTestId("stock-delete-yes").click();
  await expect(toast(page)).toHaveText("Lightning Bolt is deleted.");
  await expect(etched).toHaveCount(0);
});

test("asks before archiving everything or emptying the archive", async ({ page }) => {
  await signIn(page);
  await nav(page, "Stock").click();
  await page.getByTestId("stock-more").click();
  await page.getByTestId("archive-all").click();
  const panel = page.getByTestId("archive-panel");
  await expect(panel).toContainText("Archive all cards?");
  await expect(page.getByTestId("archive-panel-yes")).toBeVisible();
  await panel.getByRole("button", { name: "Keep them" }).click();
  await expect(panel).toHaveCount(0);

  const archive = page.getByRole("group", { name: "Which cards" }).getByRole("button", { name: "Archive" });
  await archive.click();
  await expect(archive).toHaveAttribute("aria-pressed", "true");
  await page.getByTestId("stock-more").click();
  await expect(page.getByTestId("archive-all")).toHaveCount(0);
  await page.getByTestId("archive-delete-all").click();
  const deletePanel = page.getByTestId("archive-delete-panel");
  await expect(deletePanel).toContainText("Delete everything in the archive?");
  await deletePanel.getByRole("button", { name: "Keep the archive" }).click();
  await expect(deletePanel).toHaveCount(0);
});

test("remembers the choices for this device", async ({ page }) => {
  await signIn(page);
  await page.goto("/settings?topic=device");
  await page.getByLabel("Colours").selectOption("dark");
  await page.getByLabel("Open Stock with only the cards shown in the app").check();
  await page.reload();
  await expect(page.getByLabel("Colours")).toHaveValue("dark");
  await nav(page, "Stock").click();
  await expect(page.getByRole("button", { name: "Shown in the app", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("a recount is refused when a sale happened meanwhile", async ({ page, request }) => {
  const headers = await apiHeaders(request);
  await signIn(page);
  await findInStock(page, "Black Lotus");
  const count = page.getByTestId("stock-copies");
  const before = Number(await count.inputValue());

  const list = await request.get(`${E2E.apiUrl}/v1/staff/stock?query=Black%20Lotus`, { headers });
  const { items } = (await list.json()) as { items: Array<{ stock_id: string }> };
  const sold = await request.post(`${E2E.apiUrl}/v1/staff/stock/${items[0]!.stock_id}/sell`, {
    headers,
    data: { quantity: 1 },
  });
  expect(sold.ok()).toBeTruthy();

  await count.fill(String(before + 5));
  await count.press("Enter");
  await expect(toast(page)).toContainText("The count changed");
  await expect(count).toHaveValue(String(before - 1));
  await count.fill(String(before));
  await count.press("Enter");
  await expect(toast(page)).toContainText(`Black Lotus: ${before}`);
});

// Keep this one near the end: it fills the shop with rows.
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
  await page.getByTestId("load-more").click();
  await expect(page.getByTestId("load-more")).toHaveCount(0);
  expect(await page.getByTestId("stock-row").count()).toBeGreaterThan(104);
});

test("every page fits a phone, and an opened item leads back to its list", async ({ page, request }) => {
  const item = (await publicStock(request)).find((entry) => entry.available > 0)!;
  await reserve(request, "Pavle Phone", [{ stock_id: item.stock_id, quantity: 1 }]);
  await signIn(page);
  await page.setViewportSize({ width: 360, height: 740 });
  const fits = async (name: string) => {
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBe(360);
  };

  for (const [name, title] of [
    ["Today", /to help|caught up/],
    ["Holds", "Holds"],
    ["Special orders", "Special orders"],
    ["Stock", "Stock"],
    ["Settings", "Settings"],
  ] as const) {
    const link = nav(page, name);
    await link.click();
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expect(link).toBeInViewport({ ratio: 1 });
    await expect(link).toHaveAttribute("aria-current", "page");
    await fits(name);
  }

  for (const name of ["shop", "hours", "holds", "currency", "prices", "code", "team", "activity", "device"]) {
    await page.goto(`/settings?topic=${name}`);
    await expect(page.getByRole("heading", { level: 2 }).first()).toBeVisible();
    await fits(name);
  }
  await page.getByRole("button", { name: "Back to Settings" }).click();
  await expect(topic(page, "Shop page")).toBeVisible();

  await nav(page, "Today").click();
  await page.getByRole("button", { name: /Pavle Phone/ }).click();
  await expect(page.getByTestId("hold-confirm")).toBeInViewport({ ratio: 1 });
  await fits("a hold");
  await page.getByRole("button", { name: "Back to Today" }).click();
  await expect(page.getByRole("button", { name: /Pavle Phone/ })).toBeVisible();

  await nav(page, "Stock").click();
  await page.getByTestId("stock-row").first().locator("button").first().click();
  await expect(page.getByTestId("stock-panel")).toBeVisible();
  await fits("a card");
});

test("an owner's own new password keeps this device signed in", async ({ page }) => {
  const next = "another-long-password";
  await signIn(page);
  const change = async (password: string) => {
    await nav(page, "Settings").click();
    await topic(page, "Team").click();
    const me = page.getByTestId("team-member").filter({ hasText: "(you)" });
    await me.getByRole("button", { name: "New password" }).click();
    await me.locator("input").fill(password);
    await me.getByRole("button", { name: "Save password" }).click();
    await expect(page.getByText(/is saved\.$/)).toBeVisible();
    await nav(page, "Stock").click();
    await expect(page.getByTestId("stock-list")).toBeVisible();
    await expect(page.getByTestId("login-password")).toHaveCount(0);
  };
  await change(next);
  await page.reload();
  await expect(page.getByTestId("stock-list")).toBeVisible();
  // The other tests sign in with the usual password.
  await change(E2E.password);
});
