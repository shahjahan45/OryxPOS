import { api } from "@/server/request";
import { getReceiptData } from "@/server/services/receipts";
import { fileFromUrl } from "@/server/services/files";
import { invoicePdf } from "@/server/pdf/invoice-pdf";
import { recordReceiptPrint } from "@/server/services/sales";

/** Downloadable PDF invoice (A4 default, or ?format=a5). */
export const GET = api({ perm: ["sales.view", "sales.view_own", "pos.sell", "portal.access"] }, async ({ ctx, req, params }) => {
  const size = new URL(req.url).searchParams.get("format") === "a5" ? "a5" : "a4";
  const id = Number(params.id);
  const { data, design } = await getReceiptData(ctx, id);
  const logo = design.show_logo ? await fileFromUrl(data.business.logo_url) : null;
  const pdf = await invoicePdf(data, design, size, logo);
  await recordReceiptPrint(ctx, id, "pdf").catch(() => {});
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${data.sale.invoice_no.replace(/[^\w.-]/g, "_")}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
});
