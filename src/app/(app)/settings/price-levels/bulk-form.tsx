"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Select, Field, Checkbox } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";

export function BulkLevelPrices({ levels, categories }: { levels: { id: number; name: string }[]; categories: { id: number; name: string }[] }) {
  const router = useRouter();
  const [level, setLevel] = React.useState(levels[0]?.id ? String(levels[0].id) : "");
  const [pct, setPct] = React.useState("10");
  const [cat, setCat] = React.useState("");
  const [round, setRound] = React.useState("0.05");
  const [overwrite, setOverwrite] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  if (!levels.length) return <p className="text-sm text-muted">Add a price level first (for example Wholesale).</p>;
  async function go(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ count: number }>("POST", "/api/v1/price-levels/bulk", { level_id: Number(level), percent_off: Number(pct), category_id: cat || null, round_to: Number(round) || 0, overwrite });
      toast.success(`${r.count.toLocaleString()} prices set`);
      router.refresh();
    } catch (err) { toast.error(err instanceof ApiError ? err.message : "Could not set the prices."); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={go} className="grid gap-3 sm:grid-cols-2">
      <Field label="Price level" htmlFor="bl-l"><Select id="bl-l" value={level} onChange={(e) => setLevel(e.target.value)}>{levels.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
      <Field label="Percent off the selling price" htmlFor="bl-p" hint="Negative = more than the selling price"><Input id="bl-p" type="number" step="0.01" value={pct} onChange={(e) => setPct(e.target.value)} /></Field>
      <Field label="Category" htmlFor="bl-c"><Select id="bl-c" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All products</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
      <Field label="Round to" htmlFor="bl-r" hint="e.g. 0.05, 0.25 or 1"><Input id="bl-r" type="number" step="0.01" min={0} value={round} onChange={(e) => setRound(e.target.value)} /></Field>
      <div className="sm:col-span-2"><Checkbox label="Replace prices already set for this level" checked={overwrite} onChange={(e) => setOverwrite((e.target as HTMLInputElement).checked)} /></div>
      <div className="sm:col-span-2"><Button type="submit" loading={busy}>Set prices</Button></div>
    </form>
  );
}
