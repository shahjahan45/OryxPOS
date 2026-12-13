import { sql, type Tx } from "./db";

export interface AuditActor { id: number; name: string; roleName: string; branchId: number | null }
export interface AuditEntry {
  action: string; entity?: string; entityId?: string | number | null;
  before?: unknown; after?: unknown; branchId?: number | null;
}

export async function audit(
  actor: AuditActor | null,
  e: AuditEntry,
  meta: { ip?: string | null; userAgent?: string | null } = {},
  tx: Tx = sql,
) {
  await tx`insert into audit_logs (user_id, user_name, role_name, branch_id, action, entity, entity_id, before, after, ip, user_agent)
    values (${actor?.id ?? null}, ${actor?.name ?? null}, ${actor?.roleName ?? null}, ${e.branchId ?? actor?.branchId ?? null},
      ${e.action}, ${e.entity ?? null}, ${e.entityId != null ? String(e.entityId) : null},
      ${e.before === undefined ? null : tx.json(e.before as never)}, ${e.after === undefined ? null : tx.json(e.after as never)},
      ${meta.ip ?? null}, ${meta.userAgent ?? null})`;
}

import type { Ctx } from "./auth";
export function auditCtx(ctx: Ctx, e: AuditEntry, tx: Tx = sql) {
  return audit(
    { id: ctx.user.id, name: ctx.user.name, roleName: ctx.user.roleName, branchId: ctx.branchId },
    e,
    { ip: ctx.ip, userAgent: ctx.userAgent },
    tx,
  );
}
