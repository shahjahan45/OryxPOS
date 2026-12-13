import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/server/request";
import { can } from "@/server/auth";
import { sql } from "@/server/db";
import { getSettings } from "@/server/settings";
import { sessionSummary } from "@/server/services/registers";
import { formatMoney, formatDateTime } from "@/lib/format";
import { PrintButton } from "@/components/shared/print-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Register report" };

function Row({ k, v, b }: { k: string; v: string; b?: boolean }) {
  return <p className={"flex justify-between " + (b ? "font-bold" : "")}><span>{k}</span><span>{v}</span></p>;
}

export default async function PrintRegister({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const id = Number((await params).id);
  let s;
  try { s = await sessionSummary(sql, id); } catch { notFound(); }
  if (!user.branchIds.includes(s.session.branch_id) || (s.session.user_id !== user.id && !can(user, "registers.view"))) redirect("/forbidden");
  const st = await getSettings();
  const f = (n: number) => formatMoney(n, st.currency);
  const tz = st.business.timezone || "UTC";
  const z = s.session.status === "closed";
  return (
    <div className="min-h-dvh bg-surface-2 py-6 print:bg-white print:p-0">
      <style>{`@media print { @page { size: 80mm auto; margin: 2mm; } }`}</style>
      <PrintButton />
      <div className="mx-auto w-[80mm] bg-white p-3 font-mono text-[11px] leading-snug text-black shadow print:shadow-none">
        <div className="text-center"><p className="text-[13px] font-bold">{st.business.name}</p><p>{s.session.branch_name}</p><p className="mt-1 text-[13px] font-bold">{z ? "Z-REPORT (END OF SHIFT)" : "X-REPORT (MID-SHIFT)"}</p></div>
        <div className="my-2 border-t border-dashed border-black" />
        <Row k="Register" v={s.session.register_name} /><Row k="Session" v={`#${id}`} /><Row k="Cashier" v={s.session.user_name} />
        <Row k="Opened" v={formatDateTime(s.session.opened_at, tz)} />{z && <Row k="Closed" v={formatDateTime(s.session.closed_at, tz)} />}
        <Row k="Printed" v={formatDateTime(new Date(), tz)} />
        <div className="my-2 border-t border-dashed border-black" />
        <Row k="Transactions" v={String(s.sales.count)} /><Row k="Gross sales" v={f(Number(s.sales.gross))} /><Row k="Discounts" v={f(Number(s.sales.discounts))} />
        <Row k={st.tax.tax_label} v={f(Number(s.sales.tax))} /><Row k="Total sales" v={f(Number(s.sales.total))} b /><Row k="Voided sales" v={String(s.sales.voids)} />
        <Row k="Returns" v={`${s.refunds.count} / ${f(Number(s.refunds.total))}`} /><Row k="Sold on credit" v={f(Number(s.sales.credit))} />
        <div className="my-2 border-t border-dashed border-black" />
        <p className="font-bold">PAYMENTS</p>
        {s.by_method.map((m) => <Row key={m.method} k={`${m.method} (${m.count})`} v={f(Number(m.amount))} />)}
        <div className="my-2 border-t border-dashed border-black" />
        <p className="font-bold">CASH DRAWER</p>
        <Row k="Opening float" v={f(Number(s.session.opening_float))} /><Row k="Cash sales" v={f(s.cash_sales)} /><Row k="Cash in" v={f(s.cash_in)} />
        <Row k="Cash out" v={f(-s.cash_out)} /><Row k="Cash refunds" v={f(-Number(s.refunds.cash))} /><Row k="Expected" v={f(s.expected_cash)} b />
        {z && <><Row k="Counted" v={f(Number(s.session.counted_cash))} /><Row k="Over / short" v={f(Number(s.session.difference))} b />
          {s.session.denominations && Object.entries(s.session.denominations as Record<string, number>).map(([d, n]) => <Row key={d} k={`  ${d} x ${n}`} v={f(Number(d) * n)} />)}
          {s.session.close_note && <p className="mt-1">Note: {s.session.close_note}</p>}</>}
        <div className="my-2 border-t border-dashed border-black" />
        <p className="mt-4">Cashier signature: ____________</p><p className="mt-4">Manager signature: ____________</p>
      </div>
    </div>
  );
}
