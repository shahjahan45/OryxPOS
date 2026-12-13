"use client";
import * as React from "react";
import { Printer, X } from "lucide-react";
import { BarcodeSvg } from "@/components/shared/barcode";

interface Item { id: number; name: string; code: string; price: string; qty: number }

interface Layout { label: string; cols: number; w: string; h: string; page: string; roll: boolean }
const BASE: Record<string, Layout> = {
  a4_40: { label: "A4 · 40 per sheet (52.5 × 29.7 mm)", cols: 4, w: "52.5mm", h: "29.7mm", page: "A4", roll: false },
  a4_24: { label: "A4 · 24 per sheet (70 × 37 mm)", cols: 3, w: "70mm", h: "37mm", page: "A4", roll: false },
  roll: { label: "Label printer roll (50 × 30 mm)", cols: 1, w: "50mm", h: "30mm", page: "50mm 30mm", roll: true },
};
export interface LabelPrinter { id: number; name: string; width_mm: number; height_mm: number; is_default: boolean }

/** Printable barcode labels. Quantities can be changed before printing. Label printers from Settings > Printers appear as roll sizes. */
export function LabelSheet({ items, business, printers = [] }: { items: Item[]; business: string; printers?: LabelPrinter[] }) {
  const LAYOUTS: Record<string, Layout> = {
    ...Object.fromEntries(printers.map((p) => [`p${p.id}`, { label: `${p.name} (${p.width_mm} × ${p.height_mm} mm)`, cols: 1, w: `${p.width_mm}mm`, h: `${p.height_mm}mm`, page: `${p.width_mm}mm ${p.height_mm}mm`, roll: true }])),
    ...BASE,
  };
  const def = printers.find((p) => p.is_default) ?? printers[0];
  const [qty, setQty] = React.useState<Record<number, number>>(() => Object.fromEntries(items.map((i) => [i.id, i.qty])));
  const [layout, setLayout] = React.useState<string>(def ? `p${def.id}` : "a4_40");
  const [showName, setShowName] = React.useState(true);
  const [showPrice, setShowPrice] = React.useState(true);
  const [skip, setSkip] = React.useState(0);
  const L = LAYOUTS[layout];
  const labels = items.flatMap((i) => Array.from({ length: Math.max(0, qty[i.id] ?? 0) }, () => i));
  const total = labels.length;
  return (
    <div className="min-h-dvh bg-surface-2 py-6 print:bg-white print:p-0">
      <style>{`@media print { @page { size: ${L.page}; margin: ${"0"}; } }`}</style>
      <div className="no-print mx-auto mb-5 max-w-[210mm] space-y-3 rounded-lg border border-line bg-surface p-4 text-sm">
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1"><span className="text-xs text-muted">Layout</span>
            <select value={layout} onChange={(e) => setLayout(e.target.value)} className="h-9 rounded-md border border-line-strong bg-surface px-2">{Object.entries(LAYOUTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
          {!L.roll && <label className="grid gap-1"><span className="text-xs text-muted">Skip used labels</span><input type="number" min={0} max={39} value={skip} onChange={(e) => setSkip(Math.max(0, Number(e.target.value) || 0))} className="h-9 w-20 rounded-md border border-line-strong px-2 text-right" /></label>}
          <label className="flex h-9 items-center gap-1.5"><input type="checkbox" checked={showName} onChange={(e) => setShowName(e.target.checked)} />Name</label>
          <label className="flex h-9 items-center gap-1.5"><input type="checkbox" checked={showPrice} onChange={(e) => setShowPrice(e.target.checked)} />Price</label>
          <div className="ml-auto flex gap-2">
            <button onClick={() => window.print()} disabled={!total} className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand px-4 font-medium text-brand-foreground hover:bg-brand-hover disabled:opacity-50"><Printer className="h-4 w-4" />Print {total} label{total === 1 ? "" : "s"}</button>
            <button onClick={() => (window.opener ? window.close() : history.back())} className="inline-flex h-9 items-center gap-2 rounded-lg border border-line-strong px-3 hover:bg-surface-2"><X className="h-4 w-4" />Close</button>
          </div>
        </div>
        {items.length === 0 ? <p className="text-muted">No products selected.</p> : (
          <ul className="grid gap-1.5 sm:grid-cols-2">{items.map((i) => (
            <li key={i.id} className="flex items-center gap-2"><input aria-label={`Labels for ${i.name}`} type="number" min={0} max={500} value={qty[i.id] ?? 0} onChange={(e) => setQty((q) => ({ ...q, [i.id]: Math.max(0, Math.min(500, Number(e.target.value) || 0)) }))} className="h-8 w-20 rounded-md border border-line-strong px-2 text-right" /><span className="truncate">{i.name}</span></li>
          ))}</ul>
        )}
      </div>
      <div className="mx-auto bg-white shadow print:shadow-none" style={{ width: L.roll ? L.w : "210mm" }}>
        <div className="grid" style={{ gridTemplateColumns: `repeat(${L.cols}, ${L.w})` }}>
          {!L.roll && Array.from({ length: skip }, (_, k) => <div key={`s${k}`} style={{ width: L.w, height: L.h }} />)}
          {labels.map((i, k) => (
            <div key={k} className="flex flex-col items-center justify-center overflow-hidden px-1 text-center text-black" style={{ width: L.w, height: L.h, breakInside: "avoid", pageBreakAfter: L.roll ? "always" : undefined }}>
              {showName && <p className="line-clamp-2 w-full text-[8pt] font-medium leading-tight">{i.name}</p>}
              <div className="max-w-full [&>svg]:max-w-full"><BarcodeSvg value={i.code} height={layout === "a4_24" ? 34 : 24} width={1.1} fontSize={9} /></div>
              {showPrice && <p className="text-[10pt] font-bold leading-none">{i.price}</p>}
            </div>
          ))}
        </div>
      </div>
      <p className="no-print mx-auto mt-3 max-w-[210mm] text-center text-xs text-muted">{business} · Print at 100% scale (no “fit to page”) so labels line up with the sheet.</p>
    </div>
  );
}
