import { z } from "zod";
import { sql, type Tx } from "../db";
import { conflict, forbidden, notFound } from "../errors";
import { can, type Ctx } from "../auth";
import { auditCtx } from "../audit";

const optText = (max: number) =>
  z.union([z.string().trim().max(max), z.null()]).optional().transform((v) => (v === "" || v == null ? null : v));
const optId = z.union([z.coerce.number().int().positive(), z.null(), z.literal("").transform(() => null)]).optional().transform((v) => v ?? null);
const bool = z.union([z.boolean(), z.literal("true").transform(() => true), z.literal("false").transform(() => false)]);

export interface ResourceDef {
  table: string;
  label: string;
  view: string[];
  create: string[];
  update: string[];
  remove: string[];
  softDelete: boolean;
  schema: z.ZodObject;
  /** columns only settable on create */
  createOnly?: string[];
  beforeCreate?: (tx: Tx, data: Record<string, unknown>, ctx: Ctx) => Promise<void>;
  afterCreate?: (tx: Tx, row: { id: number }, data: Record<string, unknown>, ctx: Ctx) => Promise<void>;
  beforeDelete?: (tx: Tx, id: number) => Promise<void>;
  afterSave?: (tx: Tx, id: number, data: Record<string, unknown>) => Promise<void>;
  /** rows carry branch_id: non-admin users only see and change rows of their own branches */
  branchScoped?: boolean;
  orderBy: string;
}

async function nextCode(tx: Tx, table: string, prefix: string) {
  const [{ n }] = await tx`select coalesce(max(id),0) + 1 as n from ${tx(table)}`;
  return `${prefix}${String(n).padStart(5, "0")}`;
}

export const RESOURCES: Record<string, ResourceDef> = {
  categories: {
    table: "categories", label: "Category", softDelete: true, orderBy: "sort_order, name",
    view: ["products.view"], create: ["products.manage"], update: ["products.manage"], remove: ["products.manage"],
    schema: z.object({ name: z.string().trim().min(1, "Name is required").max(100), parent_id: optId, sort_order: z.coerce.number().int().min(0).max(9999).default(0) }),
    beforeDelete: async (tx, id) => {
      const [p] = await tx`select 1 from products where category_id = ${id} and deleted_at is null limit 1`;
      if (p) throw conflict("This category still has products. Move them first.");
    },
  },
  brands: {
    table: "brands", label: "Brand", softDelete: true, orderBy: "name",
    view: ["products.view"], create: ["products.manage"], update: ["products.manage"], remove: ["products.manage"],
    schema: z.object({ name: z.string().trim().min(1, "Name is required").max(100) }),
  },
  units: {
    table: "units", label: "Unit", softDelete: false, orderBy: "name",
    view: ["products.view"], create: ["products.manage"], update: ["products.manage"], remove: ["products.manage"],
    schema: z.object({ name: z.string().trim().min(1, "Name is required").max(40), short_name: z.string().trim().min(1, "Required").max(12), allow_decimal: bool.default(false) }),
  },
  // v1.7: price levels (Default = the selling price; Family, Wholesale… have their own price per product)
  price_levels: {
    table: "price_levels", label: "Price level", softDelete: false, orderBy: "sort_order, id",
    view: ["settings.view", "products.view", "pos.sell"], create: ["settings.manage"], update: ["settings.manage"], remove: ["settings.manage"],
    schema: z.object({ name: z.string().trim().min(1, "Name is required").max(60), sort_order: z.coerce.number().int().min(0).max(99).default(1), is_active: bool.default(true) }),
    beforeCreate: async (tx, data) => {
      const [{ n }] = await tx`select count(*)::int as n from price_levels`;
      if (n >= 8) throw conflict("Up to 8 price levels are supported.");
      const base = String(data.name).toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 24) || "level";
      const [dup] = await tx`select 1 from price_levels where code = ${base}`;
      data.code = dup ? `${base}_${n + 1}` : base;
    },
    afterSave: async (tx, id) => {
      const [l] = await tx`select is_default, is_active from price_levels where id = ${id}`;
      if (l?.is_default && !l.is_active) throw conflict("The Default level is the normal selling price and is always on.");
      const [{ n }] = await tx`select count(*)::int as n from price_levels where lower(name) = (select lower(name) from price_levels where id = ${id})`;
      if (n > 1) throw conflict("A price level with this name already exists.");
    },
    beforeDelete: async (tx, id) => {
      const [l] = await tx`select is_default from price_levels where id = ${id}`;
      if (l?.is_default) throw conflict("The Default level cannot be deleted.");
      const [{ n }] = await tx`select count(*)::int as n from sales where price_level_id = ${id}`;
      if (n > 0) throw conflict("Sales were made at this level. Switch it off instead.");
    },
  },
  money_accounts: {
    table: "money_accounts", label: "Account", softDelete: false, orderBy: "is_active desc, name",
    view: ["accounts.view"], create: ["accounts.manage"], update: ["accounts.manage"], remove: ["accounts.manage"],
    schema: z.object({
      name: z.string().trim().min(1, "Name is required").max(100),
      type: z.enum(["cash", "bank", "wallet"]),
      branch_id: optId,
      bank_name: optText(120),
      account_no: optText(60),
      opening_balance: z.coerce.number().min(-1e12).max(1e12).default(0),
      opening_date: z.union([z.literal("").transform(() => null), z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]).optional().transform((v) => v ?? null),
      is_active: bool.default(true),
      note: optText(500),
    }),
    afterSave: async (tx, id) => {
      const [{ n }] = await tx`select count(*)::int as n from money_accounts where lower(name) = (select lower(name) from money_accounts where id = ${id})`;
      if (n > 1) throw conflict("An account with this name already exists.");
    },
    beforeDelete: async (tx, id) => {
      const [{ n }] = await tx`select (select count(*) from account_ledger where account_id = ${id}) + (select count(*) from account_entries where account_id = ${id})
        + (select count(*) from payment_methods where account_id = ${id}) + (select count(*) from cheques where account_id = ${id}) as n`;
      if (Number(n) > 0) throw conflict("This account has money movements or payment methods linked to it. Switch it off instead.");
    },
  },
  income_categories: {
    table: "income_categories", label: "Income type", softDelete: false, orderBy: "name",
    view: ["accounts.view"], create: ["accounts.manage"], update: ["accounts.manage"], remove: ["accounts.manage"],
    schema: z.object({ name: z.string().trim().min(1, "Name is required").max(100), is_active: bool.default(true) }),
    beforeDelete: async (tx, id) => {
      const [{ n }] = await tx`select count(*)::int as n from account_entries where income_category_id = ${id}`;
      if (n > 0) throw conflict("Income was recorded with this type. Switch it off instead.");
    },
  },
  tax_rates: {
    table: "tax_rates", label: "Tax rate", softDelete: false, orderBy: "rate, name",
    view: ["settings.view", "products.view"], create: ["settings.manage"], update: ["settings.manage"], remove: ["settings.manage"],
    schema: z.object({ name: z.string().trim().min(1, "Name is required").max(60), rate: z.coerce.number().min(0).max(100), is_active: bool.default(true) }),
  },
  payment_methods: {
    table: "payment_methods", label: "Payment method", softDelete: false, orderBy: "sort_order, name",
    view: ["settings.view", "pos.sell", "sales.payment", "purchases.payment", "expenses.manage"], create: ["settings.manage"], update: ["settings.manage"], remove: ["settings.manage"],
    schema: z.object({
      code: z.string().trim().min(1).max(30).regex(/^[a-z0-9_]+$/, "Lowercase letters, numbers, underscore"),
      name: z.string().trim().min(1, "Name is required").max(60),
      type: z.enum(["cash", "card", "wallet", "bank", "credit", "other"]),
      is_active: bool.default(true),
      sort_order: z.coerce.number().int().min(0).max(999).default(0),
    }),
  },
  branches: {
    table: "branches", label: "Branch", softDelete: true, orderBy: "id",
    view: ["branches.manage", "settings.view"], create: ["branches.manage"], update: ["branches.manage"], remove: ["branches.manage"],
    schema: z.object({
      code: z.string().trim().min(1, "Code is required").max(20).regex(/^[A-Za-z0-9_-]+$/, "Letters, numbers, dash"),
      name: z.string().trim().min(1, "Name is required").max(120),
      address: optText(500), phone: optText(40), email: optText(160), is_active: bool.default(true),
      tax_number: optText(60), manager_name: optText(120), receipt_header: optText(500), receipt_footer: optText(500),
      default_currency: z.union([z.string().trim().length(3).transform((v) => v.toUpperCase()), z.literal(""), z.null()]).optional().transform((v) => v || null),
      country: z.union([z.string().trim().regex(/^[A-Za-z]{2}$/, "Choose a country").transform((v) => v.toUpperCase()), z.literal(""), z.null()]).optional().transform((v) => v || null),
    }),
    afterCreate: async (tx, row, _d, ctx) => {
      await tx`insert into registers (branch_id, name) values (${row.id}, 'Register 1')`;
      // Branch-specific invoice/return prefixes so numbers never look alike across branches.
      for (const [t, p] of [["sale", "INV-"], ["return", "RET-"]] as const) {
        await tx`insert into document_sequences (branch_id, doc_type, prefix) values (${row.id}, ${t}, ${`${p}${String(_d.code).toUpperCase()}-`}) on conflict do nothing`;
      }
      if (!ctx.user.allBranches) await tx`insert into user_branches (user_id, branch_id) values (${ctx.user.id}, ${row.id}) on conflict do nothing`;
    },
    beforeDelete: async (tx, id) => {
      const [{ n }] = await tx`select count(*)::int as n from branches where deleted_at is null and id <> ${id}`;
      if (n === 0) throw conflict("You cannot delete the last branch.");
    },
  },
  registers: {
    table: "registers", label: "Register", softDelete: true, orderBy: "branch_id, name", branchScoped: true,
    view: ["branches.manage", "pos.sell", "registers.view"], create: ["branches.manage"], update: ["branches.manage"], remove: ["branches.manage"],
    schema: z.object({
      branch_id: z.coerce.number().int().positive(), name: z.string().trim().min(1, "Name is required").max(80), is_active: bool.default(true),
      printer_id: optId, invoice_printer_id: optId, label_printer_id: optId,
      pos_mode: z.enum(["standard", "supermarket"]).default("standard"),
    }),
    afterSave: async (tx, id, data) => {
      for (const key of ["printer_id", "invoice_printer_id", "label_printer_id"] as const) {
        if (data[key] == null) continue;
        const [p] = await tx`select branch_id from printers where id = ${data[key] as number} and deleted_at is null`;
        if (!p || Number(p.branch_id) !== Number(data.branch_id)) throw conflict("Choose printers of the same branch as the register.");
      }
    },
    beforeDelete: async (tx, id) => {
      const [o] = await tx`select 1 from register_sessions where register_id = ${id} and status = 'open'`;
      if (o) throw conflict("Close the register before deleting it.");
    },
  },
  printers: {
    table: "printers", label: "Printer", softDelete: true, orderBy: "branch_id, name", branchScoped: true,
    view: ["branches.manage", "settings.view", "pos.sell"], create: ["branches.manage", "settings.manage"], update: ["branches.manage", "settings.manage"], remove: ["branches.manage", "settings.manage"],
    schema: z.object({
      branch_id: z.coerce.number().int().positive(),
      name: z.string().trim().min(1, "Name is required").max(80),
      connection: z.enum(["browser", "network", "windows_share", "usb", "serial"]),
      address: optText(200),
      port: z.union([z.coerce.number().int().min(1).max(65535), z.null(), z.literal("").transform(() => null)]).optional().transform((v) => v ?? null),
      paper: z.enum(["58mm", "80mm", "a4", "a5", "label"]).default("80mm"),
      purpose: z.enum(["receipt", "invoice", "label"]).default("receipt"),
      copies: z.coerce.number().int().min(1).max(5).default(1),
      auto_print: z.union([z.boolean(), z.literal("true").transform(() => true), z.literal("false").transform(() => false), z.null(), z.literal("").transform(() => null)]).optional().transform((v) => v ?? null),
      template: z.union([z.enum(["classic", "compact", "modern", "elegant", "market"]), z.null(), z.literal("").transform(() => null)]).optional().transform((v) => v ?? null),
      label_width_mm: z.union([z.coerce.number().int().min(15).max(120), z.null(), z.literal("").transform(() => null)]).optional().transform((v) => v ?? null),
      label_height_mm: z.union([z.coerce.number().int().min(10).max(120), z.null(), z.literal("").transform(() => null)]).optional().transform((v) => v ?? null),
      chars_per_line: z.coerce.number().int().min(24).max(64).default(48),
      cut: bool.default(true), open_drawer: bool.default(false), print_logo: bool.default(true),
      baud_rate: z.union([z.coerce.number().int().min(1200).max(921600), z.null(), z.literal("").transform(() => null)]).optional().transform((v) => v ?? null),
      is_default: bool.default(false), is_active: bool.default(true),
    }).superRefine((v, c) => {
      if (v.connection === "network") {
        if (!v.address || !/^[A-Za-z0-9.-]{1,200}$/.test(v.address)) c.addIssue({ code: "custom", path: ["address"], message: "Enter the printer's IP address, e.g. 192.168.1.50" });
      }
      if (v.purpose === "receipt" && v.paper !== "58mm" && v.paper !== "80mm") c.addIssue({ code: "custom", path: ["paper"], message: "Receipt printers use 58 mm or 80 mm paper. Choose “A4 / A5 invoices” as the purpose for a sheet printer." });
      if (v.purpose === "invoice" && v.paper !== "a4" && v.paper !== "a5") c.addIssue({ code: "custom", path: ["paper"], message: "Invoice printers use A4 or A5 paper." });
      if (v.purpose === "label" && v.paper !== "label") c.addIssue({ code: "custom", path: ["paper"], message: "Choose “Label” paper for a label printer." });
      if (v.purpose === "label" && (!v.label_width_mm || !v.label_height_mm)) c.addIssue({ code: "custom", path: ["label_width_mm"], message: "Enter the label size in mm, e.g. 50 × 30." });
      if (v.purpose !== "receipt" && (v.connection === "network" || v.connection === "usb" || v.connection === "serial" || v.connection === "windows_share"))
        c.addIssue({ code: "custom", path: ["connection"], message: "A4/A5 and label printers print through the browser print dialog with the printer's own driver. Choose “Browser print dialog”." });
      if (v.connection === "windows_share") {
        if (!v.address || !/^\\\\[A-Za-z0-9._-]+\\[A-Za-z0-9 ._$-]+$/.test(v.address)) c.addIssue({ code: "custom", path: ["address"], message: "Enter the shared printer as \\\\COMPUTER\\PrinterShareName" });
      }
    }),
    afterSave: async (tx, id, data) => {
      if (data.connection === "network" && data.port == null) await tx`update printers set port = 9100 where id = ${id}`;
      // one default printer per branch and purpose (receipt, invoice, label)
      if (data.is_default) await tx`update printers set is_default = false where branch_id = ${data.branch_id as number} and purpose = ${data.purpose as string} and id <> ${id}`;
      await tx`update printers set updated_at = now() where id = ${id}`;
    },
    beforeDelete: async (tx, id) => {
      await tx`update registers set printer_id = null where printer_id = ${id}`;
      await tx`update registers set invoice_printer_id = null where invoice_printer_id = ${id}`;
      await tx`update registers set label_printer_id = null where label_printer_id = ${id}`;
    },
  },
  expense_categories: {
    table: "expense_categories", label: "Expense category", softDelete: true, orderBy: "name",
    view: ["expenses.view"], create: ["expenses.manage"], update: ["expenses.manage"], remove: ["expenses.manage"],
    schema: z.object({ name: z.string().trim().min(1, "Name is required").max(100), parent_id: optId }),
  },
  customers: {
    table: "customers", label: "Customer", softDelete: true, orderBy: "name",
    view: ["customers.view"], create: ["customers.create", "customers.manage"], update: ["customers.manage"], remove: ["customers.manage"],
    createOnly: ["opening_balance"],
    schema: z.object({
      name: z.string().trim().min(1, "Name is required").max(160),
      type: z.enum(["individual", "business"]).default("individual"),
      phone: optText(40), email: z.union([z.email("Enter a valid email"), z.literal(""), z.null()]).optional().transform((v) => v || null),
      address: optText(500), tax_id: optText(60),
      credit_limit: z.coerce.number().min(0).max(1e12).default(0),
      opening_balance: z.coerce.number().min(-1e12).max(1e12).default(0),
      notes: optText(2000), is_active: bool.default(true),
      price_level_id: optId,
    }),
    beforeCreate: async (tx, data) => {
      data.code = await nextCode(tx, "customers", "C");
      data.balance = data.opening_balance ?? 0;
    },
    beforeDelete: async (tx, id) => {
      const [c] = await tx`select is_walk_in, balance from customers where id = ${id}`;
      if (c?.is_walk_in) throw conflict("The walk-in customer cannot be deleted.");
      if (c && Number(c.balance) !== 0) throw conflict("This customer has an outstanding balance.");
    },
  },
  suppliers: {
    table: "suppliers", label: "Supplier", softDelete: true, orderBy: "name",
    view: ["suppliers.view"], create: ["suppliers.manage"], update: ["suppliers.manage"], remove: ["suppliers.manage"],
    createOnly: ["opening_balance"],
    schema: z.object({
      name: z.string().trim().min(1, "Name is required").max(160),
      contact_person: optText(120), phone: optText(40),
      email: z.union([z.email("Enter a valid email"), z.literal(""), z.null()]).optional().transform((v) => v || null),
      address: optText(500), tax_id: optText(60), payment_terms: optText(60),
      opening_balance: z.coerce.number().min(-1e12).max(1e12).default(0),
      notes: optText(2000), is_active: bool.default(true),
    }),
    beforeCreate: async (tx, data) => {
      data.code = await nextCode(tx, "suppliers", "S");
      data.balance = data.opening_balance ?? 0;
    },
    beforeDelete: async (tx, id) => {
      const [s] = await tx`select balance from suppliers where id = ${id}`;
      if (s && Number(s.balance) !== 0) throw conflict("This supplier has an outstanding balance.");
    },
  },
};

export function getResource(name: string) {
  const r = RESOURCES[name];
  if (!r) throw notFound("Unknown resource.");
  return r;
}

const allowed = (ctx: Ctx, perms: string[]) => perms.some((p) => can(ctx.user, p));

export async function listResource(ctx: Ctx, name: string, q?: string | null) {
  const r = getResource(name);
  if (!allowed(ctx, r.view)) throw forbidden();
  const where = [r.softDelete ? sql`deleted_at is null` : sql`true`];
  if (q) where.push(sql`name ilike ${"%" + q + "%"}`);
  if (r.branchScoped && !ctx.user.allBranches) where.push(sql`branch_id in ${sql(ctx.user.branchIds.length ? ctx.user.branchIds : [0])}`);
  const cond = where.reduce((a, b) => sql`${a} and ${b}`);
  return sql`select * from ${sql(r.table)} where ${cond} order by ${sql.unsafe(r.orderBy)} limit 1000`;
}

export async function createResource(ctx: Ctx, name: string, body: unknown) {
  const r = getResource(name);
  if (!allowed(ctx, r.create)) throw forbidden();
  const data = r.schema.parse(body) as Record<string, unknown>;
  if (r.branchScoped && !ctx.user.allBranches && !ctx.user.branchIds.includes(Number(data.branch_id))) throw forbidden();
  return sql.begin(async (tx) => {
    if (r.beforeCreate) await r.beforeCreate(tx, data, ctx);
    const cols = Object.keys(data);
    const [row] = await tx<{ id: number }[]>`insert into ${tx(r.table)} ${tx(data as never, cols)} returning id`;
    if (r.afterCreate) await r.afterCreate(tx, row, data, ctx);
    if (r.afterSave) await r.afterSave(tx, row.id, data);
    await auditCtx(ctx, { action: `${name}.create`, entity: name, entityId: row.id, after: data }, tx);
    return { id: row.id };
  });
}

export async function updateResource(ctx: Ctx, name: string, id: number, body: unknown) {
  const r = getResource(name);
  if (!allowed(ctx, r.update)) throw forbidden();
  const data = r.schema.parse(body) as Record<string, unknown>;
  for (const c of r.createOnly ?? []) delete data[c];
  if (name === "categories" && data.parent_id === id) throw conflict("A category cannot be its own parent.");
  return sql.begin(async (tx) => {
    const [before] = await tx`select * from ${tx(r.table)} where id = ${id} ${r.softDelete ? tx`and deleted_at is null` : tx``} for update`;
    if (!before) throw notFound(`${r.label} not found.`);
    if (r.branchScoped && !ctx.user.allBranches && (!ctx.user.branchIds.includes(Number(before.branch_id)) || !ctx.user.branchIds.includes(Number(data.branch_id)))) throw forbidden();
    if (name === "customers" && before.is_walk_in) data.name = before.name;
    const cols = Object.keys(data);
    await tx`update ${tx(r.table)} set ${tx(data as never, cols)} where id = ${id}`;
    if (r.afterSave) await r.afterSave(tx, id, data);
    await auditCtx(ctx, { action: `${name}.update`, entity: name, entityId: id, before, after: data }, tx);
    return { id };
  });
}

export async function deleteResource(ctx: Ctx, name: string, id: number) {
  const r = getResource(name);
  if (!allowed(ctx, r.remove)) throw forbidden();
  return sql.begin(async (tx) => {
    const [before] = await tx`select * from ${tx(r.table)} where id = ${id} for update`;
    if (!before) throw notFound(`${r.label} not found.`);
    if (r.branchScoped && !ctx.user.allBranches && !ctx.user.branchIds.includes(Number(before.branch_id))) throw forbidden();
    if (r.beforeDelete) await r.beforeDelete(tx, id);
    if (r.softDelete) {
      const hasDeletedBy = ["customers", "suppliers"].includes(r.table);
      if (hasDeletedBy) await tx`update ${tx(r.table)} set deleted_at = now(), deleted_by = ${ctx.user.id} where id = ${id}`;
      else await tx`update ${tx(r.table)} set deleted_at = now() where id = ${id}`;
    } else {
      await tx`delete from ${tx(r.table)} where id = ${id}`;
    }
    await auditCtx(ctx, { action: `${name}.delete`, entity: name, entityId: id, before }, tx);
    return { id };
  });
}
