import type { FieldDef } from "@/components/shared/entity-form";
export const customerFields = (isNew: boolean): FieldDef[] => [
  { name: "name", label: "Name", required: true },
  { name: "type", label: "Type", type: "select", options: [{ value: "individual", label: "Individual" }, { value: "business", label: "Business" }] },
  { name: "phone", label: "Phone" },
  { name: "email", label: "Email", type: "email" },
  { name: "tax_id", label: "Tax ID" },
  { name: "credit_limit", label: "Credit limit", type: "number", hint: "0 = no credit sales" },
  ...(isNew ? [{ name: "opening_balance", label: "Opening balance", type: "number" as const, hint: "Amount the customer already owes" }] : []),
  { name: "address", label: "Address", type: "textarea" },
  { name: "notes", label: "Internal notes", type: "textarea" },
  { name: "is_active", label: "Active", type: "checkbox" },
];
export const supplierFields = (isNew: boolean): FieldDef[] => [
  { name: "name", label: "Company name", required: true },
  { name: "contact_person", label: "Contact person" },
  { name: "phone", label: "Phone" },
  { name: "email", label: "Email", type: "email" },
  { name: "tax_id", label: "Tax ID" },
  { name: "payment_terms", label: "Payment terms", placeholder: "e.g. Net 30" },
  ...(isNew ? [{ name: "opening_balance", label: "Opening balance", type: "number" as const, hint: "Amount you already owe this supplier" }] : []),
  { name: "address", label: "Address", type: "textarea" },
  { name: "notes", label: "Internal notes", type: "textarea" },
  { name: "is_active", label: "Active", type: "checkbox" },
];
