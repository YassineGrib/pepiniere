import { and, eq } from "drizzle-orm"
import { formatDocumentNumber } from "@workspace/domain"

import type { Tx } from "../client.ts"
import { tenantCounters } from "../schema.ts"
import type { TenantContext } from "../tenant.ts"

/**
 * Assigns the next sequential document number for a tenant, document key and year.
 * Atomically locks the tenant_counters row FOR UPDATE, reads next_value, increments it,
 * and returns the pattern-formatted number.
 */
export async function nextDocumentNumber(
  tx: Tx,
  ctx: TenantContext,
  key: "purchase" | "batch" | "run" | "order" | "delivery" | "invoice",
  pattern: string,
  date: Date
): Promise<string> {
  const year = date.getFullYear()

  await tx
    .insert(tenantCounters)
    .values({
      tenantId: ctx.tenantId,
      key,
      year,
      nextValue: 1,
    })
    .onConflictDoNothing()

  const [row] = await tx
    .select({ nextValue: tenantCounters.nextValue })
    .from(tenantCounters)
    .where(
      and(
        eq(tenantCounters.tenantId, ctx.tenantId),
        eq(tenantCounters.key, key),
        eq(tenantCounters.year, year)
      )
    )
    .for("update")

  if (!row) {
    throw new Error("Failed to lock tenant counter")
  }

  const value = row.nextValue

  await tx
    .update(tenantCounters)
    .set({ nextValue: value + 1 })
    .where(
      and(
        eq(tenantCounters.tenantId, ctx.tenantId),
        eq(tenantCounters.key, key),
        eq(tenantCounters.year, year)
      )
    )

  return formatDocumentNumber(pattern, year, value)
}
