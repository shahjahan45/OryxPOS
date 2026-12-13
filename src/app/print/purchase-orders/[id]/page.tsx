import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { getPurchaseOrder } from "@/server/services/purchase-orders";
import { formatMoney, formatDate, formatQty } from "@/lib/format";
import { PrintButton } from "@/components/shared/print-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Purchase order" };

export default async function PrintPurchaseOrder({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!can(user, "purchases.view")) redirect("/forbidden");
  const id = Number((await params).id);
  const po = await getPurchaseOrder({ user, branchId: user.activeBranchId ?? 0, ip: null, userAgent: null }, id).catch(() => null);
  if (!po) notFound();
  const s = await getSettings();
  const f = (n: unknown) => formatMoney(Number(n), s.currency);
  return (
    <div className="min-h-dvh bg-surface-2 py-8 print:bg-white print:p-0">
      <PrintButton />
      <div className="mx-auto max-w-[210mm] bg-white p-10 text-[12.5px] text-black shadow print:p-0 print:shadow-none">
        <div className="flex justify-between border-b-2 border-slate-800 pb-4">
          <div><p className="text-lg font-bold">{s.business.legal_name || s.business.name}</p><p className="text-slate-600">{s.business.address}</p><p className="text-slate-600">{s.business.phone}{s.business.email ? ` · ${s.business.email}` : ""}</p>{s.business.tax_number && <p className="text-slate-600">Tax no. {s.business.tax_number}</p>}</div>
          <div className="text-right"><p className="text-xl font-bold">PURCHASE ORDER</p><p className="font-mono">{po.ref_no}</p><p>Date: {formatDate(po.order_day)}</p>{po.expected_day && <p>Deliver by: {formatDate(po.expected_day)}</p>}{po.status === "draft" && <p className="font-bold text-red-700">DRAFT</p>}{po.status === "cancelled" && <p className="font-bold text-red-700">CANCELLED</p>}</div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-6">
          <div><p className="text-[11px] uppercase text-slate-500">Supplier</p><p className="font-semibold">{po.supplier_name}</p>{po.supplier_address && <p className="whitespace-pre-line text-slate-600">{po.supplier_address}</p>}<p className="text-slate-600">{[po.supplier_phone, po.supplier_email].filter(Boolean).join(" · ")}</p></div>
          <div><p className="text-[11px] uppercase text-slate-500">Deliver to</p><p className="font-semibold">{po.branch_name}</p>{po.branch_address && <p className="whitespace-pre-line text-slate-600">{po.branch_address}</p>}</div>
        </div>
        <table className="mt-5 w-full border-collapse">
          <thead><tr className="border-y border-slate-800 text-left"><th className="py-1.5">#</th><th>Item</th><th>SKU</th><th className="text-right">Qty</th><th className="text-right">Unit cost</th><th className="text-right">Tax %</th><th className="text-right">Amount</th></tr></thead>
          <tbody>
            {po.items.map((i, n) => (
              <tr key={i.id} className="border-b border-slate-100"><td className="py-1.5">{n + 1}</td><td>{i.name}</td><td className="font-mono text-[11px]">{i.sku}</td><td className="text-right tabular-nums">{formatQty(i.qty)} {i.unit}</td><td className="text-right tabular-nums">{f(i.unit_cost)}</td><td className="text-right tabular-nums">{Number(i.tax_rate)}</td><td className="text-right tabular-nums">{f(Number(i.qty) * Number(i.unit_cost) * (1 + Number(i.tax_rate) / 100))}</td></tr>
            ))}
          </tbody>
        </table>
        <dl className="ml-auto mt-4 w-64 space-y-1">
          <div className="flex justify-between"><dt>Subtotal</dt><dd className="tabular-nums">{f(po.subtotal)}</dd></div>
          <div className="flex justify-between"><dt>Tax</dt><dd className="tabular-nums">{f(po.tax_total)}</dd></div>
          <div className="flex justify-between border-t-2 border-slate-800 pt-1 font-bold"><dt>Total</dt><dd className="tabular-nums">{f(po.grand_total)}</dd></div>
        </dl>
        {po.note && <div className="mt-6"><p className="text-[11px] uppercase text-slate-500">Notes</p><p className="whitespace-pre-line">{po.note}</p></div>}
        <div className="mt-16 grid grid-cols-2 gap-10 text-slate-600"><p className="border-t border-slate-400 pt-1">Authorised by</p><p className="border-t border-slate-400 pt-1">Supplier acknowledgement</p></div>
      </div>
    </div>
  );
}
