"use client";
import * as React from "react";
import { toast } from "sonner";
import { Mail } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { api, ApiError } from "@/lib/api-client";

/** "Email" action for a document (receipt, statement, purchase order). Asks for the address, prefilled when known. */
export function EmailDocButton({ endpoint, defaultTo = "", label = "Email", extra, variant = "outline", size }: {
  endpoint: string; defaultTo?: string; label?: string; extra?: Record<string, unknown>; variant?: "outline" | "ghost" | "primary"; size?: "sm" | "md";
}) {
  const [open, setOpen] = React.useState(false);
  const [to, setTo] = React.useState(defaultTo);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string>();
  async function send() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) { setError("Enter a valid email address."); return; }
    setBusy(true); setError(undefined);
    try {
      await api("POST", endpoint, { ...(extra ?? {}), to: to.trim() });
      toast.success(`Sent to ${to.trim()}`);
      setOpen(false);
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not send."); } finally { setBusy(false); }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant={variant} size={size} onClick={() => { setTo(defaultTo); setOpen(true); }}><Mail className="h-4 w-4" />{label}</Button>
      {open && (
        <DialogContent title={label} size="sm"
          footer={<><Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy} onClick={send}>Send</Button></>}>
          <Field label="Email address" htmlFor="ed-to" error={error} required>
            <Input id="ed-to" type="email" autoFocus value={to} onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") send(); }} aria-invalid={!!error} />
          </Field>
        </DialogContent>
      )}
    </Dialog>
  );
}
