import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { getQuotation } from "@/server/services/quotations";
import { formatMoney, formatDate, formatQty } from "@/lib/format";
import { PrintButton } from "@/components/shared/print-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quotation" };

/** v1.7: A4 quotation (price offer) to print or save as PDF from the browser. */
export default async function PrintQuotation({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user, "quotations.manage") && !can(user, "sales.view")) redirect("/forbidden");
  const id = Number((await params).id);
  if (!Number.isInteger(id)) notFound();
  const q = await getQuotation({ user, branchId: user.activeBranchId ?? 0, ip: null, userAgent: null }, id).catch(() => null);
  if (!q) notFound();
  const s = await getSettings();
  const f = (n: unknown) => formatMoney(Number(n), s.currency);
  const disc = (t: string | null, v: number) => (!t || !v ? "" : t === "percent" ? `${v}%` : f(v));
  return (
    <div className="min-h-dvh bg-surface-2 py-8 print:bg-white print:p-0">
      <PrintButton />
      <div className="mx-auto max-w-[210mm] bg-white p-10 text-[12.5px] text-black shadow print:p-0 print:shadow-none">
        <div className="flex items-start justify-between gap-6 border-b-2 border-slate-800 pb-4">
          <div className="flex items-start gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {s.business.logo_url && <img src={s.business.logo_url} alt="" className="max-h-16 max-w-32 object-contain" />}
            <div><p className="text-lg font-bold">{s.business.legal_name || s.business.name}</p><p className="whitespace-pre-line text-slate-600">{q.branch_address || s.business.address}</p><p className="text-slate-600">{q.branch_phone || s.business.phone}{s.business.email ? ` · ${s.business.email}` : ""}</p>{s.business.tax_number && <p className="text-slate-600">Tax no. {s.business.tax_number}</p>}</div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-xl font-bold tracking-wide">QUOTATION</p><p className="font-mono">{q.quote_no}</p>
            <p>Date: {formatDate(q.created_at)}</p>{q.valid_until && <p>Valid until: {formatDate(q.valid_until)}</p>}
            {q.status === "cancelled" && <p className="font-bold text-red-700">CANCELLED</p>}
            {q.status === "converted" && <p className="font-bold">Invoiced{q.converted_invoice_no ? `: ${q.converted_invoice_no}` : ""}</p>}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-6">
          <div><p className="text-[11px] uppercase text-slate-500">Quotation for</p><p className="font-semibold">{q.customer_name || "Customer"}</p>{q.customer_address && <p className="whitespace-pre-line text-slate-600">{q.customer_address}</p>}<p className="text-slate-600">{[q.customer_phone, q.customer_email].filter(Boolean).join(" · ")}</p></div>
          <div className="text-right"><p className="text-[11px] uppercase text-slate-500">Prepared by</p><p>{q.created_by_name ?? "—"}</p><p className="text-slate-600">{q.branch_name}</p>{q.price_level_name && <p className="text-slate-600">{q.price_level_name} prices</p>}</div>
        </div>
        <table className="mt-5 w-full border-collapse">
          <thead><tr className="border-y border-slate-800 text-left"><th className="py-1.5">#</th><th>Item</th><th className="text-right">Qty</th><th className="text-right">Unit price</th><th className="text-right">Discount</th><th className="text-right">Tax %</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {q.items.map((i, n) => (
              <tr key={i.id} className="border-b border-slate-100 align-top">
                <td className="py-1.5">{n + 1}</td><td>{i.name}<span className="block font-mono text-[10.5px] text-slate-500">{i.sku}</span></td>
                <td className="text-right tabular-nums">{formatQty(i.qty)} {i.unit}</td><td className="text-right tabular-nums">{f(i.unit_price)}</td>
                <td className="text-right tabular-nums">{disc(i.discount_type, i.discount_value)}</td><td className="text-right tabular-nums">{i.tax_rate || ""}</td>
                <td className="text-right tabular-nums">{f(i.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="ml-auto mt-4 w-64 space-y-1">
          <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{f(q.subtotal)}</dd></div>
          {Number(q.discount_total) > 0 && <div className="flex justify-between"><dt>Discount</dt><dd className="tabular-nums">−{f(q.discount_total)}</dd></div>}
          {Number(q.tax_total) > 0 && <div className="flex justify-between"><dt>Tax{s.tax.prices_include_tax ? " (included)" : ""}</dt><dd className="tabular-nums">{f(q.tax_total)}</dd></div>}
          <div className="flex justify-between border-t-2 border-slate-800 pt-1 text-[14px] font-bold"><dt>Total</dt><dd className="tabular-nums">{f(q.grand_total)}</dd></div>
        </dl>
        {q.note && <div className="mt-6"><p className="text-[11px] uppercase text-slate-500">Notes</p><p className="whitespace-pre-line">{q.note}</p></div>}
        <p className="mt-6 text-slate-600">Prices are valid{q.valid_until ? ` until ${formatDate(q.valid_until)}` : ""} and subject to stock availability. This is a quotation, not a tax invoice.</p>
        <div className="mt-16 grid grid-cols-2 gap-10 text-slate-600"><p className="border-t border-slate-400 pt-1">Authorised by</p><p className="border-t border-slate-400 pt-1">Customer acceptance</p></div>
      </div>
    </div>
  );
}
