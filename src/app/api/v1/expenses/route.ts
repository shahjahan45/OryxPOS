import { api } from "@/server/request";
import { createExpense } from "@/server/services/inventory";
import { expenseSchema } from "@/lib/schemas";
export const POST = api({ perm: "expenses.manage", schema: expenseSchema }, async ({ ctx, body }) => createExpense(ctx, body));
