import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { sql } from "@/server/db";
import type { Ctx, CurrentUser } from "@/server/auth";
import { checkoutSchema } from "@/lib/schemas";
import { createProduct } from "@/server/services/inventory";
import { productSchema } from "@/lib/schemas";

export const uuid = () => crypto.randomUUID();

/** Builds a request context exactly like the session loader does (real role permissions, real branch list). */
export async function ctxFor(userId: number, branchId?: number): Promise<Ctx> {
  const [u] = await sql`select u.*, r.name as role_name, r.slug as role_slug from users u join roles r on r.id = u.role_id where u.id = ${userId}`;
  const perms = (await sql`select p.key from role_permissions rp join permissions p on p.id = rp.permission_id where rp.role_id = ${u.role_id}`).map((p) => p.key as string);
  const all = u.role_slug === "super_admin" || perms.includes("branches.all");
  const branchIds = all
    ? (await sql`select id from branches where deleted_at is null`).map((b) => b.id as number)
    : (await sql`select branch_id from user_branches where user_id = ${userId}`).map((b) => b.branch_id as number);
  const user: CurrentUser = {
    id: u.id, name: u.name, email: u.email, username: u.username, roleId: u.role_id, roleName: u.role_name, roleSlug: u.role_slug,
    permissions: u.role_slug === "super_admin" ? (await sql`select key from permissions`).map((p) => p.key as string) : perms,
    branchIds, allBranches: all, activeBranchId: branchId ?? branchIds[0], mustChangePassword: false, customerId: u.customer_id,
    discountLimitPct: u.discount_limit_pct == null ? null : Number(u.discount_limit_pct), sessionId: "test", totpEnabled: false, mfaSetupRequired: false, preferences: {},
  };
  return { user, branchId: branchId ?? branchIds[0], ip: "127.0.0.1", userAgent: "vitest" };
}

export async function makeUser(username: string, roleSlug: string, branchIds: number[], extra: { pin?: string; limit?: number; customerId?: number } = {}) {
  const [r] = await sql`select id from roles where slug = ${roleSlug}`;
  const [u] = await sql`insert into users (name, email, username, password_hash, pin_hash, role_id, must_change_password, discount_limit_pct, customer_id)
    values (${username}, ${username + "@test.local"}, ${username}, ${await bcrypt.hash("Test@12345", 4)}, ${extra.pin ? await bcrypt.hash(extra.pin, 4) : null},
      ${r.id}, false, ${extra.limit ?? null}, ${extra.customerId ?? null}) returning id`;
  for (const b of branchIds) await sql`insert into user_branches values (${u.id}, ${b})`;
  return u.id as number;
}

export async function mainBranch() {
  const [b] = await sql`select id from branches where code = 'MAIN'`;
  return b.id as number;
}
export async function method(type: string) {
  const [m] = await sql`select id from payment_methods where type = ${type} order by id limit 1`;
  return m.id as number;
}
export async function stock(productId: number, branchId: number) {
  const [s] = await sql`select quantity from stock_levels where product_id = ${productId} and branch_id = ${branchId}`;
  return Number(s?.quantity ?? 0);
}
export async function ledger(productId: number, branchId: number) {
  const [s] = await sql`select coalesce(sum(qty_change),0) as q from stock_movements where product_id = ${productId} and branch_id = ${branchId}`;
  return Number(s.q);
}

export async function product(ctx: Ctx, name: string, price: number, opts: { cost?: number; stock?: number; taxRate?: number } = {}) {
  const [tax] = await sql`select id from tax_rates where rate = ${opts.taxRate ?? 0} order by id limit 1`;
  const p = await createProduct(ctx, productSchema.parse({ name, selling_price: price, cost_price: opts.cost ?? price / 2, tax_rate_id: tax?.id, opening_stock: opts.stock ?? 0 }));
  return p.id as number;
}

export function cart(registerId: number, lines: { product_id: number; qty: number; discount_type?: "percent" | "fixed"; discount_value?: number }[], extra: Record<string, unknown> = {}) {
  return checkoutSchema.parse({ client_uuid: uuid(), register_id: registerId, lines, ...extra });
}
