import type { Tx } from "./client.ts"
import { auditLogs } from "./schema.ts"
import type { TenantContext } from "./tenant.ts"

export type AuditEntry = {
  action: string
  entityType: string
  entityId?: string
  before?: unknown
  after?: unknown
}

/** Records who did what, inside the caller's tenant transaction (so it commits or rolls back with it). */
export async function writeAudit(tx: Tx, ctx: TenantContext, entry: AuditEntry) {
  await tx.insert(auditLogs).values({
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId ?? null,
    before: entry.before ?? null,
    after: entry.after ?? null,
  })
}
