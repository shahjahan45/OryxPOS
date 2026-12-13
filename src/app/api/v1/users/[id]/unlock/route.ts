import { api } from "@/server/request";
import { unlockUser } from "@/server/services/admin";
export const POST = api({ perm: "users.manage" }, async ({ ctx, params }) => unlockUser(ctx, Number(params.id)));
