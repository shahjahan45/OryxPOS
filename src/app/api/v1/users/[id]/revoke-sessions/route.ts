import { api } from "@/server/request";
import { revokeSessions } from "@/server/services/admin";
export const POST = api({ perm: "users.manage" }, async ({ ctx, params }) => revokeSessions(ctx, Number(params.id)));
