import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Th, Td } from "@/components/ui/misc";
import { M, DT } from "./fmt";
import { StatementFilter } from "./statement-filter";
import { EmailDocButton } from "./email-doc-button";
import type { LedgerRow } from "@/server/services/statements";

export function StatementView({ title, st, linkBase, from, to, printHref, emailTo }: {
  title: string; st: { opening: number; closing: number; debit: number; credit: number; lines: (LedgerRow & { balance?: number })[] };
  linkBase: string; from: string; to: string; printHref: string; emailTo?: string | null;
}) {
  return (
    <Card>
      <CardHeader title={title} description="Opening balance, transactions and running balance for the period" action={<div className="flex flex-wrap items-center gap-2"><StatementFilter from={from} to={to} printHref={printHref} /><EmailDocButton size="sm" endpoint={`${printHref.replace("/print/statement", "/api/v1/statements")}/email`} defaultTo={emailTo ?? ""} extra={{ from, until: to }} /></div>} />
      <Table>
        <thead><tr><Th>Date</Th><Th>Type</Th><Th>Reference</Th><Th align="right">Debit</Th><Th align="right">Credit</Th><Th align="right">Balance</Th></tr></thead>
        <tbody>
          <tr className="bg-surface-2/50"><Td colSpan={5} className="font-medium">Opening balance</Td><Td align="right" className="font-medium"><M v={st.opening} /></Td></tr>
          {st.lines.map((l, i) => (
            <tr key={i}>
              <Td><DT v={l.date} /></Td><Td>{l.type}</Td>
              <Td>{l.ref_id ? <Link href={`${linkBase}/${l.ref_id}`} className="font-mono text-brand hover:underline">{l.ref}</Link> : <span className="font-mono">{l.ref}</span>}</Td>
              <Td align="right">{l.debit ? <M v={l.debit} /> : ""}</Td><Td align="right">{l.credit ? <M v={l.credit} /> : ""}</Td><Td align="right"><M v={l.balance ?? 0} /></Td>
            </tr>
          ))}
          <tr className="bg-surface-2/50 font-semibold"><Td colSpan={3}>Closing balance</Td><Td align="right"><M v={st.debit} /></Td><Td align="right"><M v={st.credit} /></Td><Td align="right"><M v={st.closing} /></Td></tr>
        </tbody>
      </Table>
    </Card>
  );
}
