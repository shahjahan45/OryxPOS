import { api } from "@/server/request";
import { saveRole } from "@/server/services/admin";
import { roleSchema } from "@/lib/schemas";
export const POST = api({ perm: "roles.manage", schema: roleSchema }, async ({ ctx, body }) => saveRole(ctx, null, body));
