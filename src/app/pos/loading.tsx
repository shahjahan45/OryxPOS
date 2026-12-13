/** Shown while a till or the POS home loads: the layout appears at once, without a blank screen. */
export default function PosLoading() {
  return (
    <div className="flex min-h-dvh flex-col bg-bg" role="status" aria-label="Loading">
      <div className="h-14 border-b border-line bg-surface" />
      <div className="flex flex-1 gap-4 p-4">
        <div className="flex-1 space-y-3">
          <div className="skeleton h-16 rounded-2xl" />
          {Array.from({ length: 7 }, (_, i) => <div key={i} className="skeleton h-12 rounded-xl" style={{ opacity: 1 - i * 0.1 }} />)}
        </div>
        <div className="skeleton hidden w-[400px] rounded-2xl lg:block" />
      </div>
    </div>
  );
}
