"use client";
import * as React from "react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { DigitalBillPanel, WhatsappIcon } from "@/components/pos/digital-bill";
import type { DigitalReceiptCfg } from "@/components/pos/types";

/** v1.5: "WhatsApp" action on a sale: send the digital bill to the customer's mobile. */
export function WhatsappBillButton({ saleId, cfg, defaultPhone }: { saleId: number; cfg: DigitalReceiptCfg; defaultPhone?: string | null }) {
  const [open, setOpen] = React.useState(false);
  const router = useRouter();
  const sms = !!cfg.sms?.ready;
  if (!cfg.enabled && !sms) return null;
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) router.refresh(); }}>
      <Button variant="outline" onClick={() => setOpen(true)}><WhatsappIcon className="h-4 w-4 text-[#1faa55]" />{sms ? "Send bill" : "WhatsApp"}</Button>
      {open && (
        <DialogContent title="Send the digital bill" description={sms ? "To the customer's mobile number on WhatsApp or by SMS." : "To the customer's mobile number on WhatsApp."} size="sm">
          <DigitalBillPanel saleId={saleId} cfg={cfg} initialPhone={defaultPhone ?? ""} />
        </DialogContent>
      )}
    </Dialog>
  );
}
