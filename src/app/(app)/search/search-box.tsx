"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";

export function SearchBox({ initial }: { initial: string }) {
  const router = useRouter();
  const [q, setQ] = React.useState(initial);
  React.useEffect(() => { setQ(initial); }, [initial]);
  React.useEffect(() => {
    const t = setTimeout(() => { if (q.trim() !== initial) router.replace(`/search?q=${encodeURIComponent(q.trim())}`); }, 350);
    return () => clearTimeout(t);
  }, [q, initial, router]);
  return (
    <div className="relative mb-5 max-w-xl">
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" />
      <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Invoice, product, SKU, barcode, customer, phone…" aria-label="Search" className="h-12 pl-11 text-base" />
    </div>
  );
}
