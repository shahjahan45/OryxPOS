import { notFound, redirect } from "next/navigation";
import { getCurrentUser } from "@/server/request";
import { can } from "@/server/auth";
import { sql } from "@/server/db";
import { getSettings } from "@/server/settings";
import { customerLedger, supplierLedger, statement } from "@/server/services/statements";
import { formatMoney, formatDate, formatDateTime } from "@/lib/format";
import { PrintButton } from "@/components/shared/print-button";

export const dynamic = "force-dynamic";
export const metadata = { title: "Statement" };

export default async function PrintStatement({ params, searchParams }: { params: Promise<{ kind: string; id: string }>; searchParams: Promise<{ from?: string; to?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { kind, id: idStr } = await params;
  const id = Number(idStr);
  const sp = await searchParams;
  const ownPortal = kind === "customer" && can(user, "portal.access") && user.customerId === id;
  if (ownPortal) { /* customer viewing their own statement */ } else if (kind === "customer" ? !can(user, "customers.view") : kind === "supplier" ? !can(user, "suppliers.view") : true) redirect("/forbidden");
  const table = kind === "customer" ? "customers" : "suppliers";
  const [party] = await sql`select * from ${sql(table)} where id = ${id}`;
  if (!party) notFound();
  const s = await getSettings();
  const from = sp.from ?? "2000-01-01", to = sp.to ?? new Date().toISOString().slice(0, 10);
  const st = statement(kind === "customer" ? await customerLedger(id) : await supplierLedger(id), from, to, kind === "customer" ? 1 : -1);
  const f = (n: number) => formatMoney(n, s.currency);
  const tz = s.business.timezone || "UTC";
  return (
    <div className="min-h-dvh bg-surface-2 py-8 print:bg-white print:p-0">
      <PrintButton />
      <div className="mx-auto max-w-[210mm] bg-white p-10 text-[12.5px] text-black shadow print:p-0 print:shadow-none">
        <div className="flex justify-between border-b-2 border-slate-800 pb-4">
          <div><p className="text-lg font-bold">{s.business.legal_name || s.business.name}</p><p className="text-slate-600">{s.business.address}</p><p className="text-slate-600">{s.business.phone}</p></div>
          <div className="text-right"><p className="text-xl font-bold">{kind === "customer" ? "CUSTOMER" : "SUPPLIER"} STATEMENT</p><p>{formatDate(from)} – {formatDate(to)}</p><p className="text-slate-600">Generated {formatDateTime(new Date(), tz)} by {user.name}</p></div>
        </div>
        <div className="mt-4"><p className="font-semibold">{party.name}</p><p className="text-slate-600">{party.code}{party.phone ? ` · ${party.phone}` : ""}</p>{party.address && <p className="text-slate-600">{party.address}</p>}</div>
        <table className="mt-5 w-full border-collapse">
          <thead><tr className="border-y border-slate-800 text-left"><th className="py-1.5">Date</th><th>Type</th><th>Reference</th><th className="text-right">Debit</th><th className="text-right">Credit</th><th className="text-right">Balance</th></tr></thead>
          <tbody>
            <tr className="border-b border-slate-200"><td className="py-1.5" colSpan={5}>Opening balance</td><td className="text-right tabular-nums">{f(st.opening)}</td></tr>
            {st.lines.map((l, i) => <tr key={i} className="border-b border-slate-100"><td className="py-1.5">{formatDate(l.date, tz)}</td><td>{l.type}</td><td>{l.ref}</td><td className="text-right tabular-nums">{l.debit ? f(l.debit) : ""}</td><td className="text-right tabular-nums">{l.credit ? f(l.credit) : ""}</td><td className="text-right tabular-nums">{f(l.balance ?? 0)}</td></tr>)}
            <tr className="border-t-2 border-slate-800 font-bold"><td className="py-2" colSpan={3}>Closing balance</td><td className="text-right tabular-nums">{f(st.debit)}</td><td className="text-right tabular-nums">{f(st.credit)}</td><td className="text-right tabular-nums">{f(st.closing)}</td></tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
