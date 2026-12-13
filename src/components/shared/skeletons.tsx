import { Skeleton } from "@/components/ui/misc";

export function PageHeaderSkeleton() {
  return (
    <div className="mb-5 space-y-2">
      <Skeleton className="h-3.5 w-32" />
      <Skeleton className="h-7 w-64" />
    </div>
  );
}

export function TableSkeleton({ rows = 8, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-card">
      <div className="flex gap-3 border-b border-line p-4"><Skeleton className="h-9 w-64" /><Skeleton className="h-9 w-32" /></div>
      <div className="divide-y divide-line">
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="flex items-center gap-6 px-4 py-3.5">
            {Array.from({ length: cols }).map((__, c) => <Skeleton key={c} className={c === 0 ? "h-4 w-40" : "h-4 flex-1"} />)}
          </div>
        ))}
      </div>
    </div>
  );
}

export function StatsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex gap-3 rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-card">
          <Skeleton className="h-9 w-9 rounded-lg" />
          <div className="flex-1 space-y-2"><Skeleton className="h-3 w-20" /><Skeleton className="h-6 w-28" /></div>
        </div>
      ))}
    </div>
  );
}

export function ChartSkeleton({ className = "h-72" }: { className?: string }) {
  return (
    <div className={`rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-card ${className}`}>
      <Skeleton className="mb-4 h-4 w-40" />
      <div className="flex h-[calc(100%-2rem)] items-end gap-2">
        {[40, 65, 50, 80, 60, 90, 70, 55, 85, 75, 95, 68].map((h, i) => <Skeleton key={i} className="flex-1 rounded-sm" style={{ height: `${h}%` }} />)}
      </div>
    </div>
  );
}

export function TilesSkeleton({ count = 12 }: { count?: number }) {
  return (
    <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6 xl:grid-cols-8">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex flex-col items-center gap-2 rounded-xl border border-line bg-surface p-4"><Skeleton className="h-11 w-11 rounded-xl" /><Skeleton className="h-3 w-16" /></div>
      ))}
    </div>
  );
}
