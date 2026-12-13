"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, Printer, X } from "lucide-react";
import { cn } from "@/lib/utils";

const FORMATS = [{ v: "thermal", l: "Receipt" }, { v: "a5", l: "A5" }, { v: "a4", l: "A4" }] as const;

export function PrintTrigger({ saleId, format, auto, canPdf }: { saleId: number; format: "thermal" | "a4" | "a5"; auto: boolean; canPdf: boolean }) {
  const logged = React.useRef(false);
  const router = useRouter();
  const print = React.useCallback(async () => {
    if (!logged.current) {
      logged.current = true;
      await fetch(`/api/v1/sales/${saleId}/prints`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ format }) }).catch(() => {});
    }
    window.print();
  }, [saleId, format]);
  React.useEffect(() => { if (auto) setTimeout(print, 300); }, [auto, print]);
  return (
    <div className="no-print mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-center gap-2 px-4">
      <div role="tablist" aria-label="Paper" className="inline-flex rounded-lg border border-line bg-surface p-0.5">
        {FORMATS.map((f) => (
          <button key={f.v} role="tab" aria-selected={format === f.v} onClick={() => router.replace(`/print/sales/${saleId}?format=${f.v}`)}
            className={cn("press h-9 rounded-md px-3 text-sm font-medium text-muted", format === f.v && "bg-brand text-brand-foreground")}>{f.l}</button>
        ))}
      </div>
      <button onClick={print} className="press inline-flex h-10 items-center gap-2 rounded-lg bg-brand px-4 text-sm font-medium text-brand-foreground hover:bg-brand-hover"><Printer className="h-4 w-4" />Print</button>
      {canPdf && <a href={`/api/v1/sales/${saleId}/pdf?format=${format}`} className="press inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:bg-surface-2"><Download className="h-4 w-4" />Download PDF</a>}
      <button onClick={() => (window.opener ? window.close() : history.back())} className="press inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-surface px-4 text-sm font-medium hover:bg-surface-2"><X className="h-4 w-4" />Close</button>
    </div>
  );
}
