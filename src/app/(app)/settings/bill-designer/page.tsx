import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { sampleReceiptData } from "@/server/services/receipts";
import { BillDesigner } from "./designer";
import { LABEL_KEYS } from "./label-keys";
import { EN } from "@/lib/i18n/messages";

export const metadata = { title: "Bill designer" };

export default async function BillDesignerPage() {
  const ctx = await pageCtx("settings.view");
  const [s, sample] = await Promise.all([getSettings(), sampleReceiptData(ctx.branchId, ctx.user.name)]);
  const overrides = s.locale.overrides ?? {};
  const defaults = Object.fromEntries(LABEL_KEYS.map((k) => [k, EN[k as keyof typeof EN] as string]));
  return (
    <BillDesigner
      initial={s.receipt}
      sample={sample.data}
      logoUrl={s.business.logo_url}
      labelDefaults={defaults}
      labelOverrides={Object.fromEntries(LABEL_KEYS.filter((k) => overrides[k]).map((k) => [k, overrides[k]]))}
      locale={s.locale}
      canEdit={can(ctx.user, "settings.manage")}
    />
  );
}
