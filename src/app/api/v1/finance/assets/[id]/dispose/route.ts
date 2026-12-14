import { api } from "@/server/request";
import { disposeAssetSchema } from "@/lib/schemas";
import { disposeAsset } from "@/server/services/finance";
/** v1.7: sell or write off an asset. */
export const POST = api({ perm: "assets.manage", schema: disposeAssetSchema }, async ({ ctx, body, params }) => disposeAsset(ctx, Number(params.id), body));
