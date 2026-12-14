"use client";
import { Check, RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/shared/confirm-action";

/** Accept / reopen / cancel a quotation. Billing it happens on the POS. */
export function QuoteActions({ id, status, quoteNo }: { id: number; status: string; quoteNo: string }) {
  const ep = `/api/v1/quotations/${id}/status`;
  return (
    <>
      {status === "open" && (
        <ConfirmAction trigger={<Button variant="outline" size="sm"><Check className="h-4 w-4" />Mark accepted</Button>} title={`Mark ${quoteNo} as accepted?`}
          message="Use this when the customer agrees to the offer. You can still bill it on the POS." endpoint={ep} body={{ action: "accept" }} destructive={false} confirmLabel="Mark accepted" successMessage="Marked accepted" />
      )}
      {(status === "accepted" || status === "cancelled") && (
        <ConfirmAction trigger={<Button variant="outline" size="sm"><RotateCcw className="h-4 w-4" />Reopen</Button>} title={`Reopen ${quoteNo}?`}
          message="The quotation goes back to Open." endpoint={ep} body={{ action: "reopen" }} destructive={false} confirmLabel="Reopen" successMessage="Reopened" />
      )}
      {status !== "cancelled" && (
        <ConfirmAction trigger={<Button variant="outline" size="sm" className="text-danger"><X className="h-4 w-4" />Cancel quotation</Button>} title={`Cancel ${quoteNo}?`}
          message="A cancelled quotation cannot be billed unless you reopen it." endpoint={ep} body={{ action: "cancel" }} confirmLabel="Cancel quotation" successMessage="Quotation cancelled" />
      )}
    </>
  );
}
