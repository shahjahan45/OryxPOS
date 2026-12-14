"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api-client";

interface Run { status: "success" | "partial" | "failed" | "busy"; updated: { code: string }[]; skipped: { code: string; reason: string }[]; error: string | null }

/** v1.6: fetch today's rates from the rates service now. */
export function UpdateRatesButton({ disabled }: { disabled?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  async function run() {
    setBusy(true);
    try {
      const r = await api<Run>("POST", "/api/v1/currencies/rates", {});
      if (r.status === "failed") toast.error(r.error ?? "The rates could not be updated.");
      else if (r.status === "busy") toast.message("An update is already running.");
      else {
        const msg = r.updated.length ? `Updated ${r.updated.map((u) => u.code).join(", ")}` : "Rates are already up to date";
        const held = r.skipped.filter((x) => !x.reason.startsWith("Not offered"));
        if (held.length) toast.warning(`${msg}. Not changed: ${held.map((h) => `${h.code} (${h.reason})`).join("; ")}`);
        else toast.success(msg);
      }
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "The rates could not be updated.");
    } finally {
      setBusy(false);
    }
  }
  return <Button variant="outline" size="sm" onClick={() => void run()} loading={busy} disabled={disabled}><RefreshCw className="h-4 w-4" />Update rates now</Button>;
}
