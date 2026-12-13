"use client";
import * as React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Printer, Search } from "lucide-react";
import { Input, Select } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

function useSetParam() {
  const router = useRouter(); const pathname = usePathname(); const sp = useSearchParams();
  return React.useCallback((k: string, v: string) => {
    const next = new URLSearchParams(sp.toString());
    if (v) next.set(k, v); else next.delete(k);
    router.replace(`${pathname}?${next.toString()}`);
  }, [router, pathname, sp]);
}

export function ReportOption({ name, label, values, value }: { name: string; label: string; values: { value: string; label: string }[]; value: string }) {
  const set = useSetParam();
  return (
    <Select aria-label={label} className="h-9 w-40" value={value} onChange={(e) => set(name, e.target.value)}>
      {values.map((v) => <option key={v.value} value={v.value}>{label}: {v.label}</option>)}
    </Select>
  );
}

export function ReportSearch({ value }: { value: string }) {
  const set = useSetParam();
  const [q, setQ] = React.useState(value);
  React.useEffect(() => { const t = setTimeout(() => { if (q !== value) set("q", q); }, 350); return () => clearTimeout(t); }, [q, value, set]);
  return (
    <div className="relative w-56">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Product name" aria-label="Filter by product" className="h-9 pl-9" />
    </div>
  );
}

export function PrintReportButton() {
  return <Button variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4" />Print</Button>;
}
