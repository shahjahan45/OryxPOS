import { api } from "@/server/request";
import { listMessages } from "@/server/services/messages";
import { toCsv } from "@/lib/csv";
import { displayMobile } from "@/lib/digital-bill";

/** v1.6: communication log. ?format=csv downloads the filtered list (up to 5,000 rows). */
export const GET = api({ perm: "comms.view" }, async ({ ctx, req }) => {
  const p = new URL(req.url).searchParams;
  const csv = p.get("format") === "csv";
  const r = await listMessages(ctx, {
    q: p.get("q"), from: p.get("from"), to: p.get("to"), branch: p.get("branch") ? Number(p.get("branch")) : null,
    channel: p.get("channel"), status: p.get("status"), provider: p.get("provider"),
    page: csv ? 1 : Number(p.get("page") ?? 1), per: csv ? 5000 : Number(p.get("per") ?? 25),
  });
  if (!csv) return r;
  const text = toCsv(
    ["Date and time (UTC)", "Customer", "Mobile", "Invoice", "Channel", "Provider", "Purpose", "Branch", "Status", "Failure reason", "Attempts", "Sent by", "Delivered", "Read"],
    r.rows.map((m) => [new Date(m.created_at).toISOString(), m.customer_name ?? "", displayMobile(m.phone), m.invoice_no ?? "", m.channel, m.provider, m.purpose,
      m.branch_name ?? "", m.status, m.error ?? "", m.attempts, m.sent_by ?? "", m.delivered_at ? new Date(m.delivered_at).toISOString() : "", m.read_at ? new Date(m.read_at).toISOString() : ""]),
  );
  return new Response("﻿" + text, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="communication-log.csv"`, "Cache-Control": "no-store" } });
});
