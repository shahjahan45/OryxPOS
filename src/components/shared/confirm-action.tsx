"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";

export function ConfirmAction({ trigger, title, message, endpoint, method = "POST", confirmLabel = "Confirm", destructive = true, reason, successMessage, redirectTo, body }: {
  trigger: React.ReactNode; title: string; message: React.ReactNode; endpoint: string; method?: "POST" | "DELETE";
  confirmLabel?: string; destructive?: boolean; reason?: boolean; successMessage?: string; redirectTo?: string; body?: Record<string, unknown>;
}) {
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [text, setText] = React.useState("");
  const [error, setError] = React.useState<string>();
  const router = useRouter();
  async function go() {
    if (reason && text.trim().length < 2) { setError("Enter a reason."); return; }
    setLoading(true);
    try {
      await api(method, endpoint, method === "DELETE" ? undefined : { ...(body ?? {}), ...(reason ? { reason: text.trim() } : {}) });
      toast.success(successMessage ?? "Done");
      setOpen(false);
      if (redirectTo) router.push(redirectTo);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Action failed.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setText(""); setError(undefined); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      {open && (
        <DialogContent title={title} size="sm" footer={<>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button variant={destructive ? "destructive" : "primary"} loading={loading} onClick={go}>{confirmLabel}</Button>
        </>}>
          <div className="space-y-4 text-sm text-muted">
            <div>{message}</div>
            {reason && (
              <Field label="Reason" htmlFor="confirm-reason" error={error} required>
                <Textarea id="confirm-reason" value={text} onChange={(e) => setText(e.target.value)} autoFocus />
              </Field>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
