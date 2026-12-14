import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { SettingsForm } from "../settings-form";
import { Card, CardHeader } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/button";

export const metadata = { title: "POS settings" };

export default async function PosSettingsPage() {
  const ctx = await pageCtx("settings.view");
  const s = await getSettings();
  const edit = can(ctx.user, "settings.manage");
  return (
    <div className="grid gap-5">
      <SettingsForm group="pos" title="Selling rules and tills" description="Applies to both tills. The till of each register (Standard or Supermarket) is chosen under Branches & registers." canEdit={edit} initial={s.pos as never}
        fields={[
          { name: "default_mode", label: "Default till", type: "select", options: [{ value: "standard", label: "Standard POS (product tiles)" }, { value: "supermarket", label: "Supermarket POS (barcode-first)" }], hint: "Used by registers that have not chosen a till." },
          { name: "default_discount_limit_pct", label: "Default discount limit (%)", type: "number", step: "0.01", hint: "Cashiers need manager approval above this. A user's own limit overrides it." },
          { name: "cash_rounding", label: "Cash rounding increment", type: "number", step: "0.01", hint: "e.g. 0.05 rounds cash totals to the nearest 5 cents. 0 = off." },
          { name: "session_idle_minutes", label: "Sign out after idle (minutes)", type: "number", step: "1" },
          { name: "allow_negative_stock", label: "Allow selling below zero stock", type: "checkbox", hint: "When off, a sale that would take stock below zero is blocked." },
          { name: "require_customer_for_credit", label: "Require a named customer for credit (on account) sales", type: "checkbox" },
          { name: "allow_pin_login", label: "Cashiers may sign in on the cashier screen with their PIN (admins always use a password)", type: "checkbox" },
          { name: "require_approval_to_remove", label: "Removing a scanned item or cancelling a bill needs a manager (users without “Remove items / cancel bills” permission)", type: "checkbox", hint: "Every removal is written to the audit log either way." },
          { name: "scan_sound", label: "Beep on every scan (low tone for unknown barcodes)", type: "checkbox" },
          { name: "show_product_images", label: "Show product pictures in the supermarket product search", type: "checkbox" },
          { name: "bill_preview", label: "Show the bill preview after every sale (receipt styles, Print, Share)", type: "checkbox", hint: "Each till can switch it off under Options in the preview." },
        ]} />
      <SettingsForm group="barcode" title="Barcodes and scale labels" description="Scanners that type the code and press Enter work without setup. Weighing scales print EAN-13 labels: prefix + item code + weight or price + check digit." canEdit={edit} initial={s.barcode as never}
        fields={[
          { name: "scale_enabled", label: "Read weighing-scale labels", type: "checkbox", hint: "A label is only read as a scale label when no product has that exact barcode." },
          { name: "scale_prefixes", label: "Scale label prefixes", hint: "Comma-separated, usually 20–29 (in-store EAN-13)." },
          { name: "scale_item_digits", label: "Digits of the item code", type: "number", step: "1", hint: "4–6, usually 5. The item code is matched to the product's SKU or barcode (leading zeros ignored)." },
          { name: "scale_value", label: "The label carries", type: "select", options: [{ value: "weight", label: "Weight (becomes the quantity)" }, { value: "price", label: "Price (quantity = price ÷ unit price)" }] },
          { name: "scale_decimals", label: "Decimals in the value", type: "number", step: "1", hint: "Weight in grams → 3 (01250 = 1.250 kg). Price in cents → 2." },
        ]} />
      <Card>
        <CardHeader title="Bills & receipts" description="Templates, logo, header and footer, fields, labels and printing are set in the bill designer, with a live preview." action={<LinkButton href="/settings/bill-designer" size="sm">Open bill designer</LinkButton>} />
      </Card>
      <SettingsForm group="inventory" title="Inventory" canEdit={edit} initial={s.inventory as never}
        fields={[
          { name: "valuation_method", label: "Stock valuation", type: "select", options: [{ value: "weighted_average", label: "Weighted average cost" }], hint: "Weighted average is the only method in v1." },
          { name: "near_expiry_days", label: "Near-expiry warning (days)", type: "number", step: "1", hint: "Batches expiring within this many days are flagged on the dashboard, product page and expiry report." },
        ]} />
    </div>
  );
}
