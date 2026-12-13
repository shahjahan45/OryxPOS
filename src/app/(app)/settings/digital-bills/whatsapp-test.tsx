"use client";
import * as React from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WhatsappIcon } from "@/components/pos/digital-bill";
import { api, ApiError } from "@/lib/api-client";

export function WhatsappTest() {
  const [phone, setPhone] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [preview, setPreview] = React.useState<string | null>(null);
  async function run() {
    setBusy(true);
    try {
      const r = await api<{ method: "click" | "api"; wa_url?: string; message?: string }>("POST", "/api/v1/settings/whatsapp-test", { phone });
      if (r.method === "click" && r.wa_url) { setPreview(r.message ?? null); const w = window.open(r.wa_url, "_blank"); if (w) w.opener = null; else toast.error("The browser blocked the WhatsApp window. Allow pop-ups for OryxPOS."); }
      else toast.success("WhatsApp accepted the test message.");
    } catch (e) { toast.error(e instanceof ApiError ? e.message : "Could not send."); } finally { setBusy(false); }
  }
  return (
    <div className="space-y-3">
      <form className="flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <Input type="tel" inputMode="tel" placeholder="Your mobile number" aria-label="Mobile number for the test" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Button type="submit" loading={busy} className="shrink-0 bg-[#1faa55] text-white hover:bg-[#198f47]"><WhatsappIcon className="h-4 w-4" />Send a test</Button>
      </form>
      {preview && <pre className="max-w-md whitespace-pre-wrap rounded-xl bg-surface-2 p-3 font-sans text-[13px]">{preview}</pre>}
    </div>
  );
}
