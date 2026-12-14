import { api } from "@/server/request";
import { listAccounts } from "@/server/services/finance";
/** v1.7: cash and bank accounts with their balances. */
export const GET = api({ perm: ["accounts.view", "cheques.manage", "assets.manage"] }, async ({ ctx }) => listAccounts(ctx));
