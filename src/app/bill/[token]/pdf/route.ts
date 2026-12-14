import { billByToken } from "@/server/services/digital-receipts";
import { ensureInvoicePdf, invoiceFileName } from "@/server/services/invoice-documents";
import { AppError } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/** v1.5: PDF of a customer's digital bill (A4), opened from the bill page. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`bill-pdf:${ip}`, 30, 60_000).ok) return new Response("Too many requests", { status: 429 });
  const { token } = await params;
  try {
    const { data } = await billByToken(token, { count: false });
    const doc = await ensureInvoicePdf(null, data.sale.id, "a4", "updated");
    return new Response(new Uint8Array(doc.pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${invoiceFileName(doc.invoice_no)}"`,
        "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer",
      },
    });
  } catch (e) {
    if (e instanceof AppError && (e.status === 404 || e.status === 410)) return new Response(e.message, { status: e.status });
    throw e;
  }
}
