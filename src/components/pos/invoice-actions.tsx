"use client";
import * as React from "react";
import { Eye, FileDown, Share2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const pdfUrl = (saleId: number, inline = false) => `/api/v1/sales/${saleId}/pdf?format=a4${inline ? "&inline=1" : ""}`;
const fileName = (invoiceNo: string) => `${invoiceNo.replace(/[^\w.-]/g, "_")}.pdf`;

/** Opens the saved PDF invoice in a new tab. */
export function previewInvoicePdf(saleId: number) {
  const w = window.open(pdfUrl(saleId, true), "_blank");
  if (w) w.opener = null;
  else window.location.href = pdfUrl(saleId, true);
}
/** Downloads the saved PDF invoice. */
export function downloadInvoicePdf(saleId: number, invoiceNo: string) {
  const a = document.createElement("a");
  a.href = pdfUrl(saleId);
  a.download = fileName(invoiceNo);
  document.body.appendChild(a);
  a.click();
  a.remove();
}
/** Shares the PDF invoice through the device's share sheet, or downloads it where files cannot be shared. */
export async function shareInvoicePdf(saleId: number, invoiceNo: string) {
  try {
    const res = await fetch(pdfUrl(saleId, true), { credentials: "same-origin" });
    if (!res.ok) throw new Error((await res.text().catch(() => "")) || "Could not load the invoice.");
    const file = new File([await res.blob()], fileName(invoiceNo), { type: "application/pdf" });
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: `Invoice ${invoiceNo}` });
    } else {
      downloadInvoicePdf(saleId, invoiceNo);
      toast.message("This browser cannot share files, so the invoice was downloaded instead.");
    }
  } catch (e) {
    if ((e as Error)?.name !== "AbortError") toast.error((e as Error)?.message || "Could not share the invoice.");
  }
}

/**
 * v1.6: the saved PDF invoice of a completed sale. Preview opens it in a new tab (print from there),
 * Download saves it, Share hands the file to the phone's or computer's share sheet where the browser
 * supports sharing files, and otherwise downloads it.
 */
export function InvoiceActions({ saleId, invoiceNo, size = "md", className }: {
  saleId: number; invoiceNo: string; size?: "sm" | "md"; className?: string;
}) {
  const [sharing, setSharing] = React.useState(false);
  const canShareFiles = typeof navigator !== "undefined" && typeof navigator.canShare === "function";

  const preview = () => previewInvoicePdf(saleId);
  const download = () => downloadInvoicePdf(saleId, invoiceNo);
  async function share() {
    setSharing(true);
    try { await shareInvoicePdf(saleId, invoiceNo); } finally { setSharing(false); }
  }

  return (
    <div className={cn("grid grid-cols-3 gap-2 [&>button]:px-2", className)} data-testid="invoice-actions">
      <Button size={size} variant="outline" onClick={preview} title="Open the PDF invoice to view or print it"><Eye className="h-4 w-4 shrink-0" />Preview</Button>
      <Button size={size} variant="outline" onClick={download} title="Download the PDF invoice"><FileDown className="h-4 w-4 shrink-0" />Download</Button>
      <Button size={size} variant="outline" onClick={() => void share()} disabled={sharing} title={canShareFiles ? "Share the PDF invoice" : "Download the PDF to share it"}><Share2 className="h-4 w-4 shrink-0" />Share</Button>
    </div>
  );
}
