"use client";
import * as React from "react";
import * as D from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { Search, Receipt, Package, Users, Building2, Truck, CornerDownLeft, ArrowUp, ArrowDown, Loader2, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api-client";
import { useApp, useMoney } from "./app-context";
import { navPages } from "./nav";

type Tab = "all" | "pages" | "products" | "sales" | "customers" | "more";
interface Hit { id: string; tab: Exclude<Tab, "all">; group: string; icon: LucideIcon; title: string; sub?: string; right?: string; href: string }
type Row = Record<string, string | number | null>;
interface SearchResult { sales: Row[]; products: Row[]; customers: Row[]; suppliers: Row[]; purchases: Row[] }

const TABS: { key: Tab; label: string }[] = [
  { key: "all", label: "All" }, { key: "pages", label: "Pages" }, { key: "products", label: "Products" },
  { key: "sales", label: "Sales" }, { key: "customers", label: "Customers" }, { key: "more", label: "Suppliers & purchases" },
];

/** Ctrl+K: jump to any page, product, invoice, customer, supplier or purchase from anywhere in the back office. */
export function CommandPalette({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const { user } = useApp();
  const money = useMoney();
  const [q, setQ] = React.useState("");
  const [tab, setTab] = React.useState<Tab>("all");
  const [res, setRes] = React.useState<SearchResult | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [sel, setSel] = React.useState(0);
  const listRef = React.useRef<HTMLDivElement>(null);
  const pages = React.useMemo(() => navPages(user.permissions), [user.permissions]);

  React.useEffect(() => { if (open) { setQ(""); setTab("all"); setRes(null); setSel(0); } }, [open]);
  React.useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setRes(null); setLoading(false); return; }
    setLoading(true);
    const ctl = { stale: false };
    const t = setTimeout(async () => {
      try { const r = await api<SearchResult>("GET", `/api/v1/search?q=${encodeURIComponent(term)}&limit=8`); if (!ctl.stale) setRes(r); }
      catch { if (!ctl.stale) setRes(null); }
      finally { if (!ctl.stale) setLoading(false); }
    }, 180);
    return () => { ctl.stale = true; clearTimeout(t); };
  }, [q]);

  const hits = React.useMemo<Hit[]>(() => {
    const term = q.trim().toLowerCase();
    const out: Hit[] = pages
      .filter((p) => !term || p.label.toLowerCase().includes(term) || p.section.toLowerCase().includes(term))
      .slice(0, term ? 8 : 12)
      .map((p) => ({ id: `p:${p.href}:${p.label}`, tab: "pages", group: "Pages", icon: p.icon, title: p.label, sub: p.section, href: p.href }));
    if (res) {
      for (const r of res.products) out.push({ id: `pr:${r.id}`, tab: "products", group: "Products", icon: Package, title: String(r.name), sub: [r.sku, r.barcode].filter(Boolean).join(" · "), right: `${money(r.selling_price)} · ${Number(r.qty)} in stock`, href: `/products/${r.id}` });
      for (const r of res.sales) out.push({ id: `s:${r.id}`, tab: "sales", group: "Sales", icon: Receipt, title: String(r.invoice_no), sub: `${r.customer} · ${new Date(String(r.created_at)).toLocaleString()}`, right: money(r.grand_total), href: `/sales/${r.id}` });
      for (const r of res.customers) out.push({ id: `c:${r.id}`, tab: "customers", group: "Customers", icon: Users, title: String(r.name), sub: [r.code, r.phone, r.email].filter(Boolean).join(" · "), right: Number(r.balance) ? `Owes ${money(r.balance)}` : undefined, href: `/customers/${r.id}` });
      for (const r of res.suppliers) out.push({ id: `su:${r.id}`, tab: "more", group: "Suppliers", icon: Building2, title: String(r.name), sub: [r.code, r.phone].filter(Boolean).join(" · "), href: `/suppliers/${r.id}` });
      for (const r of res.purchases) out.push({ id: `pu:${r.id}`, tab: "more", group: "Purchases", icon: Truck, title: String(r.ref_no), sub: String(r.supplier), right: money(r.grand_total), href: `/purchases/${r.id}` });
    }
    return out;
  }, [pages, res, q, money]);
  const counts = React.useMemo(() => {
    const c: Record<Tab, number> = { all: hits.length, pages: 0, products: 0, sales: 0, customers: 0, more: 0 };
    for (const h of hits) c[h.tab]++;
    return c;
  }, [hits]);
  const shown = tab === "all" ? hits : hits.filter((h) => h.tab === tab);
  React.useEffect(() => setSel(0), [q, tab]);
  React.useEffect(() => { listRef.current?.querySelector<HTMLElement>(`[data-idx="${sel}"]`)?.scrollIntoView({ block: "nearest" }); }, [sel]);

  const go = (h?: Hit) => {
    if (!h) { if (q.trim().length >= 2) { onOpenChange(false); router.push(`/search?q=${encodeURIComponent(q.trim())}`); } return; }
    onOpenChange(false);
    router.push(h.href);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(shown.length - 1, s + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); go(shown[sel]); }
    else if (e.key === "Tab") {
      e.preventDefault();
      const i = TABS.findIndex((t) => t.key === tab);
      setTab(TABS[(i + (e.shiftKey ? TABS.length - 1 : 1)) % TABS.length].key);
    }
  };

  let lastGroup = "";
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[60] bg-slate-950/55 backdrop-blur-sm data-[state=open]:animate-fade-in" />
        <D.Content onKeyDown={onKey} aria-label="Search everything"
          className="fixed left-1/2 top-[10vh] z-[60] flex max-h-[76vh] w-[calc(100vw-1.5rem)] max-w-2xl -translate-x-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl data-[state=open]:animate-pop-in">
          <D.Title className="sr-only">Search everything</D.Title>
          <D.Description className="sr-only">Type to search pages, products, invoices, customers and suppliers.</D.Description>
          <div className="flex items-center gap-3 border-b border-line px-4">
            {loading ? <Loader2 className="h-5 w-5 shrink-0 animate-spin text-brand" /> : <Search className="h-5 w-5 shrink-0 text-muted" />}
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search pages, products, invoices, customers…"
              className="h-14 min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-muted focus:outline-none" aria-label="Search" role="combobox" aria-expanded aria-controls="cmdk-list" aria-activedescendant={shown[sel] ? `cmdk-${sel}` : undefined} />
            <kbd className="rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] text-muted">Esc</kbd>
          </div>
          <div className="scroll-thin flex gap-1 overflow-x-auto border-b border-line px-3 py-2" role="tablist">
            {TABS.map((t) => (
              <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} onClick={() => setTab(t.key)}
                className={cn("press inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-medium transition-colors",
                  tab === t.key ? "bg-brand text-brand-foreground" : "text-muted hover:bg-surface-2 hover:text-ink")}>
                {t.label}
                <span className={cn("rounded-full px-1.5 text-[10.5px] tabular-nums", tab === t.key ? "bg-black/15" : "bg-surface-2")}>{counts[t.key]}</span>
              </button>
            ))}
          </div>
          <div ref={listRef} id="cmdk-list" role="listbox" className="scroll-thin min-h-0 flex-1 overflow-y-auto p-2">
            {shown.length === 0 ? (
              <div className="px-4 py-12 text-center text-sm text-muted">
                {q.trim().length < 2 ? "Type at least 2 letters to search products, invoices and people." : loading ? "Searching…" : <>No matches for “{q.trim()}”. Press Enter to open the full search.</>}
              </div>
            ) : shown.map((h, i) => {
              const header = h.group !== lastGroup ? (lastGroup = h.group) : null;
              return (
                <React.Fragment key={h.id}>
                  {header && <div className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-muted first:pt-1">{header}</div>}
                  <button type="button" id={`cmdk-${i}`} data-idx={i} role="option" aria-selected={sel === i} onMouseMove={() => setSel(i)} onClick={() => go(h)}
                    className={cn("flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-100", sel === i ? "bg-brand-soft" : "hover:bg-surface-2")}>
                    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors", sel === i ? "border-brand/30 bg-surface text-brand" : "border-line bg-surface-2 text-muted")}><h.icon className="h-[18px] w-[18px]" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-ink">{h.title}</span>
                      {h.sub && <span className="block truncate text-xs text-muted">{h.sub}</span>}
                    </span>
                    {h.right && <span className="shrink-0 text-right text-[12.5px] tabular-nums text-muted">{h.right}</span>}
                    {sel === i && <CornerDownLeft className="h-4 w-4 shrink-0 text-brand" aria-hidden />}
                  </button>
                </React.Fragment>
              );
            })}
          </div>
          <div className="flex items-center gap-4 border-t border-line bg-surface-2/60 px-4 py-2 text-[11.5px] text-muted">
            <span className="inline-flex items-center gap-1"><kbd className="kbd"><CornerDownLeft className="h-3 w-3" /></kbd> Open</span>
            <span className="inline-flex items-center gap-1"><kbd className="kbd"><ArrowUp className="h-3 w-3" /></kbd><kbd className="kbd"><ArrowDown className="h-3 w-3" /></kbd> Move</span>
            <span className="inline-flex items-center gap-1"><kbd className="kbd">Tab</kbd> Switch tab</span>
            <span className="ml-auto inline-flex items-center gap-1"><kbd className="kbd">Esc</kbd> Close</span>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
