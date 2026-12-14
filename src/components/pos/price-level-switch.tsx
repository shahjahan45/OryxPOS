"use client";
import { Tags } from "lucide-react";
import { cn } from "@/lib/utils";
import type { CatPriceLevel } from "./types";

/**
 * v1.7: the bill's price level (Default, Family, Wholesale…), as tabs above the cart. The customer's own level
 * is chosen automatically; picking another level needs the "pos.price_level" permission.
 */
export function PriceLevelSwitch({ levels, value, customerLevel, canChoose, onChange, className }: {
  levels: CatPriceLevel[]; value: number | null | undefined; customerLevel?: number | null; canChoose: boolean;
  onChange: (id: number | null) => void; className?: string;
}) {
  if (levels.length < 2) return null;
  const def = levels.find((l) => l.is_default);
  const current = value ?? def?.id ?? null;
  return (
    <div role="radiogroup" aria-label="Price level" data-testid="price-level"
      className={cn("inline-flex h-9 shrink-0 items-center gap-0.5 rounded-lg border border-line bg-surface p-0.5", className)}>
      <Tags className="mx-1 h-3.5 w-3.5 text-muted" aria-hidden />
      {levels.map((l) => {
        const on = l.id === current;
        const allowed = canChoose || l.is_default || l.id === customerLevel;
        return (
          <button key={l.id} type="button" role="radio" aria-checked={on} disabled={!allowed && !on}
            title={allowed ? `${l.name} prices` : `${l.name} prices need a manager (price level permission)`}
            onClick={() => onChange(l.is_default ? null : l.id)}
            className={cn("h-7 rounded-md px-2.5 text-[12px] font-semibold uppercase tracking-wide transition-colors disabled:cursor-not-allowed disabled:opacity-40",
              on ? (l.is_default ? "bg-surface-2 text-ink shadow-sm" : "bg-orange-500 text-white shadow-sm") : "text-muted hover:bg-surface-2 hover:text-ink")}>
            {l.name}
          </button>
        );
      })}
    </div>
  );
}
