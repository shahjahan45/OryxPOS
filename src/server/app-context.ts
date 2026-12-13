import { sql } from "./db";
import { getSettings } from "./settings";
import type { CurrentUser } from "./auth";
import type { AppContextValue } from "@/components/app/app-context";

export async function buildAppContext(user: CurrentUser): Promise<AppContextValue> {
  const settings = await getSettings();
  const branches = await sql<{ id: number; name: string; code: string }[]>`
    select id, name, code from branches where deleted_at is null and id in ${sql(user.branchIds.length ? user.branchIds : [0])} order by id`;
  return {
    user: {
      id: user.id, name: user.name, email: user.email, roleName: user.roleName, roleSlug: user.roleSlug,
      permissions: user.permissions, activeBranchId: user.activeBranchId, allBranches: user.allBranches,
      discountLimitPct: user.discountLimitPct ?? settings.pos.default_discount_limit_pct,
    },
    branches: [...branches],
    currency: settings.currency,
    businessName: settings.business.name,
    timezone: settings.business.timezone || "UTC",
    taxLabel: settings.tax.tax_label,
    pricesIncludeTax: settings.tax.prices_include_tax,
  };
}
