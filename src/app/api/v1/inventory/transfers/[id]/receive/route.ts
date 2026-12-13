import { api } from "@/server/request";
import { receiveTransfer } from "@/server/services/inventory";
export const POST = api({ perm: "inventory.transfer" }, async ({ ctx, params }) => receiveTransfer(ctx, Number(params.id)));
