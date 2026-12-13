import { PageHeaderSkeleton, TilesSkeleton } from "@/components/shared/skeletons";

export default function Loading() {
  return <div role="status" aria-label="Loading" className="space-y-5"><PageHeaderSkeleton /><TilesSkeleton count={16} /></div>;
}
