import type { Metadata } from "next";
import { billByToken } from "@/server/services/digital-receipts";
import { AppError } from "@/server/errors";
import { ReceiptDocument } from "@/components/receipt/receipt-document";
import { formatMoney } from "@/lib/format";
import { BillActions } from "./bill-actions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your bill", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** v1.5: the customer's digital bill, opened from the link in WhatsApp. No sign-in: the secret token is the key. */
export default async function CustomerBill({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let r;
  try { r = await billByToken(token); } catch (e) {
    const expired = e instanceof AppError && e.status === 410;
    if (!(e instanceof AppError) || (e.status !== 404 && e.status !== 410)) throw e;
    return (
      <main className="flex min-h-dvh items-center justify-center bg-surface-2 p-6">
        <div className="max-w-sm rounded-2xl border border-line bg-surface p-6 text-center shadow-card">
          <p className="text-lg font-semibold">{expired ? "This bill link has expired" : "Bill not found"}</p>
          <p className="mt-2 text-sm text-muted">{expired ? "For your privacy, bill links work for a limited time. Please ask the shop for a copy." : "Please check the link in your message, or ask the shop for a copy."}</p>
        </div>
      </main>
    );
  }
  const { data, design } = r;
  return (
    <main className="min-h-dvh bg-surface-2 px-3 py-6 print:bg-white print:p-0">
      <style>{`@media print { @page { size: ${design.paper} auto; margin: 0; } html, body { background: #fff !important; } }`}</style>
      <div className="mx-auto max-w-md print:hidden">
        <p className="text-center text-[13px] text-muted">Digital bill from</p>
        <h1 className="text-center text-xl font-bold">{data.business.name}</h1>
        <p className="mt-1 text-center text-sm text-muted">{data.sale.invoice_no} · <span className="num font-semibold text-ink">{formatMoney(data.totals.total, data.currency)}</span></p>
        <BillActions token={token} invoice={data.sale.invoice_no} />
      </div>
      <div className="mx-auto mt-4 w-fit max-w-full overflow-x-auto rounded-lg shadow-pop print:mt-0 print:shadow-none">
        <ReceiptDocument data={data} design={design} format="thermal" />
      </div>
      <p className="mx-auto mt-4 max-w-md text-center text-[12px] text-muted print:hidden">Thank you for choosing a paperless bill.</p>
    </main>
  );
}
