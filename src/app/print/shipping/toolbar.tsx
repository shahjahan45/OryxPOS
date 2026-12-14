"use client";
import { Printer, X } from "lucide-react";
import { useRouter } from "next/navigation";

/** v1.7: label size picker and print button above the shipping labels (hidden on paper). */
export function ShippingToolbar({ ids, size, sizes, count }: { ids: string; size: string; sizes: { value: string; label: string }[]; count: number }) {
  const router = useRouter();
  return (
    <div className="no-print mx-auto mb-5 flex max-w-xl flex-wrap items-center justify-center gap-2 px-4 text-sm">
      <label className="flex items-center gap-2">
        <span className="text-muted">Label size</span>
        <select value={size} onChange={(e) => router.replace(`/print/shipping?ids=${ids}&size=${e.target.value}`)} data-testid="shipping-size"
          className="h-10 rounded-lg border border-line-strong bg-white px-3">
          {sizes.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </label>
      <button onClick={() => window.print()} className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand px-4 font-medium text-brand-foreground hover:bg-brand-hover"><Printer className="h-4 w-4" />Print {count > 1 ? `${count} labels` : "label"}</button>
      <button onClick={() => (window.opener ? window.close() : history.back())} className="inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-white px-4 font-medium hover:bg-surface-2"><X className="h-4 w-4" />Close</button>
      <p className="w-full text-center text-xs text-muted">Click any text on the label to correct it before printing.</p>
    </div>
  );
}
