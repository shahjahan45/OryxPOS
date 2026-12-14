"use client";
import * as React from "react";
import { Search, Package, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api-client";
import { formatMoney, formatQty, type CurrencyFmt } from "@/lib/format";
import type { CatProduct } from "../types";

interface Page { rows: CatProduct[]; total: number; page: number; pages: number; per: number }

/**
 * Manual product search for the supermarket till. Searches on the server (name, SKU, barcode),
 * 20 results per page, debounced while typing. Keyboard: ↑ ↓ choose, Enter add, PgUp/PgDn page, Esc close.
 */
export function ProductSearchDialog({ open, onOpenChange, initial, onPick, currency, categories, showImages, toDisplay = (v) => v }: {
  open: boolean; onOpenChange: (o: boolean) => void; initial: string; onPick: (p: CatProduct) => void; currency: CurrencyFmt;
  /** v1.6: converts a main-currency price into the till's currency. */
  toDisplay?: (v: number) => number;
  categories: { id: number; name: string; parent_id: number | null }[]; showImages?: boolean;
}) {
  const [q, setQ] = React.useState("");
  const [cat, setCat] = React.useState<number | null>(null);
  const [page, setPage] = React.useState(1);
  const [data, setData] = React.useState<Page | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [sel, setSel] = React.useState(0);
  const listRef = React.useRef<HTMLUListElement>(null);
  const reqId = React.useRef(0);

  React.useEffect(() => { if (open) { setQ(initial); setCat(null); setPage(1); setSel(0); } }, [open, initial]);

  React.useEffect(() => {
    if (!open) return;
    const id = ++reqId.current;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ q, page: String(page), per: "20" });
        if (cat) params.set("category", String(cat));
        const r = await api<Page>("GET", `/api/v1/pos/products?${params}`);
        if (id !== reqId.current) return; // a newer search is on its way
        setData(r); setError(null); setSel(0);
      } catch (e) {
        if (id === reqId.current) setError((e as Error).message || "Search failed");
      } finally {
        if (id === reqId.current) setLoading(false);
      }
    }, q ? 180 : 0);
    return () => clearTimeout(t);
  }, [open, q, cat, page]);

  React.useEffect(() => { listRef.current?.querySelector<HTMLElement>(`[data-idx="${sel}"]`)?.scrollIntoView({ block: "nearest" }); }, [sel]);

  const rows = data?.rows ?? [];
  const pick = (p: CatProduct | undefined) => { if (p) onPick(p); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(rows.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); pick(rows[sel]); }
    else if (e.key === "PageDown") { e.preventDefault(); if (data && page < data.pages) setPage(page + 1); }
    else if (e.key === "PageUp") { e.preventDefault(); if (page > 1) setPage(page - 1); }
  };
  const top = categories.filter((c) => !c.parent_id);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open && (
        <DialogContent title="Find a product" description="Type a name, SKU or part of a barcode. ↑ ↓ to choose, Enter to add." size="xl" className="sm:max-w-[860px]">
          <div className="space-y-3" onKeyDown={onKey}>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" aria-hidden />
              <Input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="e.g. milk, 4791234, SKU-0042" aria-label="Search products"
                className="h-12 rounded-xl pl-11 pr-10 text-base" autoComplete="off" />
              {loading && <Loader2 className="absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted" aria-label="Searching" />}
            </div>
            {top.length > 0 && (
              <div className="scroll-thin -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5" role="tablist" aria-label="Categories">
                {[{ id: 0, name: "All" }, ...top].map((c) => {
                  const on = (cat ?? 0) === c.id;
                  return (
                    <button key={c.id} type="button" role="tab" aria-selected={on} onClick={() => { setCat(c.id || null); setPage(1); }}
                      className={cn("press h-8 shrink-0 rounded-full border px-3 text-[12.5px] font-medium transition-colors", on ? "border-brand bg-brand text-brand-foreground" : "border-line hover:bg-surface-2")}>{c.name}</button>
                  );
                })}
              </div>
            )}
            <div className="min-h-[340px] rounded-xl border border-line">
              {error ? (
                <p className="p-6 text-center text-sm text-danger">{error}</p>
              ) : rows.length === 0 && !loading ? (
                <div className="flex h-[340px] flex-col items-center justify-center text-center text-muted"><Package className="mb-2 h-9 w-9 opacity-40" /><p>No products match “{q}”.</p></div>
              ) : (
                <ul ref={listRef} role="listbox" aria-label="Products" className={cn("scroll-thin max-h-[52vh] divide-y divide-line overflow-y-auto transition-opacity duration-150", loading && "opacity-60")}>
                  {rows.map((p, i) => {
                    const out = p.track_stock && p.stock <= 0;
                    return (
                      <li key={p.id} data-idx={i} role="option" aria-selected={i === sel}>
                        <button type="button" onMouseEnter={() => setSel(i)} onClick={() => pick(p)}
                          className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors", i === sel ? "bg-brand-soft" : "hover:bg-surface-2")}>
                          {showImages && (p.image_url
                            // eslint-disable-next-line @next/next/no-img-element
                            ? <img src={p.image_url} alt="" loading="lazy" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                            : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-xs font-bold uppercase text-muted">{p.name.slice(0, 2)}</span>)}
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-medium">{p.name}</span>
                            <span className="block truncate font-mono text-xs text-muted">{p.barcode ?? "no barcode"} · {p.sku}{p.brand ? ` · ${p.brand}` : ""}</span>
                          </span>
                          <span className={cn("num w-24 shrink-0 text-right text-xs", out ? "font-semibold text-danger" : "text-muted")}>
                            {p.track_stock ? (out ? "Out of stock" : `${formatQty(p.stock)} ${p.unit}`) : "—"}
                          </span>
                          <span className="num w-24 shrink-0 text-right text-[15px] font-bold">{formatMoney(toDisplay(Number(p.price)), currency)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            <div className="flex items-center justify-between text-xs text-muted">
              <span className="num">{data ? `${data.total.toLocaleString()} product${data.total === 1 ? "" : "s"}` : " "}</span>
              <div className="flex items-center gap-1">
                <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="press inline-flex h-8 items-center gap-1 rounded-lg border border-line px-2 disabled:opacity-40" aria-label="Previous page (Page Up)"><ChevronLeft className="h-4 w-4" />PgUp</button>
                <span className="num px-2">Page {page} of {data?.pages ?? 1}</span>
                <button type="button" disabled={!data || page >= data.pages} onClick={() => setPage(page + 1)} className="press inline-flex h-8 items-center gap-1 rounded-lg border border-line px-2 disabled:opacity-40" aria-label="Next page (Page Down)">PgDn<ChevronRight className="h-4 w-4" /></button>
              </div>
            </div>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
