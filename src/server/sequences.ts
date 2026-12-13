import type { Tx } from "./db";

const DEFAULT_PREFIX: Record<string, string> = {
  sale: "INV-", return: "RET-", purchase: "PUR-", purchase_return: "PRT-",
  adjustment: "ADJ-", transfer: "TRF-", expense: "EXP-",
};

/** Allocate the next document number for a branch atomically (row lock). */
export async function nextDocNumber(tx: Tx, branchId: number, docType: string): Promise<string> {
  const [row] = await tx<{ prefix: string; n: number; padding: number; code: string }[]>`
    with up as (
      insert into document_sequences (branch_id, doc_type, prefix, next_number)
      values (${branchId}, ${docType}, ${DEFAULT_PREFIX[docType] ?? docType.toUpperCase() + "-"}, 2)
      on conflict (branch_id, doc_type) do update set next_number = document_sequences.next_number + 1
      returning prefix, next_number - 1 as n, padding
    )
    select up.prefix, up.n, up.padding, b.code from up, branches b where b.id = ${branchId}`;
  const num = String(row.n).padStart(row.padding, "0");
  // Invoice numbers are unique per branch; documents that are globally unique include the branch code.
  return docType === "sale" || docType === "return" ? `${row.prefix}${num}` : `${row.prefix}${row.code}-${num}`;
}
