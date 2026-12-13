import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { getSettings } from "@/server/settings";
import { SettingsForm } from "./settings-form";

export const metadata = { title: "Business settings" };

const ZONES = Intl.supportedValuesOf("timeZone");

export default async function BusinessSettingsPage() {
  const ctx = await pageCtx("settings.view");
  const s = await getSettings();
  const edit = can(ctx.user, "settings.manage");
  return (
    <div className="grid gap-5">
      <SettingsForm group="business" title="Business details" description="Shown on receipts, invoices and statements." canEdit={edit} initial={s.business as never}
        fields={[
          { name: "name", label: "Trading name", required: true, maxLength: 120 },
          { name: "legal_name", label: "Legal name", maxLength: 160 },
          { name: "tax_number", label: "Tax / VAT registration number", maxLength: 60 },
          { name: "phone", label: "Phone", maxLength: 40 },
          { name: "email", label: "Email", type: "email", maxLength: 160 },
          { name: "website", label: "Website", maxLength: 200 },
          { name: "timezone", label: "Time zone", type: "select", options: ZONES.map((z) => ({ value: z, label: z })), hint: "Used for business days, reports and receipt times." },
          { name: "logo_url", label: "Logo URL", maxLength: 500, hint: "A link to a PNG/SVG image (optional)." },
          { name: "address", label: "Address", type: "textarea", maxLength: 500 },
        ]} />
      <div className="grid gap-5 xl:grid-cols-2">
        <SettingsForm group="currency" title="Currency" description="How the main currency is written. To change the currency itself, or to add LKR, QAR, SAR, AED or USD, use Settings > Currencies." canEdit={edit} initial={s.currency as never}
          fields={[
            { name: "code", label: "ISO code", required: true, maxLength: 3, hint: "Changed on Settings > Currencies" },
            { name: "symbol", label: "Symbol", required: true, maxLength: 6 },
            { name: "decimals", label: "Decimal places", type: "select", options: [0, 1, 2, 3].map((n) => ({ value: String(n), label: String(n) })) },
            { name: "symbol_position", label: "Symbol position", type: "select", options: [{ value: "before", label: "Before amount ($10)" }, { value: "after", label: "After amount (10 kr)" }] },
            { name: "thousand_separator", label: "Thousands separator", maxLength: 1, hint: "Leave empty for none" },
            { name: "decimal_separator", label: "Decimal separator", required: true, maxLength: 1 },
          ]} />
        <SettingsForm group="tax" title="Tax" description="Tax rates themselves are managed under Tax & payments." canEdit={edit} initial={s.tax as never}
          fields={[
            { name: "tax_label", label: "Tax label", required: true, maxLength: 30, hint: "e.g. VAT, GST, Sales tax" },
            { name: "prices_include_tax", label: "Selling prices already include tax", type: "checkbox", hint: "Tick for VAT/GST-inclusive shelf prices; untick to add tax at checkout." },
          ]} />
      </div>
    </div>
  );
}
