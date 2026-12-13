import { api } from "@/server/request";
import { createTransfer } from "@/server/services/inventory";
import { transferSchema } from "@/lib/schemas";
export const POST = api({ perm: "inventory.transfer", schema: transferSchema }, async ({ ctx, body }) => createTransfer(ctx, body));
