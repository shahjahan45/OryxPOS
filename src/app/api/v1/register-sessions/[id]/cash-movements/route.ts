import { api } from "@/server/request";
import { cashMovement } from "@/server/services/registers";
import { cashMovementSchema } from "@/lib/schemas";
export const POST = api({ perm: "pos.register", schema: cashMovementSchema }, async ({ ctx, body, params }) => cashMovement(ctx, Number(params.id), body));
