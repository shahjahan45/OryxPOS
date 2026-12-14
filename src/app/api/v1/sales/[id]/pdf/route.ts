import { api } from "@/server/request";
import { ensureInvoicePdf, invoiceFileName } from "@/server/services/invoice-documents";
import { recordReceiptPrint } from "@/server/services/sales";

/**
 * The sale's saved PDF invoice (A4 default, or ?format=a5). ?inline=1 opens it in the browser for
 * preview or printing instead of downloading it. The same saved file is returned every time,
 * unless the invoice changed since (then a new version is saved and returned).
 */
export const GET = api({ perm: ["sales.view", "sales.view_own", "pos.sell", "portal.access"] }, async ({ ctx, req, params }) => {
  const q = new URL(req.url).searchParams;
  const format = q.get("format") === "a5" ? "a5" : "a4";
  const inline = q.get("inline") === "1";
  const id = Number(params.id);
  const doc = await ensureInvoicePdf(ctx, id, format, "updated");
  if (!inline) await recordReceiptPrint(ctx, id, "pdf").catch(() => {});
  return new Response(new Uint8Array(doc.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${invoiceFileName(doc.invoice_no)}"`,
      "Content-Length": String(doc.size_bytes),
      "X-Invoice-Version": String(doc.version),
      "X-Invoice-SHA256": doc.sha256,
      "Cache-Control": "private, no-store",
    },
  });
});
