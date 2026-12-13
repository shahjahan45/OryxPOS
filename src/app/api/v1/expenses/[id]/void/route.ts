import { api } from "@/server/request";
import { voidExpense } from "@/server/services/inventory";
export const POST = api({ perm: "expenses.manage" }, async ({ ctx, params }) => voidExpense(ctx, Number(params.id)));
