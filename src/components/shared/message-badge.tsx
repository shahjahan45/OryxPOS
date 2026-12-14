import { Badge } from "@/components/ui/badge";

/** v1.6: status of a customer message (WhatsApp or SMS). */
export const MESSAGE_STATUS: Record<string, { label: string; tone: "success" | "warning" | "danger" | "info" | "neutral" }> = {
  pending: { label: "Queued", tone: "neutral" }, sending: { label: "Sending", tone: "neutral" }, sent: { label: "Sent", tone: "info" },
  delivered: { label: "Delivered", tone: "success" }, read: { label: "Read", tone: "success" }, failed: { label: "Failed", tone: "danger" },
  handed_off: { label: "Opened in WhatsApp", tone: "neutral" }, cancelled: { label: "Cancelled", tone: "neutral" },
};
export const EVENT_LABEL: Record<string, string> = {
  queued: "Queued", handed_off: "Opened in WhatsApp for the cashier", sent: "Sent", delivered: "Delivered", read: "Read", played: "Played",
  failed: "Failed", retry_scheduled: "Temporary error, will try again", retried: "Sent again",
};

export function MessageBadge({ status }: { status: string }) {
  const s = MESSAGE_STATUS[status] ?? { label: status, tone: "neutral" as const };
  return <Badge tone={s.tone} icon={false}>{s.label}</Badge>;
}
