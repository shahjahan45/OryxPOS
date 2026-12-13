"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Dialog, DialogTrigger, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Select, Field, Checkbox } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";

interface U { id: number; name: string; email: string; username: string; role_id: number; branch_ids: number[]; status: string; discount_limit_pct: number | null; commission_pct: number | null; customer_id: number | null; has_pin: boolean }

export function UserForm({ user, roles, branches, customers, trigger }: {
  user?: U; roles: { id: number; name: string; slug: string; all: boolean }[]; branches: { id: number; name: string }[]; customers: { id: number; name: string }[]; trigger: React.ReactNode;
}) {
  const router = useRouter();
  const blank = { name: "", email: "", username: "", role_id: roles.find((r) => r.slug === "cashier")?.id ?? roles[0]?.id, branch_ids: branches.length === 1 ? [branches[0].id] : [], status: "active", discount_limit_pct: "" as number | string | null, commission_pct: "" as number | string | null, customer_id: null as number | null, password: "", pin: "" };
  const [open, setOpen] = React.useState(false);
  const [v, setV] = React.useState(blank);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const role = roles.find((r) => r.id === Number(v.role_id));
  const allBranches = !!role?.all;
  const isCustomer = role?.slug === "customer";
  const set = (k: string, val: unknown) => setV((s) => ({ ...s, [k]: val }));

  function reset() {
    setErrors({});
    setV(user ? { ...blank, ...user, discount_limit_pct: user.discount_limit_pct ?? "", commission_pct: user.commission_pct ?? "", password: "", pin: "" } : blank);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setErrors({});
    try {
      const body = { ...v, role_id: Number(v.role_id), customer_id: isCustomer ? v.customer_id : null, branch_ids: v.branch_ids, discount_limit_pct: v.discount_limit_pct === "" ? null : Number(v.discount_limit_pct), commission_pct: v.commission_pct === "" || v.commission_pct == null ? null : Number(v.commission_pct) };
      await api(user ? "PUT" : "POST", user ? `/api/v1/users/${user.id}` : "/api/v1/users", body);
      toast.success(user ? "User updated" : "User created. They will set their own password at first sign-in.");
      setOpen(false); router.refresh();
    } catch (err) {
      if (err instanceof ApiError) { const fe = err.fieldErrors(); setErrors(fe); if (!Object.keys(fe).length) toast.error(err.message); else toast.error("Please fix the highlighted fields."); }
      else toast.error("Could not save.");
    } finally { setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) reset(); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      {open && (
        <DialogContent title={user ? `Edit ${user.name}` : "Add user"} description={user ? undefined : "The user must change this temporary password at first sign-in."} size="lg">
          <form onSubmit={save} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="u-name" required error={errors.name}><Input id="u-name" value={v.name} onChange={(e) => set("name", e.target.value)} /></Field>
            <Field label="Email" htmlFor="u-email" required error={errors.email}><Input id="u-email" type="email" value={v.email} onChange={(e) => set("email", e.target.value)} /></Field>
            <Field label="Username" htmlFor="u-username" required error={errors.username}><Input id="u-username" autoComplete="off" value={v.username} onChange={(e) => set("username", e.target.value)} /></Field>
            <Field label="Role" htmlFor="u-role" required error={errors.role_id}>
              <Select id="u-role" value={String(v.role_id)} onChange={(e) => set("role_id", Number(e.target.value))}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select>
            </Field>
            <Field label={user ? "New password (leave blank to keep)" : "Temporary password"} htmlFor="u-password" required={!user} error={errors.password} hint="At least 8 characters with a letter and a number.">
              <Input id="u-password" type="password" autoComplete="new-password" value={v.password} onChange={(e) => set("password", e.target.value)} />
            </Field>
            <Field label={user?.has_pin ? "New PIN (leave blank to keep)" : "Approval PIN (optional)"} htmlFor="u-pin" error={errors.pin} hint="4–8 digits. Lets managers approve discounts and returns at the till.">
              <Input id="u-pin" inputMode="numeric" autoComplete="off" value={v.pin} onChange={(e) => set("pin", e.target.value.replace(/\D/g, "").slice(0, 8))} />
            </Field>
            <Field label="Discount limit (%)" htmlFor="u-disc" error={errors.discount_limit_pct} hint="Blank = use the store default.">
              <Input id="u-disc" type="number" min={0} max={100} step="0.01" className="text-right" value={v.discount_limit_pct ?? ""} onChange={(e) => set("discount_limit_pct", e.target.value)} />
            </Field>
            <Field label="Commission (%)" htmlFor="u-comm" error={errors.commission_pct} hint="Blank = category or default rate (Settings > Commissions).">
              <Input id="u-comm" type="number" min={0} max={100} step="0.01" className="text-right" value={v.commission_pct ?? ""} onChange={(e) => set("commission_pct", e.target.value)} />
            </Field>
            <Field label="Status" htmlFor="u-status">
              <Select id="u-status" value={v.status} onChange={(e) => set("status", e.target.value)}><option value="active">Active</option><option value="inactive">Inactive (cannot sign in)</option></Select>
            </Field>
            {isCustomer && (
              <Field label="Linked customer" htmlFor="u-cust" required error={errors.customer_id} className="sm:col-span-2" hint="The portal shows this customer’s purchases and balance only.">
                <Select id="u-cust" value={v.customer_id ?? ""} onChange={(e) => set("customer_id", e.target.value ? Number(e.target.value) : null)}>
                  <option value="">Choose a customer…</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
            )}
            {!isCustomer && (
              <fieldset className="sm:col-span-2">
                <legend className="mb-1.5 text-[13px] font-medium text-ink">Branch access</legend>
                {allBranches ? <p className="text-[13px] text-muted">This role can access every branch.</p> : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {branches.map((b) => (
                      <Checkbox key={b.id} label={b.name} checked={v.branch_ids.includes(b.id)}
                        onChange={(e) => set("branch_ids", e.target.checked ? [...v.branch_ids, b.id] : v.branch_ids.filter((x) => x !== b.id))} />
                    ))}
                  </div>
                )}
                {errors.branch_ids && <p className="mt-1 text-xs text-danger">{errors.branch_ids}</p>}
              </fieldset>
            )}
            <div className="flex justify-end gap-2 border-t border-line pt-4 sm:col-span-2">
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" loading={busy}>{user ? "Save changes" : "Create user"}</Button>
            </div>
          </form>
        </DialogContent>
      )}
    </Dialog>
  );
}
