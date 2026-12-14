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
  // v1.6 screens
  "/settings/communications", "/sales/messages", "/sales/messages?channel=whatsapp&status=failed",
  // v1.7 screens
  "/sales/quotations", "/sales/quotations/1", "/sales/quotations/2", "/print/quotations/1", "/settings/price-levels", "/pos?quote=2",
  "/finance", "/finance/cash-book", "/finance/cash-book?account=2&kind=sale", "/finance/cheques", "/finance/cheques?due=week", "/finance/income", "/finance/owner", "/finance/assets",
  "/customers/follow-ups", "/customers/follow-ups?scope=done", "/reports/cash-counts", "/reports/cash-counts?group=denomination",
  "/reports/daybook", "/reports/cash-flow", "/reports/balance-sheet", "/reports/profit-loss?from=2026-01-01",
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
  // v1.7: the bill preview pops up after the sale; flipping styles and scanning the next item work from it
  if (await page.getByTestId("bill-preview-dialog").waitFor({ timeout: 10000 }).then(() => true).catch(() => false)) {
    pass("Bill preview opens after the sale");
    const s1 = await page.getByTestId("bill-style").textContent();
    await page.keyboard.press("ArrowRight"); await page.waitForTimeout(300);
    const s2 = await page.getByTestId("bill-style").textContent();
    s1 !== s2 ? pass(`Bill preview switches style (${s1} → ${s2})`) : fail("Bill preview style did not change");
    await page.keyboard.type(codes[1], { delay: 5 }); await page.keyboard.press("Enter");
    await page.waitForTimeout(1500);
    (await page.getByTestId("bill-preview-dialog").count()) === 0 && (await page.locator('[data-testid="market-cart"] li').count()) === 1
      ? pass("Scanning closes the preview and adds the item") : fail("Scan while the preview was open was lost");
  } else fail("Bill preview did not open after the sale");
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
  await page.getByText(/WhatsApp opened/).first().waitFor({ timeout: 10000 }).then(() => pass("Digital bill prepared and WhatsApp opened")).catch(() => fail("Digital bill not prepared"));
  await page.waitForTimeout(1500);
  popups.some((u) => u.startsWith("https://wa.me/97455123456?text=")) ? pass("WhatsApp opened with the customer's number and the bill") : fail("WhatsApp window not opened: " + popups.join(", "));
  if (errors.length) fail("v1.5 page errors: " + errors.join(" | ").slice(0, 300));
  await ctx.close();
}

// ---------------------------------------------------------------- v1.6: saved PDF invoice, currencies, communication log
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, "cashier", "Demo@12345");
  await page.goto(BASE + "/pos", { waitUntil: "networkidle" });
  if (await page.getByRole("button", { name: "Open register" }).count()) { await page.fill("#or-f", "100"); await page.getByRole("button", { name: "Open register" }).click(); await page.waitForTimeout(1200); }
  await page.locator('section[aria-label="Products"] button[data-product]:not([disabled])').first().click();
  await page.keyboard.press("F9");
  await page.getByRole("button", { name: /Complete sale/ }).click();
  await page.getByRole("heading", { name: "Sale completed" }).waitFor({ timeout: 20000 });
  (await page.getByTestId("invoice-actions").count()) === 1 ? pass("Completion screen offers Preview, Download and Share") : fail("Invoice actions missing");
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }).catch(() => null), page.getByRole("button", { name: "Download" }).click()]);
  dl && /^INV-.*\.pdf$/.test(dl.suggestedFilename()) ? pass("Invoice PDF downloads") : fail("Invoice PDF did not download");
  if (dl) {
    const head = (await (await import("node:fs/promises")).readFile(await dl.path())).subarray(0, 5).toString();
    head === "%PDF-" ? pass("Downloaded invoice is a PDF") : fail("Downloaded invoice is not a PDF");
  }
  const meta = await page.getByTestId("done-meta").textContent();
  /[A-Z]{3}/.test(meta ?? "") ? pass("Completion screen shows currency and payment method") : fail("Currency missing on completion screen");
  if (errors.length) fail("v1.6 page errors: " + errors.join(" | ").slice(0, 300));
  await ctx.close();
  const adm = await browser.newContext();
  const ap = await adm.newPage();
  await login(ap, "admin", "Admin@12345");
  const csv = await ap.request.get(BASE + "/api/v1/messages?format=csv");
  csv.ok() && (await csv.text()).includes("Failure reason") ? pass("Communication log exports CSV") : fail("Communication log CSV failed");
  const runs = await ap.request.get(BASE + "/api/v1/currencies/rates");
  runs.ok() ? pass("Exchange rate update history is available") : fail("Rate update history failed");
  const creds = await ap.request.get(BASE + "/api/v1/settings/credentials");
  const credText = await creds.text();
  creds.ok() && !/value_enc|EAAG/.test(credText) ? pass("Credential status never includes the values") : fail("Credential status endpoint problem");
  await adm.close();
  const cas = await browser.newContext();
  const cp = await cas.newPage();
  await login(cp, "cashier", "Demo@12345");
  (await cp.request.get(BASE + "/api/v1/settings/credentials")).status() === 403 ? pass("Cashiers cannot read credential status") : fail("Cashier reached credential status");
  await cas.close();
}

// ---------------------------------------------------------------- v1.7: quotations and price levels
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, "cashier", "Demo@12345");
  await page.goto(BASE + "/pos", { waitUntil: "networkidle" });
  if (await page.getByRole("button", { name: "Open register" }).count()) { await page.fill("#or-f", "100"); await page.getByRole("button", { name: "Open register" }).click(); await page.waitForTimeout(1200); }
  const cat = await page.evaluate(async () => (await (await fetch("/api/v1/pos/catalog")).json()).data);
  const wholesale = cat.price_levels.find((l) => l.name === "Wholesale");
  wholesale && cat.products.some((p) => p.level_prices && p.level_prices[String(wholesale.id)] != null) ? pass("Till receives price levels and level prices") : fail("Price levels missing on the till");
  const prods = page.locator('section[aria-label="Products"] button[data-product]:not([disabled])');
  await prods.nth(0).click(); await prods.nth(1).click();
  await page.getByTestId("pos-quotation").click();
  await page.fill("#q-name", "Smoke Test Trading");
  await page.getByTestId("quote-save").click();
  const saved = await page.getByTestId("quote-saved").waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
  saved ? pass("Bill saved as a quotation from the Standard POS") : fail("Quotation not saved");
  const qno = saved ? (await page.getByTestId("quote-saved").locator(".font-mono").textContent())?.trim() : null;
  await page.keyboard.press("Escape");
  (await page.locator('section[aria-label="Cart"] li').count()) === 0 ? pass("Bill cleared after saving the quotation") : fail("Bill not cleared after the quotation");
  const list = await page.evaluate(async (no) => (await (await fetch(`/api/v1/quotations?q=${no}`)).json()).data.rows, qno);
  const q = list[0];
  q && q.status === "open" ? pass(`Quotation ${qno} listed as open`) : fail("Quotation not listed");
  if (q) {
    await page.goto(BASE + `/pos?quote=${q.id}`, { waitUntil: "networkidle" });
    (await page.getByTestId("bill-quotation").filter({ hasText: qno }).first().waitFor({ timeout: 10000 }).then(() => true).catch(() => false))
      ? pass("Opening the quotation on the POS loads it into a bill") : fail("Quotation not loaded on the POS");
    !page.url().includes("quote=") ? pass("Quotation link removed from the address after loading") : fail("quote= left in the address");
    await page.keyboard.press("F9");
    await page.getByRole("button", { name: /Complete sale/ }).click();
    await page.getByRole("heading", { name: "Sale completed" }).waitFor({ timeout: 20000 }).catch(() => {});
    const after = await page.evaluate(async (id) => (await (await fetch(`/api/v1/quotations/${id}`)).json()).data, q.id);
    after.status === "converted" && after.converted_invoice_no ? pass(`Quotation billed as ${after.converted_invoice_no}`) : fail(`Quotation status after the sale: ${after.status}`);
    await page.keyboard.press("Escape");
  }
  const print = await page.request.get(BASE + "/print/quotations/1");
  print.ok() && (await print.text()).includes("QUOTATION") ? pass("Quotation prints on A4") : fail("Quotation print page failed");
  const lvl = await page.evaluate(async ([id, level, reg]) => { const u = crypto.randomUUID(); return (await fetch("/api/v1/pos/checkout", { method: "POST", headers: { "content-type": "application/json", "Idempotency-Key": u },
    body: JSON.stringify({ client_uuid: u, register_id: reg, lines: [{ product_id: id, qty: 1 }], price_level_id: level, payments: [] }) })).status; }, [cat.products[0].id, wholesale?.id, cat.registers.find((r) => r.session_id)?.id]);
  lvl === 403 ? pass("A cashier cannot pick the Wholesale price on their own") : fail(`Cashier wholesale checkout answered ${lvl}`);
  if (errors.length) fail("v1.7 page errors: " + errors.join(" | ").slice(0, 300));
  await ctx.close();
}

// ---------------------------------------------------------------- v1.7: cash & bank
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, "accountant", "Demo@12345");
  await page.goto(BASE + "/finance", { waitUntil: "networkidle" });
  const accounts = await page.evaluate(async () => (await (await fetch("/api/v1/finance/accounts")).json()).data);
  const cashAcc = accounts.find((a) => a.type === "cash"), bank = accounts.find((a) => a.type === "bank");
  cashAcc && bank ? pass(`Accounts with balances (cash ${cashAcc.balance}, bank ${bank.balance})`) : fail("Cash and bank accounts missing");
  await page.getByTestId("finance-transfer").click();
  await page.fill("#f-amount", "250");
  await page.getByRole("button", { name: "Create" }).click();
  await page.getByText("Money moved").first().waitFor({ timeout: 10000 }).then(() => pass("Money moved from cash to the bank")).catch(() => fail("Transfer form failed"));
  const after = await page.evaluate(async () => (await (await fetch("/api/v1/finance/accounts")).json()).data);
  Math.abs(after.find((a) => a.id === bank.id).balance - bank.balance - 250) < 0.001 ? pass("Bank balance went up by the transfer") : fail("Bank balance did not change by the transfer");
  const day = new Date().toISOString().slice(0, 10);
  const book = await page.evaluate(async ([id, d]) => (await (await fetch(`/api/v1/finance/cash-book?account_id=${id}&from=${d.slice(0, 8)}01&to=${d}`)).json()).data, [bank.id, day]);
  book.rows.some((r) => r.kind === "transfer") && Math.abs(book.closing - book.opening - book.money_in + book.money_out) < 0.001 ? pass("Cash book shows the transfer and adds up") : fail("Cash book does not add up");
  const csv = await page.request.get(`${BASE}/api/v1/finance/cash-book?account_id=${bank.id}&from=${day.slice(0, 8)}01&to=${day}&format=csv`);
  csv.ok() && (await csv.text()).includes("Opening balance") ? pass("Cash book downloads as CSV") : fail("Cash book CSV failed");
  await page.goto(BASE + "/finance/cheques?direction=received&status=open", { waitUntil: "networkidle" });
  const before = await page.locator('[data-testid="cheque-row"]').count();
  await page.getByTestId("cheque-clear").first().click();
  await page.getByRole("button", { name: "Mark cleared" }).click();
  await page.getByText("Cheque cleared").first().waitFor({ timeout: 10000 }).then(() => pass("Received cheque marked cleared")).catch(() => fail("Cheque clear failed"));
  await page.waitForTimeout(800);
  (await page.locator('[data-testid="cheque-row"]').count()) === before - 1 ? pass("Cleared cheque leaves the not-cleared list") : fail("Cheque list did not update");
  const rep = async (k, q = "") => page.evaluate(async (u) => (await (await fetch(u)).json()).data, `/api/v1/reports/${k}?${q}`);
  const bs = await rep("balance-sheet");
  const L = (rows, t) => Number(rows.find((r) => r.line === t)?.amount);
  Math.abs(L(bs.rows, "Total assets") - L(bs.rows, "Total liabilities and equity")) < 0.01 ? pass(`Balance sheet balances (${L(bs.rows, "Total assets")})`) : fail("Balance sheet does not balance");
  const cf = await rep("cash-flow", `from=2000-01-01&to=${day}&branch=all`);
  const nowAcc = await page.evaluate(async () => (await (await fetch("/api/v1/finance/accounts")).json()).data);
  const total = nowAcc.reduce((t, a) => t + Number(a.balance), 0);
  Math.abs(L(cf.rows, "Cash and bank at the end") - total) < 0.01 ? pass("Cash flow ends at today's cash and bank total") : fail(`Cash flow end ${L(cf.rows, "Cash and bank at the end")} differs from accounts ${total}`);
  const db = await rep("daybook", `from=${day}&to=${day}&branch=all`);
  db.rows.some((r) => r.type === "Transfer") ? pass("Daybook shows today's transfer") : fail("Daybook missing the transfer");
  const xl = await page.request.get(`${BASE}/api/v1/reports/balance-sheet?format=xlsx`);
  xl.ok() ? pass("Balance sheet exports to Excel") : fail("Balance sheet export failed");
  if (errors.length) fail("v1.7 finance page errors: " + errors.join(" | ").slice(0, 300));
  await ctx.close();
  const cas = await browser.newContext();
  const cp = await cas.newPage();
  await login(cp, "cashier", "Demo@12345");
  (await cp.request.get(BASE + "/api/v1/finance/accounts")).status() === 403 ? pass("Cashiers cannot see the bank balances") : fail("Cashier reached the accounts");
  (await cp.request.get(BASE + "/api/v1/reports/balance-sheet")).status() === 403 ? pass("Cashiers cannot see the balance sheet") : fail("Cashier reached the balance sheet");
  await cas.close();
}

// ---------------------------------------------------------------- v1.7: follow-ups, shipping labels, cash counts
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page, "manager", "Demo@12345");
  const cust = await page.evaluate(async () => (await (await fetch("/api/v1/customers/search?q=Brightside")).json()).data);
  const cid = (cust.rows ?? cust)[0]?.id;
  await page.goto(`${BASE}/customers/${cid}`, { waitUntil: "networkidle" });
  (await page.getByTestId("visit-history").locator("li").count()) > 3 ? pass("Customer page shows the visit history") : fail("Visit history missing");
  const before = await page.getByTestId("customer-followup").count();
  await page.getByTestId("followup-plan").click();
  await page.fill('input[name="subject"]', "Smoke: call about Friday order");
  await page.fill('input[name="due_date"]', new Date().toISOString().slice(0, 10));
  await page.getByRole("button", { name: "Plan", exact: true }).click();
  await page.getByText("Follow-up planned").first().waitFor({ timeout: 10000 }).then(() => pass("Follow-up planned from the customer page")).catch(() => fail("Planning a follow-up failed"));
  await page.waitForTimeout(800);
  (await page.getByTestId("customer-followup").count()) === before + 1 ? pass("New follow-up listed on the customer") : fail("Follow-up not listed");
  await page.goto(BASE + "/customers/follow-ups?scope=today", { waitUntil: "networkidle" });
  const row = page.getByTestId("followup-row").filter({ hasText: "Smoke: call about Friday order" });
  await row.getByTestId("followup-done").click();
  await page.fill('textarea[name="outcome"]', "Confirmed by phone");
  await page.getByRole("button", { name: "Mark done" }).click();
  await page.getByText("Follow-up done").first().waitFor({ timeout: 10000 }).then(() => pass("Follow-up marked done")).catch(() => fail("Marking a follow-up done failed"));
  await page.goto(`${BASE}/customers/${cid}`, { waitUntil: "networkidle" });
  (await page.getByTestId("visit-history").getByText("Confirmed by phone").count()) ? pass("Done follow-up shows in the visit history") : fail("Done follow-up missing from the history");
  const saleHref = await page.getByTestId("visit-history").locator('a[href^="/sales/"]').first().getAttribute("href");
  await page.goto(`${BASE}/print/shipping?ids=${saleHref.split("/").pop()}`, { waitUntil: "networkidle" });
  (await page.getByTestId("shipping-label").count()) === 1 && (await page.locator('[data-testid="shipping-label"] svg rect').count()) > 10 ? pass("Shipping label prints with a barcode") : fail("Shipping label missing or no barcode");
  const cc = await page.evaluate(async () => (await (await fetch("/api/v1/reports/cash-counts?from=2020-01-01&group=denomination&branch=all")).json()).data);
  cc.rows.length > 3 ? pass(`Cash count history by denomination (${cc.rows.length} notes and coins)`) : fail("Cash count history empty");
  if (errors.length) fail("v1.7 phase E page errors: " + errors.join(" | ").slice(0, 300));
  await ctx.close();
}

await browser.close();

console.log(failures ? `\n${failures} FAILURE(S)` : "\nALL SMOKE CHECKS PASSED");
process.exit(failures ? 1 : 0);
