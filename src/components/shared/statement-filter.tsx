"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Printer } from "lucide-react";
import { Input } from "@/components/ui/input";

export function StatementFilter({ from, to, printHref }: { from: string; to: string; printHref: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp.toString()); n.set(k, v); router.replace(`${pathname}?${n}`); };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input type="date" aria-label="From" value={from} onChange={(e) => set("from", e.target.value)} className="h-9 w-40 text-left" />
      <span className="text-muted">–</span>
      <Input type="date" aria-label="To" value={to} onChange={(e) => set("to", e.target.value)} className="h-9 w-40 text-left" />
      <a href={`${printHref}?from=${from}&to=${to}`} target="_blank" rel="noopener" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-medium hover:bg-surface-2"><Printer className="h-4 w-4" />Print / PDF</a>
    </div>
  );
}
