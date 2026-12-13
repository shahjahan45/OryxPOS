import { api } from "@/server/request";
import { updateUser } from "@/server/services/admin";
import { userSchema } from "@/lib/schemas";
export const PUT = api({ perm: "users.manage", schema: userSchema }, async ({ ctx, body, params }) => updateUser(ctx, Number(params.id), body));
