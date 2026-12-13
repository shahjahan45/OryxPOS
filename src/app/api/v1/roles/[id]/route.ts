import { api } from "@/server/request";
import { deleteRole, saveRole } from "@/server/services/admin";
import { roleSchema } from "@/lib/schemas";
export const PUT = api({ perm: "roles.manage", schema: roleSchema }, async ({ ctx, body, params }) => saveRole(ctx, Number(params.id), body));
export const DELETE = api({ perm: "roles.manage" }, async ({ ctx, params }) => deleteRole(ctx, Number(params.id)));
