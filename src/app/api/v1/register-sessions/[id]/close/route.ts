import { api } from "@/server/request";
import { closeRegister } from "@/server/services/registers";
import { closeRegisterSchema } from "@/lib/schemas";
export const POST = api({ perm: ["pos.register", "registers.view"], schema: closeRegisterSchema }, async ({ ctx, body, params }) => closeRegister(ctx, Number(params.id), body));
