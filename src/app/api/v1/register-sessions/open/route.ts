import { api } from "@/server/request";
import { openRegister } from "@/server/services/registers";
import { openRegisterSchema } from "@/lib/schemas";
export const POST = api({ perm: "pos.register", schema: openRegisterSchema }, async ({ ctx, body }) => openRegister(ctx, body.register_id, body.opening_float));
