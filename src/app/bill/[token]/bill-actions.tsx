"use client";
import { Download, Printer } from "lucide-react";

export function BillActions({ token, invoice }: { token: string; invoice: string }) {
  return (
    <div className="mt-4 grid grid-cols-2 gap-2">
      <a href={`/bill/${token}/pdf`} download={`${invoice}.pdf`} className="press inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-brand-foreground">
        <Download className="h-4 w-4" />Download PDF
      </a>
      <button type="button" onClick={() => window.print()} className="press inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold">
        <Printer className="h-4 w-4" />Print
      </button>
    </div>
  );
}
