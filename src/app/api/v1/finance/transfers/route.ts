import { api } from "@/server/request";
import { moneyTransferSchema } from "@/lib/schemas";
import { transferMoney } from "@/server/services/finance";
/** v1.7: move money between two accounts (e.g. bank the day's cash). */
export const POST = api({ perm: "accounts.manage", schema: moneyTransferSchema }, async ({ ctx, body }) => transferMoney(ctx, body));
