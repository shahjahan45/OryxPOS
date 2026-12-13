import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { Card, CardHeader } from "@/components/ui/card";
import { Table, Th, Td } from "@/components/ui/misc";
import { SequenceEditor } from "./sequence-editor";

export const metadata = { title: "Document numbering" };

const LABELS: Record<string, string> = { sale: "Sales invoice", return: "Sales return", purchase: "Purchase", purchase_return: "Purchase return", adjustment: "Stock adjustment", transfer: "Stock transfer", expense: "Expense" };
const DEFAULT: Record<string, string> = { sale: "INV-", return: "RET-", purchase: "PUR-", purchase_return: "PRT-", adjustment: "ADJ-", transfer: "TRF-", expense: "EXP-" };

export default async function NumberingPage() {
  const ctx = await pageCtx("settings.view");
  const [branches, seqs] = await Promise.all([
    sql`select id, name, code from branches where deleted_at is null order by id`,
    sql`select * from document_sequences`,
  ]);
  const edit = can(ctx.user, "settings.manage");
  return (
    <div className="grid gap-5">
      {branches.map((b) => (
        <Card key={b.id as number}>
          <CardHeader title={`${b.name} (${b.code})`} description="Numbers are issued in order and never reused. The next number can only move forward." />
          <Table>
            <thead><tr><Th>Document</Th><Th>Prefix</Th><Th align="right">Next number</Th><Th>Next document will be</Th>{edit && <Th align="right"><span className="sr-only">Edit</span></Th>}</tr></thead>
            <tbody>
              {Object.keys(LABELS).map((t) => {
                const s = seqs.find((x) => x.branch_id === b.id && x.doc_type === t);
                const prefix = (s?.prefix as string) ?? DEFAULT[t];
                const next = Number(s?.next_number ?? 1);
                const pad = Number(s?.padding ?? 6);
                const example = t === "sale" || t === "return" ? `${prefix}${String(next).padStart(pad, "0")}` : `${prefix}${b.code}-${String(next).padStart(pad, "0")}`;
                return (
                  <tr key={t} className="hover:bg-surface-2/60">
                    <Td>{LABELS[t]}</Td><Td className="font-mono text-[13px]">{prefix}</Td><Td align="right">{next}</Td>
                    <Td className="font-mono text-[13px]">{example}</Td>
                    {edit && <Td align="right"><SequenceEditor branchId={b.id as number} docType={t} label={LABELS[t]} prefix={prefix} next={next} /></Td>}
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Card>
      ))}
    </div>
  );
}
