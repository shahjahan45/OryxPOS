import { api } from "@/server/request";
import { createUser } from "@/server/services/admin";
import { userSchema } from "@/lib/schemas";
export const POST = api({ perm: "users.manage", schema: userSchema }, async ({ ctx, body }) => createUser(ctx, body));
