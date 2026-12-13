"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Rows-per-page picker; resets to page 1 so the view never lands past the end. */
export function PerPageSelect({ value, options }: { value: number; options: number[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  return (
    <label className="hidden items-center gap-1.5 sm:inline-flex">
      <span>Rows</span>
      <select value={value} aria-label="Rows per page"
        onChange={(e) => { const q = new URLSearchParams(sp.toString()); q.set("per_page", e.target.value); q.delete("page"); router.push(`${pathname}?${q.toString()}`, { scroll: false }); }}
        className="h-8 rounded-lg border border-line bg-surface px-2 text-[13px] text-ink outline-none transition-colors hover:border-line-strong focus:border-brand">
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}
