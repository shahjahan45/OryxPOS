"use client";
import { Printer, X } from "lucide-react";
export function PrintButton() {
  return (
    <div className="no-print mx-auto mb-4 flex max-w-[210mm] justify-center gap-2">
      <button onClick={() => window.print()} className="inline-flex h-10 items-center gap-2 rounded-lg bg-brand px-4 text-sm font-medium text-brand-foreground hover:bg-brand-hover"><Printer className="h-4 w-4" />Print / Save as PDF</button>
      <button onClick={() => (window.opener ? window.close() : history.back())} className="inline-flex h-10 items-center gap-2 rounded-lg border border-line-strong bg-white px-4 text-sm font-medium hover:bg-surface-2"><X className="h-4 w-4" />Close</button>
    </div>
  );
}
