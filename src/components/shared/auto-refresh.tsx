"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";

/** Re-fetches the server-rendered page every `seconds` while the tab is visible (live dashboards). */
export function AutoRefresh({ seconds = 60 }: { seconds?: number }) {
  const router = useRouter();
  const [at, setAt] = React.useState<Date | null>(null);
  const [spin, setSpin] = React.useState(false);
  React.useEffect(() => {
    setAt(new Date());
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      setSpin(true);
      router.refresh();
      setAt(new Date());
      setTimeout(() => setSpin(false), 800);
    };
    const t = setInterval(tick, seconds * 1000);
    const onVis = () => { if (document.visibilityState === "visible") tick(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [router, seconds]);
  if (!at) return null;
  return (
    <span className="no-print inline-flex items-center gap-1.5 text-xs text-muted" role="status" title={`Refreshes every ${seconds} seconds`}>
      <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" /><span className="relative inline-flex h-2 w-2 rounded-full bg-success" /></span>
      Live · updated {at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
      <RefreshCw className={spin ? "h-3 w-3 animate-spin" : "h-3 w-3 opacity-0"} aria-hidden />
    </span>
  );
}
