"use client";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useApp, useMoney } from "@/components/app/app-context";
import { formatNumber } from "@/lib/format";

interface Point { date: string; total: number; count: number }

function shortDate(d: string) {
  const dt = new Date(d + "T00:00:00Z");
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
function compact(n: number) {
  const a = Math.abs(n);
  if (a >= 1e6) return formatNumber(n / 1e6, 1) + "M";
  if (a >= 1e3) return formatNumber(n / 1e3, a >= 1e4 ? 0 : 1) + "k";
  return formatNumber(n, 0);
}

export function TrendChart({ data }: { data: Point[] }) {
  const money = useMoney();
  const { currency } = useApp();
  return (
    <div className="h-64 w-full" role="img" aria-label="Daily sales for the selected period">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--brand)" stopOpacity={0.18} />
              <stop offset="100%" stopColor="var(--brand)" stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} stroke="var(--border)" strokeDasharray="0" />
          <XAxis dataKey="date" tickFormatter={shortDate} tickLine={false} axisLine={{ stroke: "var(--border)" }}
            tick={{ fill: "var(--text-muted)", fontSize: 12 }} minTickGap={28} />
          <YAxis tickFormatter={(v) => (currency.symbol_position === "after" ? compact(v) : `${currency.symbol}${compact(v)}`)} tickLine={false} axisLine={false}
            tick={{ fill: "var(--text-muted)", fontSize: 12 }} width={56} />
          <Tooltip
            cursor={{ stroke: "var(--text-muted)", strokeWidth: 1 }}
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const p = payload[0].payload as Point;
              return (
                <div className="rounded-lg border border-line bg-surface px-3 py-2 text-[13px] shadow-lg">
                  <p className="font-medium text-ink">{new Date(p.date + "T00:00:00Z").toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}</p>
                  <p className="num mt-0.5 text-ink">{money(p.total)}</p>
                  <p className="text-muted">{p.count} {p.count === 1 ? "sale" : "sales"}</p>
                </div>
              );
            }} />
          <Area type="monotone" dataKey="total" stroke="var(--brand)" strokeWidth={2} fill="url(#trendFill)"
            activeDot={{ r: 5, stroke: "var(--surface)", strokeWidth: 2, fill: "var(--brand)" }} dot={false} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
