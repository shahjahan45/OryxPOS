import { api } from "@/server/request";
import { methodAccountsSchema } from "@/lib/schemas";
import { methodAccounts, saveMethodAccounts } from "@/server/services/finance";
/** v1.7: which account each payment method's money goes to (default, and per branch). */
export const GET = api({ perm: "accounts.view" }, async ({ ctx }) => methodAccounts(ctx));
export const PUT = api({ perm: "accounts.manage", schema: methodAccountsSchema }, async ({ ctx, body }) => saveMethodAccounts(ctx, body));
