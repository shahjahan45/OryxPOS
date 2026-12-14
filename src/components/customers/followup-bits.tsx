import { Check, X, RotateCcw, PhoneCall, CalendarPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EntityForm, type FieldDef } from "@/components/shared/entity-form";

/** v1.7: shared pieces for customer follow-ups and visit history. */
export const FOLLOWUP_KIND_LABEL: Record<string, string> = {
  call: "Phone call", visit: "Visit", whatsapp: "WhatsApp", sms: "SMS", email: "Email", meeting: "Meeting", other: "Other",
};
const kindOptions = Object.entries(FOLLOWUP_KIND_LABEL).map(([value, label]) => ({ value, label }));

export function followupFields(mode: "log" | "plan", users: { id: number; name: string }[]): FieldDef[] {
  return [
    { name: "kind", label: "Type", type: "select", options: kindOptions, required: true },
    { name: "subject", label: mode === "log" ? "What was it about" : "What to follow up", required: true, placeholder: mode === "log" ? "e.g. Asked for wholesale prices" : "e.g. Call back about the rice order" },
    mode === "log"
      ? { name: "due_date", label: "Date", type: "date" }
      : { name: "due_date", label: "Follow up on", type: "date", required: true },
    ...(mode === "plan" ? [{ name: "assigned_to", label: "Who will do it", type: "select" as const, emptyOption: "Me", options: users.map((u) => ({ value: u.id, label: u.name })) }] : []),
    { name: "note", label: mode === "log" ? "Notes" : "Details", type: "textarea", full: true },
  ];
}

export function AddFollowupButtons({ customerId, users, today }: { customerId: number; users: { id: number; name: string }[]; today: string }) {
  const endpoint = `/api/v1/customers/${customerId}/followups`;
  return (
    <div className="flex flex-wrap gap-2">
      <EntityForm title="Log a call or visit" description="Keeps the customer's visit history." endpoint={endpoint} hidden={{ mode: "log" }} initial={{ kind: "visit", due_date: today }}
        fields={followupFields("log", users)} successMessage="Added to the visit history" submitLabel="Save"
        trigger={<Button variant="outline" size="sm" data-testid="followup-log"><PhoneCall className="h-4 w-4" />Log contact</Button>} />
      <EntityForm title="Plan a follow-up" description="It shows on the follow-up list and in the bell when it is due." endpoint={endpoint} hidden={{ mode: "plan" }} initial={{ kind: "call" }}
        fields={followupFields("plan", users)} successMessage="Follow-up planned" submitLabel="Plan"
        trigger={<Button size="sm" data-testid="followup-plan"><CalendarPlus className="h-4 w-4" />Follow-up</Button>} />
    </div>
  );
}

export function FollowupActions({ id, subject, status, canReopen = true }: { id: number; subject: string; status: string; canReopen?: boolean }) {
  const endpoint = `/api/v1/followups/${id}/action`;
  if (status !== "open") {
    return canReopen ? (
      <EntityForm title="Reopen this follow-up?" endpoint={endpoint} hidden={{ action: "reopen" }} fields={[]} size="sm" submitLabel="Reopen" successMessage="Follow-up reopened"
        trigger={<Button variant="ghost" size="icon-sm" title="Reopen" aria-label={`Reopen ${subject}`}><RotateCcw className="h-4 w-4" /></Button>} />
    ) : null;
  }
  return (
    <div className="flex justify-end gap-1">
      <EntityForm title="Follow-up done" description={subject} endpoint={endpoint} hidden={{ action: "done" }} size="sm" submitLabel="Mark done" successMessage="Follow-up done"
        fields={[
          { name: "outcome", label: "What happened", type: "textarea", full: true, placeholder: "e.g. Ordered 20 bags, delivery on Sunday" },
          { name: "next_date", label: "Next follow-up (optional)", type: "date", full: true },
          { name: "next_subject", label: "Next follow-up about", full: true, placeholder: "Leave empty to keep the same subject" },
        ]}
        trigger={<Button variant="ghost" size="sm" className="text-success" title="Done" data-testid="followup-done"><Check className="h-4 w-4" />Done</Button>} />
      <EntityForm title="Cancel this follow-up?" description={subject} endpoint={endpoint} hidden={{ action: "cancel" }} size="sm" submitLabel="Cancel follow-up" successMessage="Follow-up cancelled"
        fields={[{ name: "outcome", label: "Reason", full: true }]}
        trigger={<Button variant="ghost" size="icon-sm" title="Cancel" aria-label={`Cancel ${subject}`}><X className="h-4 w-4" /></Button>} />
    </div>
  );
}
