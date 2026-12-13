import { ChartSkeleton, PageHeaderSkeleton, StatsSkeleton } from "@/components/shared/skeletons";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading dashboard" className="space-y-5">
      <PageHeaderSkeleton />
      <StatsSkeleton count={8} />
      <div className="grid gap-5 lg:grid-cols-3"><ChartSkeleton className="h-80 lg:col-span-2" /><ChartSkeleton className="h-80" /></div>
    </div>
  );
}
