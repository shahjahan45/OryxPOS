import { billByToken } from "@/server/services/digital-receipts";
import { fileFromUrl } from "@/server/services/files";
import { invoicePdf } from "@/server/pdf/invoice-pdf";
import { AppError } from "@/server/errors";
import { rateLimit } from "@/server/rate-limit";

export const dynamic = "force-dynamic";

/** v1.5: PDF of a customer's digital bill (A4), opened from the bill page. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!rateLimit(`bill-pdf:${ip}`, 30, 60_000).ok) return new Response("Too many requests", { status: 429 });
  const { token } = await params;
  try {
    const { data, design } = await billByToken(token, { count: false });
    const logo = design.show_logo ? await fileFromUrl(data.business.logo_url).catch(() => null) : null;
    const pdf = await invoicePdf(data, design, "a4", logo);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${data.sale.invoice_no.replace(/[^\w.-]/g, "_")}.pdf"`,
        "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer",
      },
    });
  } catch (e) {
    if (e instanceof AppError && (e.status === 404 || e.status === 410)) return new Response(e.message, { status: e.status });
    throw e;
  }
}
