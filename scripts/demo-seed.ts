/**
 * Demonstration data: two branches, a user for every role, ~100 products, suppliers, customers and
 * ~90 days of purchases, sales, returns, register sessions and expenses created through the real
 * service layer (so every ledger, balance and report reconciles).
 *
 * Run on a freshly installed database:  npm run db:demo
 * Demo passwords: admin / Admin@12345, everyone else Demo@12345 (see docs/ADMIN_CREDENTIALS.md).
 */
import "./env";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { sql } from "../src/server/db";
import type { Ctx, CurrentUser } from "../src/server/auth";
import { createResource, updateResource } from "../src/server/services/resources";
import { createProduct, createPurchase, createExpense, createAdjustment, createTransfer, receiveTransfer, paySupplier } from "../src/server/services/inventory";
import { openRegister, closeRegister, cashMovement, sessionSummary } from "../src/server/services/registers";
import { checkout, createReturn, voidSale, receiveCustomerPayment } from "../src/server/services/sales";
import { createVariants } from "../src/server/services/inventory";
import { createPurchaseOrder, setPurchaseOrderStatus } from "../src/server/services/purchase-orders";
import { saveCurrency } from "../src/server/services/currencies";
import { saveSettings } from "../src/server/services/admin";
import { productSchema, purchaseSchema, purchaseOrderSchema, currencySchema } from "../src/lib/schemas";

let seed = 42;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
const between = (a: number, b: number) => a + Math.floor(rand() * (b - a + 1));

function ean13(n: number) {
  const base = ("200" + String(n).padStart(9, "0")).slice(0, 12);
  const sum = base.split("").reduce((a, d, i) => a + Number(d) * (i % 2 ? 3 : 1), 0);
  return base + ((10 - (sum % 10)) % 10);
}

async function ctxFor(userId: number, branchId: number): Promise<Ctx> {
  const [u] = await sql`select u.*, r.name as role_name, r.slug as role_slug from users u join roles r on r.id = u.role_id where u.id = ${userId}`;
  const perms = (await sql`select p.key from role_permissions rp join permissions p on p.id = rp.permission_id where rp.role_id = ${u.role_id}`).map((p) => p.key as string);
  const branches = (await sql`select id from branches where deleted_at is null`).map((b) => b.id as number);
  const user: CurrentUser = {
    id: u.id, name: u.name, email: u.email, username: u.username, roleId: u.role_id, roleName: u.role_name, roleSlug: u.role_slug,
    permissions: perms, branchIds: branches, allBranches: true, activeBranchId: branchId, mustChangePassword: false, customerId: null,
    discountLimitPct: u.discount_limit_pct, sessionId: "seed", totpEnabled: false, mfaSetupRequired: false, preferences: {},
  };
  return { user, branchId, ip: "127.0.0.1", userAgent: "demo-seed" };
}

async function backdate(table: string, idCol: string, id: number, col: string, ts: Date) {
  await sql`update ${sql(table)} set ${sql(col)} = ${ts} where ${sql(idCol)} = ${id}`;
}

async function main() {
  const [{ n }] = await sql`select count(*)::int as n from products`;
  if (n > 0) throw new Error("Products already exist. Run the demo seed only on a freshly installed database.");
  console.log("Seeding demo data …");
  await sql`alter table stock_movements disable trigger stock_movements_no_update`;

  // ---------------- settings & org
  await sql`update settings set value = value || ${sql.json({ name: "Demo Store", legal_name: "Demo Store Ltd.", address: "12 Market Street, City Centre", phone: "+1 555 0100", email: "hello@demostore.example", website: "demostore.example", tax_number: "TAX-123456" })} where key = 'business'`;
  await sql`update branches set name = 'Downtown Store', address = '12 Market Street, City Centre', phone = '+1 555 0100' where code = 'MAIN'`;
  const [main] = await sql`select id from branches where code = 'MAIN'`;
  const hash = await bcrypt.hash("Demo@12345", 10);
  const adminHash = await bcrypt.hash("Admin@12345", 10);
  const roles = Object.fromEntries((await sql`select slug, id from roles`).map((r) => [r.slug, r.id]));
  const [admin] = await sql`insert into users (name, email, username, password_hash, role_id, must_change_password)
    values ('Alex Admin', 'admin@demostore.example', 'admin', ${adminHash}, ${roles.super_admin}, false) returning id`;
  await sql`insert into user_branches values (${admin.id}, ${main.id})`;
  const adminCtx = await ctxFor(admin.id, main.id);
  const air = await createResource(adminCtx, "branches", { code: "AIR", name: "Airport Kiosk", address: "Terminal 2, International Airport", phone: "+1 555 0200" });
  await createResource(adminCtx, "registers", { branch_id: main.id, name: "Register 2" });
  const B = [main.id as number, air.id];

  const mk = async (name: string, username: string, role: string, branches: number[], extra: Record<string, unknown> = {}) => {
    const [u] = await sql`insert into users (name, email, username, password_hash, role_id, must_change_password, discount_limit_pct, customer_id, pin_hash)
      values (${name}, ${username + "@demostore.example"}, ${username}, ${hash}, ${roles[role]}, false, ${(extra.limit as number) ?? null}, ${(extra.customer as number) ?? null},
        ${extra.pin ? await bcrypt.hash(String(extra.pin), 10) : null}) returning id`;
    for (const b of branches) await sql`insert into user_branches values (${u.id}, ${b})`;
    return u.id as number;
  };
  const adminUser = await mk("Morgan Admin", "manager.admin", "admin", B);
  const manager = await mk("Sam Manager", "manager", "branch_manager", [main.id], { pin: "2468" });
  const manager2 = await mk("Riley Manager", "manager.air", "branch_manager", [air.id], { pin: "1357" });
  const cashier = await mk("Casey Cashier", "cashier", "cashier", [main.id], { limit: 10, pin: "1111" });
  const cashier2 = await mk("Jordan Cashier", "cashier2", "cashier", [main.id], { limit: 5 });
  const cashierAir = await mk("Taylor Cashier", "cashier.air", "cashier", [air.id], { limit: 10 });
  const inventory = await mk("Ivy Inventory", "inventory", "inventory_manager", B);
  const accountant = await mk("Ari Accountant", "accountant", "accountant", B);
  const sales = await mk("Sky Salesperson", "sales", "salesperson", [main.id], { limit: 15 });
  void adminUser; void accountant; void manager2;

  // ---------------- catalogue
  const catNames = ["Beverages", "Snacks", "Dairy & Eggs", "Bakery", "Household", "Personal Care", "Electronics", "Stationery"];
  const cats: Record<string, number> = {};
  for (const [i, c] of catNames.entries()) cats[c] = (await createResource(adminCtx, "categories", { name: c, sort_order: i })).id;
  cats["Soft drinks"] = (await createResource(adminCtx, "categories", { name: "Soft drinks", parent_id: cats.Beverages, sort_order: 0 })).id;
  cats["Coffee & Tea"] = (await createResource(adminCtx, "categories", { name: "Coffee & Tea", parent_id: cats.Beverages, sort_order: 1 })).id;
  const brands: number[] = [];
  for (const b of ["Northfield", "Bluepeak", "Harvest Co.", "Urbanline", "Sunny Farms", "Clearwave", "Voltix", "Paperworks"]) brands.push((await createResource(adminCtx, "brands", { name: b })).id);
  const units = Object.fromEntries((await sql`select short_name, id from units`).map((u) => [u.short_name, u.id]));
  const [std] = await sql`select id from tax_rates where name = 'Standard'`;
  const [zero] = await sql`select id from tax_rates where name = 'No tax'`;

  const catalogue: [string, string[], [number, number], string?][] = [
    ["Soft drinks", ["Cola 330ml", "Cola Zero 330ml", "Lemon Soda 330ml", "Orange Soda 500ml", "Sparkling Water 500ml", "Still Water 1.5L", "Iced Tea Peach 500ml", "Energy Drink 250ml", "Ginger Ale 330ml", "Tonic Water 200ml", "Apple Juice 1L", "Orange Juice 1L"], [0.8, 3.5]],
    ["Coffee & Tea", ["Ground Coffee 250g", "Coffee Beans 1kg", "Instant Coffee 100g", "Green Tea 25 bags", "Black Tea 50 bags", "Chamomile Tea 20 bags", "Cold Brew 330ml", "Hot Chocolate 400g"], [2.5, 18]],
    ["Snacks", ["Salted Chips 150g", "Paprika Chips 150g", "Tortilla Chips 200g", "Salted Peanuts 200g", "Mixed Nuts 250g", "Chocolate Bar 50g", "Dark Chocolate 100g", "Granola Bar", "Pretzels 200g", "Popcorn 90g", "Gummy Bears 200g", "Rice Crackers 100g", "Oat Cookies 300g"], [0.9, 7.5]],
    ["Dairy & Eggs", ["Whole Milk 1L", "Skimmed Milk 1L", "Greek Yogurt 500g", "Butter 250g", "Cheddar Cheese 200g", "Mozzarella 125g", "Free-range Eggs (12)", "Cream 200ml", "Oat Milk 1L"], [0.9, 6]],
    ["Bakery", ["Sourdough Loaf", "Whole Wheat Bread", "Croissant", "Bagels (4)", "Blueberry Muffin", "Baguette", "Cinnamon Roll"], [0.8, 5]],
    ["Household", ["Dish Soap 500ml", "Laundry Detergent 2L", "Paper Towels (2)", "Toilet Paper (8)", "Trash Bags (20)", "All-purpose Cleaner", "Sponges (3)", "Aluminium Foil 10m", "Glass Cleaner 500ml", "Fabric Softener 1L"], [1.5, 14]],
    ["Personal Care", ["Toothpaste 100ml", "Toothbrush Soft", "Shampoo 400ml", "Conditioner 400ml", "Body Wash 500ml", "Hand Soap 300ml", "Deodorant 150ml", "Sunscreen SPF50", "Lip Balm", "Cotton Pads (80)"], [1.2, 15]],
    ["Electronics", ["USB-C Cable 1m", "Lightning Cable 1m", "Wall Charger 20W", "Power Bank 10000mAh", "Wireless Earbuds", "AA Batteries (4)", "AAA Batteries (4)", "Phone Stand", "HDMI Cable 2m", "Bluetooth Speaker"], [4, 59]],
    ["Stationery", ["Ballpoint Pens (10)", "Notebook A5", "Sticky Notes", "Highlighters (4)", "Stapler", "A4 Paper 500 sheets", "Envelopes (25)", "Marker Set", "Scissors", "Glue Stick"], [1, 9]],
  ];
  const products: { id: number; price: number; cost: number; cat: string }[] = [];
  let pn = 1;
  for (const [cat, names, [lo, hi]] of catalogue) {
    for (const name of names) {
      const price = Math.round((lo + rand() * (hi - lo)) * 100) / 100 + (rand() < 0.5 ? 0.09 : 0.49);
      const p = Math.round(price * 100) / 100;
      const cost = Math.round(p * (0.55 + rand() * 0.2) * 100) / 100;
      const r = await createProduct(adminCtx, {
        name, sku: `SKU-${String(pn).padStart(4, "0")}`, barcode: ean13(pn), category_id: cats[cat], brand_id: pick(brands),
        unit_id: units.pcs, tax_rate_id: cat === "Dairy & Eggs" || cat === "Bakery" ? zero.id : std.id, cost_price: cost, selling_price: p,
        track_stock: true, min_stock: between(5, 15), description: null, image_url: null, is_active: true, opening_stock: 0, track_batches: false, opening_batch_no: null, opening_expiry_date: null, has_variants: false, variant_label: null,
      });
      products.push({ id: r.id, price: p, cost, cat });
      pn++;
    }
  }
  // a weighed product
  const bananas = await createProduct(adminCtx, { name: "Bananas (per kg)", sku: "SKU-KG01", barcode: null, category_id: cats["Bakery"] ? null : null, brand_id: null,
    unit_id: units.kg, tax_rate_id: zero.id, cost_price: 0.9, selling_price: 1.79, track_stock: true, min_stock: 5, description: "Sold by weight", image_url: null, is_active: true, opening_stock: 0, track_batches: false, opening_batch_no: null, opening_expiry_date: null, has_variants: false, variant_label: null });
  products.push({ id: bananas.id, price: 1.79, cost: 0.9, cat: "Produce" });
  // a service (no stock tracking)
  const svc = await createProduct(adminCtx, { name: "Gift Wrapping", sku: "SVC-001", barcode: null, category_id: null, brand_id: null, unit_id: units.pcs,
    tax_rate_id: std.id, cost_price: 0.3, selling_price: 2.5, track_stock: false, min_stock: 0, description: "Service item", image_url: null, is_active: true, opening_stock: 0, track_batches: false, opening_batch_no: null, opening_expiry_date: null, has_variants: false, variant_label: null });
  products.push({ id: svc.id, price: 2.5, cost: 0.3, cat: "Service" });
  console.log(`  ${products.length} products`);

  // ---------------- parties
  const suppliers: number[] = [];
  for (const [name, contact] of [["Northfield Distribution", "Pat Reed"], ["Bluepeak Beverages", "Lee Carter"], ["Harvest Wholesale", "Dana Wu"], ["Voltix Electronics", "Chris Park"], ["Paperworks Supply", "Robin Hale"], ["CleanHome Traders", "Max Silva"]]) {
    suppliers.push((await createResource(adminCtx, "suppliers", { name, contact_person: contact, phone: `+1 555 ${between(1000, 9999)}`, email: `${name.split(" ")[0].toLowerCase()}@supplier.example`, payment_terms: "Net 30" })).id);
  }
  const customers: number[] = [];
  const first = ["Amelia", "Ben", "Chloe", "Daniel", "Ella", "Felix", "Grace", "Henry", "Isla", "Jack", "Kara", "Leo", "Maya", "Noah", "Olivia", "Priya", "Quinn", "Ravi", "Sofia", "Theo"];
  const last = ["Brown", "Garcia", "Khan", "Lee", "Martin", "Nguyen", "Patel", "Rossi", "Smith", "Walker"];
  for (let i = 0; i < 24; i++) {
    const name = `${first[i % first.length]} ${pick(last)}`;
    customers.push((await createResource(adminCtx, "customers", { name, phone: `+1 555 ${between(1000, 9999)}`, email: `${name.toLowerCase().replace(" ", ".")}${i}@mail.example`, credit_limit: i < 8 ? 500 : 0 })).id);
  }
  const business = (await createResource(adminCtx, "customers", { name: "Brightside Cafe", type: "business", phone: "+1 555 7788", tax_id: "BUS-99821", credit_limit: 2000, address: "4 Harbour Road" })).id;
  customers.push(business);
  const portalCustomer = customers[0];
  await mk("Amelia (Portal)", "customer", "customer", [], { customer: portalCustomer });

  // ---------------- timeline
  const DAYS = 90;
  const now = new Date();
  const dayStart = (offset: number) => { const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())); d.setUTCDate(d.getUTCDate() - offset); return d; };
  const at = (d: Date, h: number, m = 0) => new Date(d.getTime() + (h * 60 + m) * 60000);
  const [cash] = await sql`select id from payment_methods where code = 'cash'`;
  const methods = await sql`select id, type from payment_methods where type in ('card','wallet','bank')`;
  const expCats = Object.fromEntries((await sql`select name, id from expense_categories`).map((e) => [e.name, e.id]));

  // initial stock via purchases for both branches
  for (const [bi, b] of B.entries()) {
    const ctx = await ctxFor(inventory, b);
    const chunks = [products.slice(0, 50), products.slice(50)];
    for (const chunk of chunks) {
      const items = chunk.filter((p) => p.cat !== "Service").map((p) => ({ product_id: p.id, qty: bi === 0 ? between(40, 120) : between(15, 40), unit_cost: p.cost, tax_rate: 0, batch_no: null, mfg_date: null, expiry_date: null }));
      const sup = pick(suppliers);
      const r = await createPurchase(ctx, { supplier_id: sup, supplier_invoice_no: `SI-${between(10000, 99999)}`, purchase_date: dayStart(DAYS + 2).toISOString().slice(0, 10), due_date: null, discount: 0, shipping: 25, note: "Opening stock", update_selling_price: false, items, payment: { method_id: methods.find((m) => m.type === "bank")!.id, amount: 999999 } });
      await sql`update stock_movements set created_at = ${dayStart(DAYS + 2)} where reference_type = 'purchase' and reference_id = ${r.id}`;
      await sql`update purchases set created_at = ${dayStart(DAYS + 2)} where id = ${r.id}`;
    }
  }

  const registers = await sql`select id, branch_id, name from registers order by id`;
  const regMain = registers.find((r) => r.branch_id === main.id)!;
  const regAir = registers.find((r) => r.branch_id === air.id)!;
  let saleCount = 0;
  const recentSales: { id: number; branch: number; day: Date; user: number }[] = [];

  for (let off = DAYS; off >= 0; off--) {
    const day = dayStart(off);
    const weekday = day.getUTCDay();
    for (const [b, reg, who] of [[main.id, regMain.id, off % 3 === 0 ? cashier2 : cashier], [air.id, regAir.id, cashierAir]] as const) {
      const isToday = off === 0;
      const ctx = await ctxFor(who, b);
      const sess = await openRegister(ctx, reg, 100);
      await backdate("register_sessions", "id", sess.id, "opened_at", at(day, 8, 45));
      const n = (b === main.id ? between(10, 22) : between(5, 12)) + (weekday === 6 ? 6 : 0) - (isToday ? 6 : 0);
      for (let i = 0; i < Math.max(n, 3); i++) {
        const lines = Array.from({ length: between(1, 4) }, () => {
          const p = pick(products);
          return { product_id: p.id, qty: p.cat === "Produce" ? Math.round((0.3 + rand() * 1.5) * 1000) / 1000 : between(1, 3), discount_type: null, discount_value: 0 };
        });
        const credit = rand() < 0.06;
        const customer = credit ? pick(customers.slice(0, 8).concat([business])) : rand() < 0.3 ? pick(customers) : null;
        const discount = rand() < 0.08;
        const id = crypto.randomUUID();
        try {
          const r = await checkout(ctx, {
            client_uuid: id, register_id: reg, customer_id: customer, salesperson_id: b === main.id && rand() < 0.25 ? sales : null, lines,
            cart_discount_type: discount ? "percent" : null, cart_discount_value: discount ? 5 : 0, discount_reason: discount ? "Loyal customer" : null,
            payments: credit ? [] : [{ method_id: cash.id, amount: 1000, reference: null, currency_code: null }],
            note: null, due_date: null, approval: null, source: "online", offline_receipt_no: null, offline_created_at: null, currency_code: null,
          }).catch(async (e) => {
            if (e.code === "APPROVAL_REQUIRED") return null;
            throw e;
          });
          if (r) {
            const t = at(day, between(9, 20), between(0, 59));
            await backdate("sales", "id", r.id, "created_at", t);
            await sql`update sale_payments set created_at = ${t} where sale_id = ${r.id}`;
            await sql`update stock_movements set created_at = ${t} where reference_type = 'sale' and reference_id = ${r.id}`;
            recentSales.push({ id: r.id, branch: b, day, user: who });
            saleCount++;
          }
        } catch (e) {
          if ((e as { code?: string }).code === "INSUFFICIENT_STOCK") continue;
          throw e;
        }
      }
      // card sales with exact amounts
      for (let i = 0; i < Math.max(2, Math.floor(n / 2)); i++) {
        const p = pick(products.filter((x) => x.cat !== "Produce"));
        const qty = between(1, 2);
        const [{ rate }] = await sql`select coalesce(t.rate,0) as rate from products pr left join tax_rates t on t.id = pr.tax_rate_id where pr.id = ${p.id}`;
        const total = Math.round(p.price * qty * (1 + Number(rate) / 100) * 100) / 100;
        try {
          const r = await checkout(ctx, { client_uuid: crypto.randomUUID(), register_id: reg, customer_id: null, salesperson_id: null,
            lines: [{ product_id: p.id, qty, discount_type: null, discount_value: 0 }], cart_discount_type: null, cart_discount_value: 0, discount_reason: null,
            payments: [{ method_id: pick(methods).id, amount: total, reference: `TXN${between(100000, 999999)}`, currency_code: null }], note: null, due_date: null, approval: null,
            source: "online", offline_receipt_no: null, offline_created_at: null, currency_code: null });
          const t = at(day, between(9, 20), between(0, 59));
          await backdate("sales", "id", r.id, "created_at", t);
          await sql`update sale_payments set created_at = ${t} where sale_id = ${r.id}`;
          await sql`update stock_movements set created_at = ${t} where reference_type = 'sale' and reference_id = ${r.id}`;
          saleCount++;
        } catch (e) {
          if ((e as { code?: string }).code === "INSUFFICIENT_STOCK") continue;
          throw e;
        }
      }
      if (rand() < 0.3) {
        const cm = await cashMovement(ctx, sess.id, { type: "out", amount: between(5, 20), reason: "Petty cash: cleaning supplies" });
        await backdate("cash_movements", "id", cm.id, "created_at", at(day, 15));
      }
      if (!isToday) {
        const sum = await sessionSummary(sql, sess.id);
        const diff = rand() < 0.8 ? 0 : (rand() < 0.5 ? -1 : 1) * between(1, 5);
        await closeRegister(ctx, sess.id, { counted_cash: Math.round((sum.expected_cash + diff) * 100) / 100, denominations: null, note: diff ? "Counting difference" : null });
        await backdate("register_sessions", "id", sess.id, "closed_at", at(day, 21));
      }
    }

    // weekly restock
    if (weekday === 1) {
      for (const b of B) {
        const low = await sql`select sl.product_id, pr.cost_price from stock_levels sl join products pr on pr.id = sl.product_id
          where sl.branch_id = ${b} and sl.quantity < pr.min_stock * 3 limit 30`;
        if (!low.length) continue;
        const ctx = await ctxFor(inventory, b);
        const r = await createPurchase(ctx, { supplier_id: pick(suppliers), supplier_invoice_no: `SI-${between(10000, 99999)}`, purchase_date: day.toISOString().slice(0, 10),
          due_date: new Date(day.getTime() + 30 * 86400000).toISOString().slice(0, 10), discount: 0, shipping: 10, note: "Weekly restock", update_selling_price: false,
          items: low.map((l) => ({ product_id: l.product_id, qty: between(20, 60), unit_cost: Math.round(Number(l.cost_price) * (0.95 + rand() * 0.1) * 100) / 100, tax_rate: 0, batch_no: null, mfg_date: null, expiry_date: null })),
          payment: rand() < 0.5 ? { method_id: methods.find((m) => m.type === "bank")!.id, amount: 999999 } : null });
        await sql`update stock_movements set created_at = ${at(day, 7)} where reference_type = 'purchase' and reference_id = ${r.id}`;
        await sql`update purchases set created_at = ${at(day, 7)} where id = ${r.id}`;
      }
    }
    // monthly expenses
    if (day.getUTCDate() === 1 || off === DAYS) {
      for (const b of B) {
        const ctx = await ctxFor(accountant, b);
        const d = day.toISOString().slice(0, 10);
        await createExpense(ctx, { category_id: expCats.Rent, method_id: methods.find((m) => m.type === "bank")!.id, amount: b === main.id ? 1800 : 800, tax_amount: 0, expense_date: d, reference: "Monthly rent", note: null });
        await createExpense(ctx, { category_id: expCats.Salaries, method_id: methods.find((m) => m.type === "bank")!.id, amount: b === main.id ? 4200 : 1500, tax_amount: 0, expense_date: d, reference: "Payroll", note: null });
        await createExpense(ctx, { category_id: expCats.Utilities, method_id: methods.find((m) => m.type === "bank")!.id, amount: between(250, 420), tax_amount: 0, expense_date: d, reference: "Electricity & water", note: null });
      }
    }
    if (rand() < 0.15) {
      const ctx = await ctxFor(accountant, main.id);
      await createExpense(ctx, { category_id: pick([expCats.Transport, expCats.Maintenance, expCats["Office supplies"], expCats.Marketing]), method_id: cash.id, amount: between(15, 180), tax_amount: 0, expense_date: day.toISOString().slice(0, 10), reference: null, note: "Misc." });
    }
  }
  console.log(`  ${saleCount} sales over ${DAYS} days`);

  // returns, voids, credit payments
  const managerCtx = await ctxFor(manager, main.id);
  const recentMain = recentSales.filter((s) => s.branch === main.id);
  for (let i = 0; i < 8; i++) {
    const s = pick(recentMain);
    const [it] = await sql`select id, qty from sale_items where sale_id = ${s.id} and returned_qty = 0 limit 1`;
    const [sale] = await sql`select status from sales where id = ${s.id}`;
    if (!it || sale.status !== "completed") continue;
    const [{ n: open }] = await sql`select count(*)::int as n from register_sessions where user_id = ${manager} and status = 'open'`;
    if (!open) await openRegister(managerCtx, registers.find((r) => r.branch_id === main.id && r.name === "Register 2")!.id, 50);
    await createReturn(managerCtx, s.id, { idempotency_key: crypto.randomUUID(), items: [{ sale_item_id: it.id, qty: Math.min(1, Number(it.qty)), restock: rand() < 0.8 }], reason: pick(["Damaged packaging", "Customer changed mind", "Wrong item"]), refund_method_id: cash.id, approval: null });
  }
  const [mgrSess] = await sql`select id from register_sessions where user_id = ${manager} and status = 'open'`;
  if (mgrSess) {
    const sum = await sessionSummary(sql, mgrSess.id);
    await closeRegister(managerCtx, mgrSess.id, { counted_cash: sum.expected_cash, denominations: null, note: null });
  }
  for (let i = 0; i < 3; i++) {
    const s = pick(recentMain.slice(-200));
    const [sale] = await sql`select status, returned_total from sales where id = ${s.id}`;
    if (sale.status === "completed" && Number(sale.returned_total) === 0) await voidSale(managerCtx, s.id, "Entered in error");
  }
  const accCtx = await ctxFor(accountant, main.id);
  const debtors = await sql`select id, balance from customers where balance > 0 order by id limit 5`;
  for (const d of debtors.slice(0, 3)) {
    await receiveCustomerPayment(accCtx, d.id, { method_id: methods.find((m) => m.type === "bank")!.id, amount: Math.round(Number(d.balance) * 0.6 * 100) / 100, reference: "Bank transfer", note: null });
  }
  const creditors = await sql`select id, balance from suppliers where balance > 0 order by id limit 3`;
  for (const c of creditors.slice(0, 2)) {
    await paySupplier(accCtx, c.id, { method_id: methods.find((m) => m.type === "bank")!.id, amount: Math.round(Number(c.balance) * 0.5 * 100) / 100, reference: "Wire", note: null });
  }

  // inventory ops
  const invCtx = await ctxFor(inventory, main.id);
  await createAdjustment(invCtx, { reason: "damage", note: "Broken in storage", items: [{ product_id: products[3].id, qty_change: -2 }] });
  await createAdjustment(invCtx, { reason: "count_correction", note: "Monthly count", items: [{ product_id: products[10].id, qty_change: 3 }, { product_id: products[20].id, qty_change: -1 }] });
  const tr = await createTransfer(invCtx, { to_branch_id: air.id, note: "Top up kiosk", items: [{ product_id: products[0].id, qty: 10 }, { product_id: products[5].id, qty: 6 }] });
  await receiveTransfer(await ctxFor(inventory, air.id), tr.id);
  await createTransfer(invCtx, { to_branch_id: air.id, note: "Electronics for kiosk", items: [{ product_id: products.find((p) => p.cat === "Electronics")!.id, qty: 4 }] });
  // make a few items low/out of stock for alerts
  for (const p of products.slice(60, 64)) {
    const [lvl] = await sql`select quantity from stock_levels where product_id = ${p.id} and branch_id = ${main.id}`;
    if (lvl && Number(lvl.quantity) > 2) await createAdjustment(invCtx, { reason: "count_correction", note: "Stock count", items: [{ product_id: p.id, qty_change: -(Number(lvl.quantity) - (p.id % 2 ? 0 : 2)) }] });
  }

  // ---------------- v1.1: currencies, commissions, batches/expiry, variants, purchase orders
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  await saveCurrency(adminCtx, currencySchema.parse({ code: "EUR", name: "Euro", symbol: "€", decimals: 2, rate: 1.08 }));
  await saveCurrency(adminCtx, currencySchema.parse({ code: "GBP", name: "Pound sterling", symbol: "£", decimals: 2, rate: 1.27 }));
  await saveSettings(adminCtx, "commission", { enabled: true, default_pct: 1, basis: "net_sales" });
  await sql`update users set commission_pct = 3 where id = ${sales}`;
  await sql`update categories set commission_pct = 2 where name = 'Electronics'`;

  const invMain = await ctxFor(inventory, main.id);
  const fresh = await sql`select id from categories where name = 'Dairy & Eggs'`;
  const juice = (await createProduct(adminCtx, productSchema.parse({ name: "Fresh Orange Juice 1L", sku: "SKU-BT01", barcode: ean13(901), category_id: fresh[0]?.id, unit_id: units.pcs, tax_rate_id: zero.id, cost_price: 1.6, selling_price: 3.49, min_stock: 6, track_batches: true }))).id;
  const yogurt = (await createProduct(adminCtx, productSchema.parse({ name: "Organic Yogurt 150g", sku: "SKU-BT02", barcode: ean13(902), category_id: fresh[0]?.id, unit_id: units.pcs, tax_rate_id: zero.id, cost_price: 0.5, selling_price: 1.19, min_stock: 10, track_batches: true }))).id;
  await createPurchase(invMain, purchaseSchema.parse({ supplier_id: suppliers[2], purchase_date: iso(dayStart(20)), items: [
    { product_id: juice, qty: 8, unit_cost: 1.6, batch_no: "OJ-2411A", mfg_date: iso(dayStart(25)), expiry_date: iso(dayStart(2)) },
    { product_id: yogurt, qty: 30, unit_cost: 0.5, batch_no: "YG-118", expiry_date: iso(dayStart(-5)) },
  ], payment: null }));
  await createPurchase(invMain, purchaseSchema.parse({ supplier_id: suppliers[2], purchase_date: iso(dayStart(3)), items: [
    { product_id: juice, qty: 24, unit_cost: 1.55, batch_no: "OJ-2412C", mfg_date: iso(dayStart(4)), expiry_date: iso(dayStart(-12)) },
    { product_id: yogurt, qty: 40, unit_cost: 0.48, batch_no: "YG-131", expiry_date: iso(dayStart(-40)) },
  ], payment: null }));

  const [apparel] = await sql`insert into categories (name, sort_order) values ('Apparel', 90) returning id`;
  const tee = (await createProduct(adminCtx, productSchema.parse({ name: "Cotton T-shirt", sku: "TEE", category_id: apparel.id, unit_id: units.pcs, tax_rate_id: std.id, cost_price: 6, selling_price: 14.99, has_variants: true }))).id;
  const vars = (await createVariants(adminCtx, tee, { labels: ["S", "M", "L"].flatMap((sz) => ["Black", "White"].map((c) => `${sz} / ${c}`)) })).created;
  for (const [k, v] of vars.entries()) await sql`update products set barcode = ${ean13(950 + k)} where id = ${v.id}`;
  await createPurchase(invMain, purchaseSchema.parse({ supplier_id: suppliers[0], purchase_date: iso(dayStart(10)), items: vars.map((v) => ({ product_id: v.id, qty: between(4, 12), unit_cost: 6 })), payment: null }));

  // purchase orders: one received in two deliveries, one partly received, one ordered (late), one draft
  const poItems = (list: typeof products) => list.map((p) => ({ product_id: p.id, qty: between(12, 36), unit_cost: p.cost, tax_rate: 0 }));
  const po1 = await createPurchaseOrder(invMain, purchaseOrderSchema.parse({ supplier_id: suppliers[1], order_date: iso(dayStart(12)), expected_date: iso(dayStart(8)), status: "ordered", items: poItems(products.slice(0, 3)) }));
  const po2 = await createPurchaseOrder(invMain, purchaseOrderSchema.parse({ supplier_id: suppliers[3], order_date: iso(dayStart(6)), expected_date: iso(dayStart(1)), status: "ordered", items: poItems(products.filter((p) => p.cat === "Electronics").slice(0, 3)) }));
  await createPurchaseOrder(invMain, purchaseOrderSchema.parse({ supplier_id: suppliers[4], order_date: iso(dayStart(2)), expected_date: iso(dayStart(-1)), status: "ordered", note: "Please deliver before 10am.", items: poItems(products.filter((p) => p.cat === "Stationery").slice(0, 4)) }));
  await createPurchaseOrder(invMain, purchaseOrderSchema.parse({ supplier_id: suppliers[5], order_date: iso(dayStart(0)), items: poItems(products.filter((p) => p.cat === "Household").slice(0, 2)) }));
  for (const [po, parts] of [[po1, [0.5, 1]], [po2, [0.5]]] as const) {
    const lines = await sql`select id, product_id, qty, unit_cost from purchase_order_items where po_id = ${po.id} order by id`;
    let received = new Map<number, number>();
    for (const share of parts) {
      const items = lines.map((l) => { const want = Math.round(Number(l.qty) * share) - (received.get(l.id) ?? 0); return { product_id: l.product_id, qty: want, unit_cost: Number(l.unit_cost), po_item_id: l.id }; }).filter((x) => x.qty > 0);
      await createPurchase(invMain, purchaseSchema.parse({ supplier_id: (await sql`select supplier_id from purchase_orders where id = ${po.id}`)[0].supplier_id, purchase_date: iso(dayStart(share < 1 ? 5 : 2)), purchase_order_id: po.id, items, payment: null }));
      received = new Map(lines.map((l) => [l.id, Math.round(Number(l.qty) * share)]));
    }
  }
  void setPurchaseOrderStatus;

  // today's sales that use the new features (register sessions of today are still open)
  const [todaySess] = await sql`select rs.user_id, rs.register_id from register_sessions rs where rs.status = 'open' and rs.branch_id = ${main.id} order by rs.id desc limit 1`;
  if (todaySess) {
    const ctx = await ctxFor(todaySess.user_id, main.id);
    const sell = (lines: { product_id: number; qty: number }[], payments: { method_id: number; amount: number; reference: string | null; currency_code: string | null; foreign_amount?: number }[], salesperson: number | null = null) =>
      checkout(ctx, { client_uuid: crypto.randomUUID(), register_id: todaySess.register_id, customer_id: null, salesperson_id: salesperson, lines: lines.map((l) => ({ ...l, discount_type: null, discount_value: 0 })),
        cart_discount_type: null, cart_discount_value: 0, discount_reason: null, payments, note: null, due_date: null, approval: null, source: "online", offline_receipt_no: null, offline_created_at: null, currency_code: null });
    await sell([{ product_id: juice, qty: 3 }, { product_id: yogurt, qty: 6 }], [{ method_id: cash.id, amount: 20, reference: null, currency_code: null }]);
    await sell([{ product_id: vars[2].id, qty: 1 }, { product_id: vars[3].id, qty: 1 }], [{ method_id: cash.id, amount: 0, reference: null, currency_code: "EUR", foreign_amount: 35 }], sales);
    await sell([{ product_id: vars[0].id, qty: 2 }], [{ method_id: methods.find((m) => m.type === "card")!.id, amount: 0, reference: "Visa •• 4242", currency_code: "GBP", foreign_amount: 25.97 }]);
  }
  console.log("  v1.1 demo: currencies, batches with expiry, T-shirt variants, purchase orders, commissions");

  // ---------------- v1.2: preset currencies switched on, branch details, a receipt printer, bills in LKR and AED
  await sql`update currencies set is_active = true where code in ('LKR', 'AED')`;
  await sql`update branches set manager_name = 'Morgan Manager', tax_number = 'TAX-123456-DT', receipt_footer = 'Open daily 8 am - 10 pm' where id = ${main.id}`;
  await sql`update branches set manager_name = 'Riley Lead', default_currency = 'AED', receipt_footer = 'Duty-free prices' where id = ${air.id}`;
  await createResource(adminCtx, "printers", { branch_id: main.id, name: "Counter receipt printer", connection: "browser", paper: "80mm", chars_per_line: 48, is_default: true });
  await createResource(adminCtx, "printers", { branch_id: air.id, name: "Kiosk printer", connection: "browser", paper: "58mm", chars_per_line: 32, is_default: true });
  if (todaySess) {
    const ctx = await ctxFor(todaySess.user_id, main.id);
    const billed = (currency: string, lines: { product_id: number; qty: number }[], foreign: number) =>
      checkout(ctx, { client_uuid: crypto.randomUUID(), register_id: todaySess.register_id, customer_id: null, salesperson_id: null, lines: lines.map((l) => ({ ...l, discount_type: null, discount_value: 0 })),
        cart_discount_type: null, cart_discount_value: 0, discount_reason: null, payments: [{ method_id: cash.id, amount: 0, reference: null, currency_code: currency, foreign_amount: foreign }],
        note: null, due_date: null, approval: null, source: "online", offline_receipt_no: null, offline_created_at: null, currency_code: currency });
    await billed("LKR", [{ product_id: juice, qty: 2 }, { product_id: yogurt, qty: 4 }], 10000);
    await billed("AED", [{ product_id: juice, qty: 1 }], 50);
  }
  console.log("  v1.2 demo: LKR and AED switched on, branch details, receipt printers, bills in LKR and AED");

  // ---------------- v1.3: reminders, receipt promotion, elegant small bill
  const hours = (h: number) => new Date(Date.now() + h * 3600_000);
  await sql`insert into reminders (branch_id, title, note, due_at, repeat, assigned_to, created_by) values
    (${main.id}, 'Count the cash drawer before closing', 'Compare with the Z-report.', ${hours(-1)}, 'daily', null, ${manager}),
    (${main.id}, 'Call Sunny Farms about the late order', null, ${hours(-0.25)}, 'none', ${manager}, ${manager}),
    (${main.id}, 'Pay shop rent', 'Bank transfer to the landlord.', ${hours(24 * 5)}, 'monthly', null, ${manager}),
    (${main.id}, 'Clean the coffee machine', null, ${hours(3)}, 'weekly', null, ${manager}),
    (null, 'Quarterly tax filing', 'All branches: send sales summary to the accountant.', ${hours(24 * 12)}, 'none', null, ${admin.id})`;
  await sql`insert into settings (key, value) values ('receipt', ${sql.json({
    thermal_template: "elegant", auto_print: true, show_promo: true, promo_style: "coupon",
    promo_title: "10% off your next visit", promo_text: "Bring this receipt within 30 days.\nNot valid with other offers.",
    social_text: "@demostore · www.demostore.example",
  })}) on conflict (key) do update set value = settings.value || excluded.value`;
  console.log("  v1.3 demo: reminders, receipt promotion, cashier PIN 1111");

  // ---------------- v1.4: supermarket till, weighed goods with scale labels, printers per purpose
  const [mainPrinter] = await sql`select id from printers where branch_id = ${main.id} and name = 'Counter receipt printer'`;
  await updateResource(adminCtx, "printers", mainPrinter.id, { branch_id: main.id, name: "Counter receipt printer", connection: "browser", purpose: "receipt", paper: "80mm", chars_per_line: 48, template: "market", is_default: true });
  const a4 = await createResource(adminCtx, "printers", { branch_id: main.id, name: "Office A4 printer", connection: "browser", purpose: "invoice", paper: "a4", chars_per_line: 48, is_default: true });
  const lbl = await createResource(adminCtx, "printers", { branch_id: main.id, name: "Shelf label printer", connection: "browser", purpose: "label", paper: "label", label_width_mm: 50, label_height_mm: 30, chars_per_line: 48, is_default: true });
  const [reg1] = await sql`select id from registers where branch_id = ${main.id} and name = 'Register 1'`;
  if (reg1) await updateResource(adminCtx, "registers", reg1.id, { branch_id: main.id, name: "Register 1", pos_mode: "supermarket", printer_id: mainPrinter.id, invoice_printer_id: a4.id, label_printer_id: lbl.id });
  await createProduct(adminCtx, productSchema.parse({ name: "Cheddar Cheese (per kg)", sku: "10042", category_id: fresh[0]?.id, unit_id: units.kg, tax_rate_id: zero.id, cost_price: 7.5, selling_price: 12.9, min_stock: 2, opening_stock: 25, description: "Weighed at the deli counter: scale label 21 10042 …" }));
  await saveSettings(adminCtx, "barcode", { scale_enabled: true, scale_prefixes: "21,22,23,24,25,26,27,28,29", scale_item_digits: 5, scale_value: "weight", scale_decimals: 3 });
  console.log("  v1.4 demo: Register 1 opens the Supermarket POS, A4 and label printers, cheese sold by scale label (e.g. 2110042012508)");

  // ---------------- v1.5: a few digital (WhatsApp) bills from today, two of them paperless
  {
    const recent = await sql`select s.id, s.branch_id, s.cashier_id from sales s where s.branch_id = ${main.id} and s.status = 'completed' order by s.id desc limit 3`;
    const phones = ["97455123456", "97433123456", "94771234567"];
    for (const [i, r] of recent.entries()) {
      await sql`insert into digital_receipts (sale_id, branch_id, method, phone, token_hash, status, expires_at, view_count, created_by)
        values (${r.id}, ${r.branch_id}, 'click', ${phones[i]}, ${crypto.createHash("sha256").update(crypto.randomUUID()).digest("hex")}, 'prepared', now() + interval '90 days', 0, ${r.cashier_id})`;
      if (i < 2) await sql`delete from receipt_prints where sale_id = ${r.id}`;
    }
  }
  console.log("  v1.5 demo: digital bills on WhatsApp (click-to-send), 3 sent today");

  await sql`alter table stock_movements enable trigger stock_movements_no_update`;
  console.log("✓ Demo data ready. Sign in as admin / Admin@12345 (others: Demo@12345).");
  await sql.end();
}

main().catch(async (e) => {
  console.error(e);
  await sql`alter table stock_movements enable trigger stock_movements_no_update`.catch(() => {});
  process.exit(1);
});
