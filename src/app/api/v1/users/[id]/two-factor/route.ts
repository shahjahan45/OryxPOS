import { api } from "@/server/request";
import { adminResetTotp } from "@/server/services/account-security";
export const DELETE = api({ perm: "users.manage" }, async ({ ctx, params }) => adminResetTotp(ctx, Number(params.id)));
