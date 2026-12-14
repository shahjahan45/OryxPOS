import { Ban, Receipt } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, Table, Th, Td } from "@/components/ui/misc";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { M, D } from "@/components/shared/fmt";

export interface VoucherRow {
  id: number; voucher_no: string; entry_date: string; direction: string; amount: number; kind: string; party_name: string | null; reference: string | null; note: string | null;
  voided_at: string | null; void_reason: string | null; account_name: string; category: string | null; created_by_name: string | null;
}

/** v1.7: vouchers (other income, owner capital and drawings) with a void action. */
export function VoucherTable({ rows, canVoid, showCategory, empty }: { rows: VoucherRow[]; canVoid: boolean; showCategory?: boolean; empty: string }) {
  if (!rows.length) return <EmptyState icon={Receipt} title={empty} />;
  return (
    <Table>
      <thead><tr><Th>Date</Th><Th>Voucher</Th><Th>{showCategory ? "Income type" : "Type"}</Th><Th>Details</Th><Th>Account</Th><Th align="right">Amount</Th><Th /></tr></thead>
      <tbody>
        {rows.map((v) => (
          <tr key={v.id} className={v.voided_at ? "opacity-60" : "hover:bg-surface-2/60"}>
            <Td className="whitespace-nowrap"><D v={v.entry_date} /></Td>
            <Td className="font-mono text-xs">{v.voucher_no}</Td>
            <Td>{showCategory ? v.category : v.kind === "owner_capital" ? <Badge tone="success" icon={false}>Capital in</Badge> : <Badge tone="warning" icon={false}>Drawings</Badge>}</Td>
            <Td className="max-w-72"><span className="block truncate">{[v.party_name, v.reference].filter(Boolean).join(" · ") || "—"}</span>
              {(v.note || v.created_by_name) && <span className="block truncate text-xs text-muted">{[v.note, v.created_by_name].filter(Boolean).join(" · ")}</span>}
              {v.voided_at && <span className="block text-xs text-danger">Voided: {v.void_reason}</span>}</Td>
            <Td className="text-muted">{v.account_name}</Td>
            <Td align="right" className={`font-semibold ${v.direction === "in" ? "text-success" : "text-danger"}`}>{v.direction === "in" ? "+" : "−"}<M v={v.amount} /></Td>
            <Td align="right">{v.voided_at ? <Badge icon={false}>Voided</Badge> : canVoid && (
              <ConfirmAction trigger={<Button variant="ghost" size="icon-sm" aria-label={`Void ${v.voucher_no}`}><Ban className="h-4 w-4 text-danger" /></Button>} title={`Void ${v.voucher_no}?`}
                message="It is taken out of the cash book and the reports. The voucher stays listed as voided." endpoint={`/api/v1/finance/vouchers/${v.id}/void`} reason confirmLabel="Void" successMessage="Voucher voided" />
            )}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}
