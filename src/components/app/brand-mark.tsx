import * as React from "react";
import { cn } from "@/lib/utils";
import { BRAND } from "@/lib/brand";

/** The OryxPOS mark: an "O" crowned by two long oryx horns, on a desert-orange tile. */
export function BrandMark({ className, title }: { className?: string; title?: string }) {
  const id = React.useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 512 512" className={cn("h-9 w-9 shrink-0", className)} role={title ? "img" : undefined} aria-hidden={title ? undefined : true} aria-label={title}>
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fb923c" />
          <stop offset="1" stopColor="#c2410c" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="120" fill={`url(#g${id})`} />
      <path d="M203 262 231 252 176 70 160 76Z M309 262 281 252 336 70 352 76Z" fill="#fff" />
      <circle cx="256" cy="336" r="84" fill="none" stroke="#fff" strokeWidth="42" />
    </svg>
  );
}

/** Mark + wordmark. `tone` picks the text colour for light or dark backgrounds. */
export function BrandLogo({ className, tone = "auto", sub }: { className?: string; tone?: "auto" | "light" | "dark"; sub?: React.ReactNode }) {
  const ink = tone === "light" ? "text-white" : tone === "dark" ? "text-slate-900" : "text-ink";
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2.5", className)}>
      <BrandMark />
      <span className="min-w-0 leading-tight">
        <span className={cn("block truncate text-[16px] font-bold tracking-tight", ink)}>Oryx<span className="text-orange-500">POS</span></span>
        {sub && <span className={cn("block truncate text-[11px]", tone === "light" ? "text-slate-400" : "text-muted")}>{sub}</span>}
      </span>
      <span className="sr-only">{BRAND.name}</span>
    </span>
  );
}
