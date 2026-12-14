import { sql } from "@/server/db";
import { pageCtx } from "@/server/request";
import { can } from "@/server/auth";
import { ResourceTable } from "@/components/shared/resource-table";

export const metadata = { title: "Branches & registers" };

export default async function BranchSettingsPage() {
  const ctx = await pageCtx("branches.manage", "settings.view");
  const [branches, registers, printers, currencies] = await Promise.all([
    sql`select * from branches where deleted_at is null order by id`,
    sql`select r.*, b.name as branch_name from registers r join branches b on b.id = r.branch_id where r.deleted_at is null and b.deleted_at is null order by b.id, r.name`,
    sql`select p.id, p.name, p.purpose, b.name as branch_name from printers p join branches b on b.id = p.branch_id where p.deleted_at is null and p.is_active order by b.id, p.name`,
    sql`select code from currencies where is_active order by sort_order, code`,
  ]);
  const edit = can(ctx.user, "branches.manage");
  const branchLookup = Object.fromEntries(branches.map((b) => [String(b.id), b.name as string]));
  const printerLookup = Object.fromEntries(printers.map((p) => [String(p.id), p.name as string]));
  const printerOpts = (purpose: string) => printers.filter((p) => (p.purpose ?? "receipt") === purpose).map((p) => ({ value: p.id as number, label: `${p.name} (${p.branch_name})` }));
  return (
    <div className="grid gap-5">
      <ResourceTable resource="branches" label="Branch" title="Branches" description="Each branch keeps its own stock, registers and invoice numbering. A new branch gets “Register 1” automatically."
        rows={branches} canEdit={edit} defaults={{ is_active: true }}
        columns={[{ key: "code", label: "Code" }, { key: "name", label: "Name" }, { key: "manager_name", label: "Manager" }, { key: "phone", label: "Phone" }, { key: "default_currency", label: "Currency" }, { key: "is_active", label: "Active", type: "bool" }]}
        fields={[
          { name: "code", label: "Code", required: true, hint: "Short code used in document numbers, e.g. AIR" }, { name: "name", label: "Name", required: true },
          { name: "phone", label: "Phone" }, { name: "email", label: "Email", type: "email" }, { name: "address", label: "Address", type: "textarea" },
          { name: "manager_name", label: "Branch manager" }, { name: "tax_number", label: "Tax / VAT number", hint: "Printed on bills of this branch instead of the business number." },
          { name: "country", label: "Country", type: "select", emptyOption: "Same as local mobile numbers", options: [["QA", "Qatar"], ["LK", "Sri Lanka"], ["SA", "Saudi Arabia"], ["AE", "United Arab Emirates"], ["KW", "Kuwait"], ["BH", "Bahrain"], ["OM", "Oman"], ["IN", "India"]].map(([value, label]) => ({ value, label })), hint: "Chooses the SMS gateway for this branch (Settings > Communications)." },
          { name: "default_currency", label: "Default bill currency", type: "select", emptyOption: "Main currency", options: currencies.map((c) => ({ value: c.code as string, label: c.code as string })), hint: "The POS of this branch starts new bills in this currency." },
          { name: "receipt_header", label: "Bill header text", type: "textarea", hint: "Extra lines printed under the branch address." },
          { name: "receipt_footer", label: "Bill footer text", type: "textarea", hint: "Printed above the general footer." },
          { name: "is_active", label: "Active", type: "checkbox" },
        ]} />
      <ResourceTable resource="registers" label="Register" title="Registers (POS terminals)" description="A cashier opens a session on a register before selling. Each register chooses its till (Standard or Supermarket) and its own printers."
        rows={registers} canEdit={edit} defaults={{ is_active: true, branch_id: ctx.branchId, pos_mode: "standard" }}
        columns={[
          { key: "name", label: "Name" }, { key: "branch_id", label: "Branch", type: "lookup", lookup: branchLookup },
          { key: "pos_mode", label: "Till", type: "lookup", lookup: { standard: "Standard", supermarket: "Supermarket" } },
          { key: "printer_id", label: "Receipt printer", type: "lookup", lookup: printerLookup }, { key: "invoice_printer_id", label: "A4/A5 printer", type: "lookup", lookup: printerLookup },
          { key: "is_active", label: "Active", type: "bool" },
        ]}
        fields={[
          { name: "branch_id", label: "Branch", type: "select", required: true, options: branches.map((b) => ({ value: b.id as number, label: b.name as string })) },
          { name: "name", label: "Name", required: true, placeholder: "Counter 1" },
          { name: "pos_mode", label: "Till on this register", type: "select", required: true, options: [{ value: "standard", label: "Standard POS (product tiles)" }, { value: "supermarket", label: "Supermarket POS (barcode-first)" }], hint: "Where “Start selling” on the POS home goes. Cashiers can still switch." },
          { name: "printer_id", label: "Receipt printer", type: "select", emptyOption: "Branch default receipt printer", options: printerOpts("receipt"), hint: "Add printers under Settings > Printers." },
          { name: "invoice_printer_id", label: "A4 / A5 invoice printer", type: "select", emptyOption: "Branch default (or print dialog)", options: printerOpts("invoice") },
          { name: "label_printer_id", label: "Label printer", type: "select", emptyOption: "Branch default label printer", options: printerOpts("label") },
          { name: "is_active", label: "Active", type: "checkbox" },
        ]} />
    </div>
  );
}
