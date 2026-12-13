import { api } from "@/server/request";
import { getReceiptData } from "@/server/services/receipts";

/** Receipt data in the bill currency plus the bill design: used for previews and direct (ESC/POS) printing. */
export const GET = api({ perm: ["sales.view", "sales.view_own", "pos.sell"] }, async ({ ctx, params }) => getReceiptData(ctx, Number(params.id)));
