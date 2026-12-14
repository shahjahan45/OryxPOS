import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/server/request";
import { getSale } from "@/server/services/sales";
import { getSettings } from "@/server/settings";
import { formatMoney, formatDate, formatQty } from "@/lib/format";
import { BarcodeSvg } from "@/components/shared/barcode";
import { ShippingToolbar } from "./toolbar";

export const dynamic = "force-dynamic";
export const metadata = { title: "Shipping label" };

const SIZES = {
  "4x6": { page: "100mm 150mm", w: "100mm", h: "150mm", label: "100 × 150 mm (4×6 in)" },
  "4x4": { page: "100mm 100mm", w: "100mm", h: "100mm", label: "100 × 100 mm" },
  a6: { page: "A6", w: "105mm", h: "148mm", label: "A6" },
} as const;
type Size = keyof typeof SIZES;

/**
 * v1.7: shipping / delivery labels for one or more bills (?ids=1,2,3&size=4x6|4x4|a6). Ship-to comes from the customer;
 * every text on the label can be corrected on screen before printing. Cash on delivery = what is still owed on the bill.
 */
export default async function ShippingLabels({ searchParams }: { searchParams: Promise<{ ids?: string; size?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const sp = await searchParams;
  const ids = [...new Set((sp.ids ?? "").split(",").map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 100);
  if (!ids.length) notFound();
  const size: Size = sp.size && sp.size in SIZES ? (sp.size as Size) : "4x6";
  const ctx = { user, branchId: user.activeBranchId ?? 0, ip: null, userAgent: null };
  const sales = (await Promise.all(ids.map((id) => getSale(ctx, id).catch(() => null)))).filter((x) => x !== null);
  if (!sales.length) notFound();
  const s = await getSettings();
  const f = (n: unknown) => formatMoney(Number(n), s.currency);
  const S = SIZES[size];
  const small = size === "4x4";
  return (
    <div className="min-h-dvh bg-surface-2 py-6 print:bg-white print:p-0">
      <style>{`@media print { @page { size: ${S.page}; margin: 0; } html, body { background: #fff !important; } } [contenteditable]:focus { outline: 2px dashed #f97316; outline-offset: 2px; }`}</style>
      <ShippingToolbar ids={ids.join(",")} size={size} sizes={Object.entries(SIZES).map(([k, v]) => ({ value: k, label: v.label }))} count={sales.length} />
      <div className="mx-auto flex w-fit flex-col items-center gap-6 print:block print:gap-0">
        {sales.map(({ sale, items }, i) => {
          const due = sale.status === "completed" ? Number(sale.balance_due) : 0;
          const pieces = items.reduce((t, it) => t + Number(it.qty) - Number(it.returned_qty), 0);
          return (
            <section key={sale.id} data-testid="shipping-label" className="flex flex-col overflow-hidden border-2 border-black bg-white text-black shadow-pop print:border-0 print:shadow-none"
              style={{ width: S.w, height: S.h, breakBefore: i > 0 ? "page" : undefined, padding: "4mm", fontSize: small ? "10px" : "11.5px" }}>
              <div className="flex items-start justify-between gap-2 border-b-2 border-black pb-2">
                <div className="min-w-0" contentEditable suppressContentEditableWarning>
                  <p className="text-[9px] font-semibold uppercase tracking-wider">From</p>
                  <p className="font-bold">{s.business.legal_name || s.business.name}</p>
                  {!small && <p className="whitespace-pre-line leading-tight">{sale.branch_address || s.business.address}</p>}
                  <p>{sale.branch_phone || s.business.phone}</p>
                </div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {s.business.logo_url && <img src={s.business.logo_url} alt="" className="max-h-10 max-w-20 object-contain" />}
              </div>
              <div className="flex-1 border-b-2 border-black py-2" contentEditable suppressContentEditableWarning>
                <p className="text-[9px] font-semibold uppercase tracking-wider">Ship to</p>
                <p className={small ? "text-base font-bold leading-tight" : "text-xl font-bold leading-tight"}>{sale.is_walk_in ? " " : sale.customer_name}</p>
                <p className={small ? "text-sm font-semibold" : "text-base font-semibold"}>{sale.is_walk_in ? "Phone:" : sale.customer_phone ?? "Phone:"}</p>
                <p className="mt-1 whitespace-pre-line leading-snug">{!sale.is_walk_in && sale.customer_address ? sale.customer_address : "Address:\n\n"}</p>
              </div>
              <div className="flex items-stretch border-b-2 border-black">
                <div className="flex-1 border-r-2 border-black py-1.5 pr-2">
                  <p className="text-[9px] font-semibold uppercase tracking-wider">Bill</p>
                  <p className="font-mono font-bold">{sale.invoice_no}</p>
                  <p>{formatDate(sale.created_at)} · {formatQty(pieces)} pcs</p>
                </div>
                <div className="flex min-w-[38%] flex-col items-center justify-center py-1.5 pl-2 text-center">
                  <p className="text-[9px] font-semibold uppercase tracking-wider">{due > 0 ? "Cash on delivery" : "Payment"}</p>
                  <p className={small ? "text-base font-extrabold" : "text-xl font-extrabold"}>{due > 0 ? f(due) : "PAID"}</p>
                </div>
              </div>
              <div className="flex flex-col items-center pt-2">
                <BarcodeSvg value={sale.invoice_no} format="CODE128" height={small ? 34 : 48} width={small ? 1.2 : 1.5} fontSize={small ? 10 : 12} />
                {!small && <p className="mt-1 w-full text-center text-[10px] leading-tight" contentEditable suppressContentEditableWarning>{sale.note ? String(sale.note) : "Handle with care"}</p>}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
