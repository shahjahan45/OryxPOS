"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, Th, Td } from "@/components/ui/misc";
import { api, ApiError } from "@/lib/api-client";

export function CategoryRates({ rows, canEdit }: { rows: { id: number; name: string; pct: string }[]; canEdit: boolean }) {
  const [vals, setVals] = React.useState(() => Object.fromEntries(rows.map((r) => [r.id, r.pct])) as Record<number, string>);
  const [busy, setBusy] = React.useState(false);
  const router = useRouter();
  const dirty = rows.some((r) => vals[r.id] !== r.pct);
  const bad = Object.values(vals).some((v) => v !== "" && !(Number(v) >= 0 && Number(v) <= 100));
  async function save() {
    setBusy(true);
    try {
      await api("PUT", "/api/v1/commissions/categories", { rates: rows.filter((r) => vals[r.id] !== r.pct).map((r) => ({ id: r.id, pct: vals[r.id] === "" ? null : Number(vals[r.id]) })) });
      toast.success("Category rates saved"); router.refresh();
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not save."); } finally { setBusy(false); }
  }
  return (
    <Card>
      <CardHeader title="Category rates" description="Blank = use the person's rate or the default." action={canEdit && <Button size="sm" disabled={!dirty || bad} loading={busy} onClick={save}>Save</Button>} />
      {rows.length === 0 ? <p className="px-5 pb-5 text-sm text-muted">No categories yet.</p> : (
        <Table><thead><tr><Th>Category</Th><Th align="right">Rate (%)</Th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}><Td>{r.name}</Td><Td align="right">
              <Input aria-label={`Commission rate for ${r.name}`} type="number" min={0} max={100} step="0.01" disabled={!canEdit} value={vals[r.id]} onChange={(e) => setVals((v) => ({ ...v, [r.id]: e.target.value }))} className="ml-auto h-8 w-24 text-right" />
            </Td></tr>
          ))}</tbody></Table>
      )}
    </Card>
  );
}
