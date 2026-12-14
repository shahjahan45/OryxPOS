"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { api, ApiError } from "@/lib/api-client";

/** v1.6: sends a failed message again; the server makes sure it is sent only once. */
export function RetryMessageButton({ id }: { id: number }) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);
  async function retry() {
    setBusy(true);
    try {
      await api("POST", `/api/v1/messages/${id}/retry`, {});
      toast.success("Sending again");
      setTimeout(() => router.refresh(), 1500);
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not retry."); router.refresh(); }
    finally { setBusy(false); }
  }
  return <Button size="sm" variant="outline" loading={busy} onClick={() => void retry()} data-testid={`retry-${id}`}><RotateCcw className="h-3.5 w-3.5" />Retry</Button>;
}
