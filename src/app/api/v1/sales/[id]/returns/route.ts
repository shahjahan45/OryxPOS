import { api } from "@/server/request";
import { createReturn } from "@/server/services/sales";
import { returnSchema } from "@/lib/schemas";
export const POST = api({ perm: ["sales.return", "pos.sell"], schema: returnSchema }, async ({ ctx, body, params }) => createReturn(ctx, Number(params.id), body));
