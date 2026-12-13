"use client";
import * as React from "react";
import Link from "next/link";
import { Star } from "lucide-react";
import { TILES, USAGE_KEY, type Tile } from "@/components/app/quick-access";
import { useApp } from "@/components/app/app-context";
import { cn } from "@/lib/utils";

function TileLink({ t, size = "md" }: { t: Tile; size?: "md" | "sm" }) {
  return (
    <Link href={t.href} className={cn("lift group flex flex-col items-center gap-2.5 rounded-xl border border-line bg-surface text-center shadow-card focus-visible:outline-2",
      size === "md" ? "p-4" : "p-3")}>
      <span className={cn("flex items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm transition-transform duration-200 group-hover:scale-105", t.color,
        size === "md" ? "h-12 w-12" : "h-10 w-10")}>
        <t.icon className={size === "md" ? "h-6 w-6" : "h-5 w-5"} aria-hidden />
      </span>
      <span className="text-[12.5px] font-medium leading-tight text-ink">{t.label}</span>
    </Link>
  );
}

export function QuickAccess() {
  const { user } = useApp();
  const tiles = TILES.filter((t) => t.perms.some((p) => user.permissions.includes(p)));
  const [usage, setUsage] = React.useState<Record<string, number>>({});
  React.useEffect(() => { try { setUsage(JSON.parse(localStorage.getItem(USAGE_KEY) ?? "{}")); } catch {} }, []);
  const frequent = tiles.filter((t) => (usage[t.href] ?? 0) > 0).sort((a, b) => (usage[b.href] ?? 0) - (usage[a.href] ?? 0)).slice(0, 6);
  const sections = [...new Set(tiles.map((t) => t.section))];
  return (
    <div className="space-y-6">
      {frequent.length > 0 && (
        <section aria-labelledby="qa-frequent">
          <h2 id="qa-frequent" className="mb-3 flex items-center gap-1.5 text-sm font-semibold text-ink"><Star className="h-4 w-4 fill-amber-400 text-amber-400" aria-hidden />Frequently used</h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">{frequent.map((t) => <TileLink key={t.href} t={t} />)}</div>
        </section>
      )}
      {sections.map((s) => (
        <section key={s} aria-labelledby={`qa-${s}`}>
          <h2 id={`qa-${s}`} className="mb-3 text-sm font-semibold text-ink">{s}</h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8">
            {tiles.filter((t) => t.section === s).map((t) => <TileLink key={t.href} t={t} size="sm" />)}
          </div>
        </section>
      ))}
    </div>
  );
}

export function LiveClock({ timezone }: { timezone: string }) {
  const [now, setNow] = React.useState<Date | null>(null);
  React.useEffect(() => { setNow(new Date()); const t = setInterval(() => setNow(new Date()), 1000); return () => clearInterval(t); }, []);
  if (!now) return <span className="inline-block h-8" />;
  return (
    <div className="text-right">
      <p className="num text-2xl font-semibold tracking-tight text-white sm:text-3xl">{now.toLocaleTimeString(undefined, { timeZone: timezone, hour: "2-digit", minute: "2-digit", second: "2-digit" })}</p>
      <p className="text-[13px] text-orange-50/90">{now.toLocaleDateString(undefined, { timeZone: timezone, weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
    </div>
  );
}
