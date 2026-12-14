import { api } from "@/server/request";
import { assetSchema } from "@/lib/schemas";
import { createAsset, listAssets } from "@/server/services/finance";
/** v1.7: fixed assets with depreciation and book value (?as_of=YYYY-MM-DD). */
export const GET = api({ perm: ["assets.manage", "accounts.view"] }, async ({ ctx, req }) => {
  const v = new URL(req.url).searchParams.get("as_of");
  return listAssets(ctx, v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
});
export const POST = api({ perm: "assets.manage", schema: assetSchema }, async ({ ctx, body }) => createAsset(ctx, body));
