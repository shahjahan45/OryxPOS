"use client";
import * as React from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api-client";
import { useMoney } from "@/components/app/app-context";
import { formatQty } from "@/lib/format";

export interface PickedProduct { id: number; name: string; sku: string; barcode: string | null; selling_price: number; cost_price: number | null; tax_rate: number; stock: number; track_stock: boolean; track_batches?: boolean; unit: string | null; allow_decimal: boolean }

export function ProductPicker({ onPick, placeholder = "Search product by name, SKU or scan barcode" }: { onPick: (p: PickedProduct) => void; placeholder?: string }) {
  const [q, setQ] = React.useState("");
  const [rows, setRows] = React.useState<PickedProduct[]>([]);
  const [open, setOpen] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const money = useMoney();
  React.useEffect(() => {
    if (!q.trim()) { setRows([]); return; }
    const t = setTimeout(async () => {
      try { const r = await api<PickedProduct[]>("GET", `/api/v1/products/search?q=${encodeURIComponent(q.trim())}`); setRows(r); setActive(0); setOpen(true); } catch { setRows([]); }
    }, 180);
    return () => clearTimeout(t);
  }, [q]);
  const pick = (p: PickedProduct) => { onPick({ ...p, selling_price: Number(p.selling_price), cost_price: p.cost_price == null ? null : Number(p.cost_price), tax_rate: Number(p.tax_rate), stock: Number(p.stock) }); setQ(""); setRows([]); setOpen(false); };
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="pl-9" aria-label="Find product" role="combobox" aria-expanded={open} aria-controls="pp-list"
        onBlur={() => setTimeout(() => setOpen(false), 150)} onFocus={() => rows.length && setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(rows.length - 1, a + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          else if (e.key === "Enter") { e.preventDefault(); if (rows[active]) pick(rows[active]); }
          else if (e.key === "Escape") setOpen(false);
        }} />
      {open && rows.length > 0 && (
        <ul id="pp-list" role="listbox" className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-line bg-surface py-1 shadow-lg">
          {rows.map((p, i) => (
            <li key={p.id} role="option" aria-selected={i === active}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)} className={"flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm " + (i === active ? "bg-surface-2" : "hover:bg-surface-2")}>
                <span className="min-w-0"><span className="block truncate font-medium">{p.name}</span><span className="text-xs text-muted">{p.sku}{p.barcode ? ` · ${p.barcode}` : ""}</span></span>
                <span className="shrink-0 text-right text-xs"><span className="num block font-medium">{money(p.selling_price)}</span>{p.track_stock && <span className="text-muted">Stock {formatQty(p.stock)}</span>}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
