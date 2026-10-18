import { sql } from "drizzle-orm"

import type { Tx } from "../client.ts"

/**
 * Loads display names for users belonging to the current tenant.
 *
 * Dedupes non-empty ids, returns an empty map when no valid ids are provided.
 * Executes a single call to tenant_user_names($1::text[]).
 * Must be called inside a tenant transaction (runAsTenant / withTx).
 */
export async function loadUserNames(
  tx: Tx,
  ids: readonly (string | null | undefined)[]
): Promise<Map<string, string>> {
  const uniqueIds = [
    ...new Set(
      ids.filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0
      )
    ),
  ]

  if (uniqueIds.length === 0) {
    return new Map<string, string>()
  }

  const result = await tx.execute<{ id: string; name: string }>(
    sql`select * from tenant_user_names(${sql.param(uniqueIds)}::text[])`
  )

  const rows: Array<{ id?: unknown; name?: unknown }> = Array.isArray(result)
    ? (result as Array<{ id?: unknown; name?: unknown }>)
    : Array.isArray((result as { rows?: unknown }).rows)
      ? ((result as { rows: Array<{ id?: unknown; name?: unknown }> }).rows)
      : []

  const map = new Map<string, string>()
  for (const row of rows) {
    if (typeof row.id === "string" && typeof row.name === "string") {
      map.set(row.id, row.name)
    }
  }

  return map
}
