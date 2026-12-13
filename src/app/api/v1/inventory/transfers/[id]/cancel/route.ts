import { api } from "@/server/request";
import { cancelTransfer } from "@/server/services/inventory";
export const POST = api({ perm: "inventory.transfer" }, async ({ ctx, params }) => cancelTransfer(ctx, Number(params.id)));
