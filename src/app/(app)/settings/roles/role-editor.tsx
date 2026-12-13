"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, ShieldCheck, Lock, Trash2 } from "lucide-react";
import { Card, CardHeader, CardBody } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input, Field, Textarea } from "@/components/ui/input";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { api, ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";

interface Role { id: number; name: string; slug: string; description: string; isSystem: boolean; users: number; permissions: string[] }
interface Perm { key: string; module: string; description: string }

export function RoleEditor({ roles, permissions }: { roles: Role[]; permissions: Perm[] }) {
  const router = useRouter();
  const [selected, setSelected] = React.useState<number | "new">(roles[0]?.id ?? "new");
  const role = selected === "new" ? null : roles.find((r) => r.id === selected) ?? null;
  const [name, setName] = React.useState(role?.name ?? "");
  const [desc, setDesc] = React.useState(role?.description ?? "");
  const [granted, setGranted] = React.useState<Set<string>>(new Set(role?.permissions ?? []));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  React.useEffect(() => {
    setName(role?.name ?? ""); setDesc(role?.description ?? ""); setGranted(new Set(role?.permissions ?? [])); setError(null);
  }, [role]);
  const locked = role?.slug === "super_admin";
  const portalOnly = role?.slug === "customer";
  const modules = Array.from(new Set(permissions.map((p) => p.module)));
  const toggle = (k: string, on: boolean) => setGranted((s) => { const n = new Set(s); if (on) n.add(k); else n.delete(k); return n; });

  async function save() {
    setBusy(true); setError(null);
    try {
      const body = { name, description: desc, permissions: Array.from(granted) };
      const res = await api<{ id: number }>(role ? "PUT" : "POST", role ? `/api/v1/roles/${role.id}` : "/api/v1/roles", body);
      toast.success(role ? "Role saved. Users with this role are affected on their next request." : "Role created");
      if (!role) setSelected(res.id);
      router.refresh();
    } catch (err) {
      const m = err instanceof ApiError ? err.message : "Could not save.";
      setError(m); toast.error(m);
    } finally { setBusy(false); }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
      <Card className="self-start">
        <CardHeader title="Roles" action={<Button size="sm" variant="outline" onClick={() => setSelected("new")}><Plus className="h-4 w-4" />New</Button>} />
        <ul className="p-2">
          {roles.map((r) => (
            <li key={r.id}>
              <button onClick={() => setSelected(r.id)} aria-current={selected === r.id || undefined}
                className={cn("flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm", selected === r.id ? "bg-brand-soft text-brand" : "hover:bg-surface-2")}>
                <span className="min-w-0 truncate font-medium">{r.name}</span>
                <span className="shrink-0 text-xs text-muted">{r.users} {r.users === 1 ? "user" : "users"}</span>
              </button>
            </li>
          ))}
          {selected === "new" && <li className="rounded-lg bg-brand-soft px-3 py-2 text-sm font-medium text-brand">New role</li>}
        </ul>
      </Card>

      <Card>
        <CardHeader title={role ? role.name : "New role"} description={locked ? "The Super Administrator always has every permission." : portalOnly ? "Customer portal users can only see their own purchases and balance." : `${granted.size} of ${permissions.length} permissions granted`}
          action={role && !role.isSystem && (
            <ConfirmAction title="Delete role" message={<>Delete the role <strong>{role.name}</strong>?{role.users > 0 && " Users still have this role, so you will need to reassign them first."}</>}
              endpoint={`/api/v1/roles/${role.id}`} method="DELETE" confirmLabel="Delete" successMessage="Role deleted"
              trigger={<Button variant="ghost" size="sm"><Trash2 className="h-4 w-4 text-danger" />Delete</Button>} />
          )} />
        <CardBody>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Role name" htmlFor="role-name" required hint={role?.isSystem ? "System role names are fixed." : undefined}>
              <Input id="role-name" value={name} disabled={role?.isSystem} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Description" htmlFor="role-desc"><Textarea id="role-desc" rows={1} value={desc} disabled={locked} onChange={(e) => setDesc(e.target.value)} /></Field>
          </div>
          {locked && <p className="mt-4 inline-flex items-center gap-2 rounded-lg bg-info-soft px-3 py-2 text-[13px] text-info"><Lock className="h-4 w-4" />This role cannot be edited.</p>}
          <div className="mt-5 grid gap-4 md:grid-cols-2">
            {modules.map((m) => {
              const list = permissions.filter((p) => p.module === m);
              const all = list.every((p) => granted.has(p.key));
              const disabled = locked || portalOnly;
              return (
                <fieldset key={m} className="rounded-lg border border-line p-3">
                  <legend className="flex w-full items-center justify-between px-1 text-[13px] font-semibold text-ink">
                    <span>{m}</span>
                  </legend>
                  {!disabled && (
                    <button type="button" onClick={() => list.forEach((p) => toggle(p.key, !all))} className="mb-1 text-xs font-medium text-brand hover:underline">
                      {all ? "Clear all" : "Select all"}
                    </button>
                  )}
                  <div className="space-y-1.5">
                    {list.map((p) => (
                      <label key={p.key} className={cn("flex items-start gap-2.5 rounded-md px-1 py-1 text-[13px]", !disabled && "cursor-pointer hover:bg-surface-2")}>
                        <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--brand)]" checked={granted.has(p.key)} disabled={disabled}
                          onChange={(e) => toggle(p.key, e.target.checked)} />
                        <span><span className="text-ink">{p.description}</span> <code className="ml-1 text-[11px] text-muted">{p.key}</code></span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              );
            })}
          </div>
          {error && <p role="alert" className="mt-4 text-[13px] text-danger">{error}</p>}
          {!locked && (
            <div className="mt-5 flex items-center justify-between gap-2 border-t border-line pt-4">
              <p className="inline-flex items-center gap-1.5 text-xs text-muted"><ShieldCheck className="h-4 w-4" />Changes are recorded in the audit log.</p>
              <Button onClick={save} loading={busy} disabled={!name.trim()}>{role ? "Save role" : "Create role"}</Button>
            </div>
          )}
          {role?.isSystem && !locked && <div className="mt-3"><Badge tone="neutral">System role</Badge></div>}
        </CardBody>
      </Card>
    </div>
  );
}
