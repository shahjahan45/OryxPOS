"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Table, Th, Td } from "@/components/ui/misc";
import { api, ApiError } from "@/lib/api-client";

interface Method { id: number; name: string; type: string; is_active: boolean; account_id: number | null }
interface Acc { id: number; name: string; is_active: boolean; branch_id: number | null }

/** Payment method → account, with a column per branch when there is more than one (empty = same as the default). */
export function MethodAccounts({ methods, overrides, accounts, branches, canEdit }: {
  methods: Method[]; overrides: { branch_id: number; method_id: number; account_id: number }[]; accounts: Acc[]; branches: { id: number; name: string }[]; canEdit: boolean;
}) {
  const [defaults, setDefaults] = React.useState<Record<number, number | null>>(() => Object.fromEntries(methods.map((m) => [m.id, m.account_id])));
  const [ov, setOv] = React.useState<Record<string, number | null>>(() => Object.fromEntries(overrides.map((o) => [`${o.branch_id}:${o.method_id}`, o.account_id])));
  const [busy, setBusy] = React.useState(false);
  const router = useRouter();
  const multi = branches.length > 1;
  const name = (id: number | null | undefined) => accounts.find((a) => a.id === id)?.name ?? "Not in any account";
  async function save() {
    setBusy(true);
    try {
      const keys = new Set([...Object.keys(ov), ...overrides.map((o) => `${o.branch_id}:${o.method_id}`)]);
      await api("PUT", "/api/v1/finance/accounts/methods", {
        defaults: Object.fromEntries(Object.entries(defaults).map(([k, v]) => [k, v ?? null])),
        overrides: [...keys].map((k) => { const [b, m] = k.split(":").map(Number); return { branch_id: b, method_id: m, account_id: ov[k] ?? null }; }),
      });
      toast.success("Saved. The cash books now follow these accounts.");
      router.refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save."); } finally { setBusy(false); }
  }
  const choices = (branchId: number | null) => accounts.filter((a) => a.is_active && (branchId === null ? true : a.branch_id === null || a.branch_id === branchId));
  return (
    <div className="space-y-3">
      <div className="-mx-5 overflow-x-auto">
        <Table>
          <thead><tr><Th>Payment method</Th><Th>{multi ? "All branches" : "Account"}</Th>{multi && branches.map((b) => <Th key={b.id}>{b.name}</Th>)}</tr></thead>
          <tbody>
            {methods.map((m) => (
              <tr key={m.id} className={m.is_active ? "" : "opacity-60"}>
                <Td><span className="font-medium">{m.name}</span>{!m.is_active && <span className="ml-1 text-xs text-muted">(off)</span>}</Td>
                <Td>
                  {canEdit ? (
                    <Select aria-label={`${m.name} account`} className="h-9 min-w-48" value={defaults[m.id] ?? ""} onChange={(e) => setDefaults((d) => ({ ...d, [m.id]: e.target.value ? Number(e.target.value) : null }))}>
                      <option value="">Not in any account</option>
                      {choices(null).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </Select>
                  ) : <span className={defaults[m.id] ? "" : "text-warning"}>{name(defaults[m.id])}</span>}
                </Td>
                {multi && branches.map((b) => {
                  const k = `${b.id}:${m.id}`;
                  return (
                    <Td key={b.id}>
                      {canEdit ? (
                        <Select aria-label={`${m.name} account at ${b.name}`} className="h-9 min-w-40" value={ov[k] ?? ""} onChange={(e) => setOv((o) => ({ ...o, [k]: e.target.value ? Number(e.target.value) : null }))}>
                          <option value="">Same as all branches</option>
                          {choices(b.id).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                        </Select>
                      ) : <span className="text-muted">{ov[k] ? name(ov[k]) : "Same"}</span>}
                    </Td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </Table>
      </div>
      {canEdit && <div className="flex justify-end"><Button loading={busy} onClick={save}>Save</Button></div>}
    </div>
  );
}
