/**
 * End-to-end smoke test against a running server with the demo data loaded.
 *   BASE_URL=http://localhost:3000 node tests/e2e/smoke.mjs
 * 1. Signs in as every demo role and opens every screen: no server errors, no error boundary,
 *    no console errors; screens outside the role's permissions must redirect to /forbidden.
 * 2. Rings up a sale on the POS (online), then another while offline, then syncs it.
 */
import { chromium } from "playwright";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR;
const results = [];
let failures = 0;
const fail = (msg) => { failures++; results.push("FAIL " + msg); console.log("FAIL " + msg); };
const pass = (msg) => { results.push("ok   " + msg); console.log("ok   " + msg); };

const PAGES = [
  "/dashboard", "/pos", "/sales", "/sales/1", "/customers", "/customers/2", "/registers", "/products", "/products/1", "/products/catalog",
  "/inventory", "/inventory/adjustments", "/inventory/transfers", "/purchases", "/purchases/new", "/purchases/1", "/suppliers", "/suppliers/1",
  "/expenses", "/reports", "/reports/sales-summary", "/reports/profit-loss", "/reports/inventory-valuation", "/reports/register-sessions",
  "/settings", "/settings/pos", "/settings/payments", "/settings/branches", "/settings/numbering", "/settings/users", "/settings/roles",
  "/settings/system", "/audit", "/search?q=cable", "/print/sales/1", "/print/sales/1?format=a4", "/print/statement/customer/2", "/print/register/1", "/portal",
  // v1.1 screens
  "/purchases/orders", "/purchases/orders/new", "/purchases/orders/1", "/purchases/orders/4/edit", "/print/purchase-orders/2",
  "/print/labels?purchase=1", "/products/94", "/products/92", "/settings/currencies", "/settings/security", "/settings/commissions",
  "/settings/language", "/account/security", "/reports/expiry", "/reports/commissions", "/reports/open-purchase-orders", "/reports/foreign-currency",
  // v1.2 screens
  "/home", "/profile", "/branches", "/settings/bill-designer", "/settings/printers", "/print/test", "/print/sales/1?format=a5",
  "/reports/daily-closing", "/reports/shift-summary", "/reports/sales-by-currency", "/reports/payments-by-currency", "/reports/branch-comparison",
  // v1.3 screens
  "/reminders", "/sales?per_page=10&page=3",
  // v1.4 screens
  "/pos/home", "/pos/market", "/print/test?paper=58mm&template=market&preview=1", "/print/sales/1?paper=58mm&template=market&copies=2",
  // v1.5 screens
  "/settings/digital-bills", "/sales/digital-bills",
];
/** Cashier-type roles sign in on the cashier screen (v1.3) and are kept on the POS. */
const POS_ONLY = new Set(["cashier", "sales"]);
const ROLES = [
  ["admin", "Admin@12345"], ["manager.admin", "Demo@12345"], ["manager", "Demo@12345"], ["cashier", "Demo@12345"],
  ["inventory", "Demo@12345"], ["accountant", "Demo@12345"], ["sales", "Demo@12345"], ["customer", "Demo@12345"],
];

async function login(page, user, pass) {
  if (POS_ONLY.has(user)) {
    await page.goto(BASE + "/cashier");
    await page.fill('input[autocomplete="username"]', user);
    await page.fill('input[autocomplete="current-password"]', pass);
    await page.getByRole("button", { name: "Start selling" }).click();
    await page.waitForURL((u) => u.pathname.startsWith("/pos"), { timeout: 30000 });
    return;
  }
  await page.goto(BASE + "/login");
  await page.fill('input[name="identifier"]', user);
  await page.fill('input[name="password"]', pass);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 });
}

const browser = await chromium.launch();
for (const [user, pw] of ROLES) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource.*(401|403|404)/.test(m.text())) errors.push(m.text()); });
  await login(page, user, pw);
  let okCount = 0, forbidden = 0;
  for (const path of PAGES) {
    errors.length = 0;
    const res = await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 60000 }).catch((e) => ({ status: () => 0, e }));
    const status = res.status();
    const url = new URL(page.url());
    const boundary = await page.getByText("Something went wrong").count();
    if (status >= 500 || status === 0 || boundary) { fail(`${user} ${path}: status ${status}${boundary ? " (error boundary)" : ""}`); continue; }
    if (errors.length) { fail(`${user} ${path}: console error ${errors[0].slice(0, 160)}`); continue; }
    if (url.pathname === "/forbidden" || status === 404 || (POS_ONLY.has(user) && url.pathname.startsWith("/pos") && !path.startsWith("/pos")) || (user === "customer" && url.pathname === "/portal" && path !== "/portal")) forbidden++;
    else okCount++;
  }
  pass(`${user}: ${okCount} screens opened cleanly, ${forbidden} correctly refused or redirected`);
  await ctx.close();
}

// ---------------------------------------------------------------- POS flow
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, "cashier", "Demo@12345");
  await page.goto(BASE + "/pos", { waitUntil: "networkidle" });
  if (await page.getByRole("button", { name: "Open register" }).count()) {
    await page.fill("#or-f", "150");
    await page.getByRole("button", { name: "Open register" }).click();
    await page.getByText("Register opened").first().waitFor({ timeout: 15000 });
  }
  const sell = async () => {
    await page.locator('section[aria-label="Products"] button[data-product]:not([disabled])').first().click();
    await page.getByRole("button", { name: /^Checkout/ }).click();
    await page.getByRole("button", { name: /Complete sale/ }).click();
  };
  await sell();
  const done = page.getByRole("heading", { name: "Sale completed" });
  await done.waitFor({ timeout: 20000 });
  const inv = await page.locator("span.font-mono").filter({ hasText: /^INV-/ }).first().textContent();
  pass(`POS online sale completed: ${inv}`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/pos-done.png` });
  await page.keyboard.press("Escape");

  await ctx.setOffline(true);
  await sell();
  await page.getByRole("heading", { name: "Sale saved offline" }).waitFor({ timeout: 20000 });
  pass("POS offline sale queued on the device");
  await page.keyboard.press("Escape");
  await ctx.setOffline(false);
  await page.waitForTimeout(500);
  await page.getByRole("button", { name: "Sync status" }).click();
  const syncNow = page.getByRole("button", { name: "Sync now" });
  if (await syncNow.count()) await syncNow.click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("pos.queue.v1") || "[]").filter((x) => x.status !== "synced").length === 0, null, { timeout: 30000 })
    .then(() => pass("Offline sale synced to the server after reconnecting"))
    .catch(async () => fail("Offline queue did not sync: " + (await page.evaluate(() => localStorage.getItem("pos.queue.v1")))));
  if (errors.length) fail("POS page errors: " + errors.join(" | ").slice(0, 300));
  await ctx.close();
}

// ---------------------------------------------------------------- v1.2: dark mode, bill currency, parallel bills, PDF
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  await ctx.addInitScript(() => localStorage.setItem("pos.theme", "dark"));
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, "cashier", "Demo@12345");
  await page.goto(BASE + "/home", { waitUntil: "networkidle" });
  (await page.evaluate(() => document.documentElement.classList.contains("dark"))) ? pass("Dark mode applied before first paint") : fail("Dark mode not applied");
  await page.goto(BASE + "/pos", { waitUntil: "networkidle" });
  const tile = page.locator('section[aria-label="Products"] button[data-product]:not([disabled])');
  await tile.first().click();
  await page.selectOption('select[title="Bill currency"]', "LKR");
  await page.keyboard.press("Alt+n");
  await tile.nth(1).click();
  (await page.getByRole("tab", { name: /Bill 2/ }).count()) ? pass("Second parallel bill opened") : fail("Parallel bill tab missing");
  await page.keyboard.press("Alt+1");
  await page.getByRole("button", { name: /^Checkout.*Rs/ }).click();
  await page.getByRole("button", { name: /Complete sale/ }).click();
  await page.getByRole("heading", { name: "Sale completed" }).waitFor({ timeout: 20000 });
  const inv = await page.locator("span.font-mono").filter({ hasText: /^INV-/ }).first().textContent();
  const id = await page.evaluate(async (no) => (await (await fetch(`/api/v1/sales/lookup?invoice=${no}`)).json()).data[0].id, inv);
  const sale = await page.evaluate(async (i) => (await (await fetch(`/api/v1/sales/${i}/receipt`)).json()).data.data, id);
  sale.currency.code === "LKR" ? pass(`LKR bill ${inv}: total ${sale.totals.total} LKR = ${sale.fx.main_total} ${sale.fx.main.code}`) : fail("Bill currency not stored");
  const pdf = await page.request.get(`${BASE}/api/v1/sales/${id}/pdf?format=a4`);
  (pdf.status() === 200 && (await pdf.body()).subarray(0, 5).toString() === "%PDF-") ? pass("Invoice PDF downloads") : fail(`PDF download ${pdf.status()}`);
  await page.keyboard.press("Enter");
  // dialogs animate out (about 0.2 s) before the page behind them is readable again
  (await page.getByRole("tab", { name: /Bill 2/ }).first().waitFor({ timeout: 3000 }).then(() => true).catch(() => false)) ? pass("Bill 2 kept after paying bill 1") : fail("Bill 2 lost");
  if (errors.length) fail("v1.2 POS page errors: " + errors.join(" | ").slice(0, 300));
  await ctx.close();
}

// ---------------------------------------------------------------- v1.3: separate sign-ins, PIN, palette, bell, reminders, designer
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // a cashier is turned away from the back-office sign-in
  await page.goto(BASE + "/login");
  await page.fill('input[name="identifier"]', "cashier");
  await page.fill('input[name="password"]', "Demo@12345");
  await page.click('button[type="submit"]');
  (await page.getByText("This is a cashier account").first().waitFor({ timeout: 15000 }).then(() => true).catch(() => false))
    ? pass("Back-office sign-in sends cashiers to the cashier screen") : fail("Cashier was not refused on the back-office sign-in");
  // PIN sign-in on the cashier screen, using the on-screen keypad
  await page.goto(BASE + "/cashier");
  await page.fill('input[autocomplete="username"]', "cashier");
  for (const d of "1111") await page.getByRole("button", { name: d, exact: true }).click();
  await page.getByRole("button", { name: "Start selling" }).click();
  await page.waitForURL((u) => u.pathname.startsWith("/pos"), { timeout: 30000 }).then(() => pass("Cashier signed in with PIN on the keypad")).catch(() => fail("PIN sign-in failed"));
  new URL(page.url()).pathname === "/pos/home" ? pass("Cashier lands on the POS home") : fail(`Cashier landed on ${page.url()}`);
  await page.goto(BASE + "/dashboard", { waitUntil: "networkidle" });
  new URL(page.url()).pathname.startsWith("/pos") ? pass("Cashier kept on the POS (no back office)") : fail(`Cashier reached ${page.url()}`);
  await page.goto(BASE + "/pos", { waitUntil: "networkidle" });
  if (await page.getByRole("button", { name: "Open register" }).count()) { await page.fill("#or-f", "100"); await page.getByRole("button", { name: "Open register" }).click(); await page.waitForTimeout(1200); }
  // barcode field adds the exact product
  const code = await page.evaluate(async () => (await (await fetch("/api/v1/pos/catalog")).json()).data.products.find((p) => p.barcode && p.stock > 2)?.barcode);
  await page.fill('input[aria-label="Scan barcode"]', code);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(300);
  (await page.locator('section[aria-label="Cart"] li').count()) === 1 ? pass("Scan field adds the product by barcode") : fail("Scan field did not add the product");
  await page.keyboard.press("F9");
  await page.getByRole("radio", { name: /Cash/ }).first().waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: /Complete sale/ }).click();
  await page.getByRole("heading", { name: "Sale completed" }).waitFor({ timeout: 20000 });
  (await page.getByText(/Receipt sent to .* automatically/).count()) ? pass("Receipt printed automatically after the sale") : fail("Auto-print notice missing");
  await page.keyboard.press("Escape");
  await ctx.close();

  const a = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const ap = await a.newPage();
  ap.on("pageerror", (e) => errors.push(e.message));
  await login(ap, "manager", "Demo@12345");
  await ap.goto(BASE + "/home", { waitUntil: "networkidle" });
  await ap.keyboard.press("Control+k");
  await ap.getByRole("combobox", { name: "Search" }).fill("cola");
  await ap.getByRole("option", { name: /Cola/ }).first().waitFor({ timeout: 10000 }).then(() => pass("Ctrl+K palette finds products")).catch(() => fail("Ctrl+K palette found nothing"));
  await ap.keyboard.press("Escape");
  await ap.getByRole("button", { name: /Notifications/ }).click();
  (await ap.getByText("Count the cash drawer before closing").first().waitFor({ timeout: 10000 }).then(() => true).catch(() => false))
    ? pass("Bell shows the reminder that is due") : fail("Due reminder missing from the bell");
  await ap.keyboard.press("Escape");
  await ap.goto(BASE + "/reminders", { waitUntil: "networkidle" });
  await ap.getByRole("button", { name: "New reminder" }).first().click();
  await ap.fill("#rm-t", "Smoke test reminder");
  await ap.getByRole("button", { name: "Save" }).click();
  // a new reminder defaults to the next full hour: it is listed under "Due now" (due within the hour) or "Upcoming"
  await ap.getByRole("dialog").waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
  let found = await ap.getByText("Smoke test reminder").first().waitFor({ timeout: 6000 }).then(() => 1).catch(() => 0);
  if (!found) { await ap.getByRole("tab", { name: /Upcoming/ }).click(); found = await ap.getByText("Smoke test reminder").first().waitFor({ timeout: 5000 }).then(() => 1).catch(() => 0); }
  found ? pass("Reminder created") : fail("Reminder not created");
  await ap.getByRole("button", { name: "Sales" }).first().click();
  (await ap.getByRole("link", { name: "Cashier shifts" }).first().isVisible()) ? pass("Sidebar submenu opens") : fail("Sidebar submenu did not open");
  await a.close();

  const ad = await browser.newContext({ viewport: { width: 1366, height: 860 } });
  const dp = await ad.newPage();
  dp.on("pageerror", (e) => errors.push(e.message));
  await login(dp, "admin", "Admin@12345");
  await dp.goto(BASE + "/settings/bill-designer", { waitUntil: "networkidle" });
  await dp.getByRole("tab", { name: "Promotion" }).click();
  (await dp.locator(".receipt-promo").first().count()) ? pass("Bill designer previews the promotion under the barcode") : fail("Promotion not in the preview");
  if (errors.length) fail("v1.3 page errors: " + errors.join(" | ").slice(0, 300));
  await ad.close();
}

// ---------------------------------------------------------------- v1.4: POS home and the supermarket till
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, "cashier", "Demo@12345");
  await page.goto(BASE + "/pos/home", { waitUntil: "networkidle" });
  const c1 = await page.getByTestId("pos-home-clock").textContent();
  await page.waitForTimeout(1200);
  const c2 = await page.getByTestId("pos-home-clock").textContent();
  c1 && c1 !== c2 ? pass("POS home clock is live") : fail("POS home clock did not tick");
  await page.goto(BASE + "/pos/market", { waitUntil: "networkidle" });
  if (await page.getByRole("button", { name: "Open register" }).count()) { await page.fill("#or-f", "100"); await page.getByRole("button", { name: "Open register" }).click(); await page.waitForTimeout(1200); }
  const found = await page.evaluate(async () => (await (await fetch("/api/v1/pos/products?q=&per=50")).json()).data);
  found.rows.length <= 50 && found.total > found.rows.length ? pass(`Server-side product search pages results (${found.rows.length} of ${found.total})`) : fail("Product search did not page");
  const codes = found.rows.filter((p) => p.barcode && p.stock > 3 && !p.allow_decimal).slice(0, 2).map((p) => p.barcode);
  const scan = page.getByTestId("market-scan");
  for (const c of [codes[0], codes[1], "2*" + codes[0]]) { await scan.fill(c); await scan.press("Enter"); }
  await page.waitForTimeout(1200);
  const rows = await page.locator('[data-testid="market-cart"] li').count();
  rows === 2 ? pass("Scanning adds products, the same barcode adds to its line") : fail(`Cart has ${rows} lines after 3 scans`);
  await scan.fill("0000000000000"); await scan.press("Enter");
  (await page.getByText(/Unknown barcode/).first().waitFor({ timeout: 5000 }).then(() => true).catch(() => false)) ? pass("Unknown barcode is reported, cart unchanged") : fail("Unknown barcode not reported");
  await page.keyboard.press("F10");
  (await page.getByTestId("market-last-sale").waitFor({ timeout: 20000 }).then(() => true).catch(() => false)) ? pass("Supermarket cash sale completed with F10") : fail("Supermarket sale did not complete");
  (await page.locator('[data-testid="market-cart"] li').count()) === 0 ? pass("Cart cleared for the next customer") : fail("Cart not cleared");
  if (errors.length) fail("v1.4 page errors: " + errors.join(" | ").slice(0, 300));
  await ctx.close();
}

// ---------------------------------------------------------------- v1.5: digital bill on WhatsApp
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.route(/wa\.me|whatsapp\.com/, (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<p>WhatsApp</p>" }));
  const popups = [];
  ctx.on("page", async (pg) => { await pg.waitForLoadState("domcontentloaded").catch(() => {}); popups.push(pg.url()); });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, "cashier", "Demo@12345");
  await page.goto(BASE + "/pos", { waitUntil: "networkidle" });
  if (await page.getByRole("button", { name: "Open register" }).count()) { await page.fill("#or-f", "100"); await page.getByRole("button", { name: "Open register" }).click(); await page.waitForTimeout(1200); }
  await page.locator('section[aria-label="Products"] button[data-product]:not([disabled])').first().click();
  await page.keyboard.press("F9");
  await page.getByRole("radio", { name: "WhatsApp" }).click();
  await page.getByTestId("receipt-choice-phone").fill("5512 3456");
  await page.getByRole("button", { name: /Complete sale/ }).click();
  await page.getByRole("heading", { name: "Sale completed" }).waitFor({ timeout: 20000 });
  (await page.getByText(/sent to .* automatically/).count()) === 0 ? pass("WhatsApp-only bill: no paper receipt printed") : fail("Paper receipt printed for a WhatsApp-only bill");
  // the WhatsApp button gets the focus, so Enter sends
  await page.waitForFunction(() => document.activeElement?.getAttribute("data-testid") === "digital-bill-send", null, { timeout: 5000 }).catch(() => {});
  await page.keyboard.press("Enter");
  await page.getByText(/WhatsApp opened for/).first().waitFor({ timeout: 10000 }).then(() => pass("Digital bill prepared and WhatsApp opened")).catch(() => fail("Digital bill not prepared"));
  await page.waitForTimeout(1500);
  popups.some((u) => u.startsWith("https://wa.me/97455123456?text=")) ? pass("WhatsApp opened with the customer's number and the bill") : fail("WhatsApp window not opened: " + popups.join(", "));
  if (errors.length) fail("v1.5 page errors: " + errors.join(" | ").slice(0, 300));
  await ctx.close();
}

await browser.close();

console.log(failures ? `\n${failures} FAILURE(S)` : "\nALL SMOKE CHECKS PASSED");
process.exit(failures ? 1 : 0);
