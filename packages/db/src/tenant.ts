import { sql } from "drizzle-orm"

import { can, type Permission } from "@workspace/domain"

import type { Db, Tx } from "./client.ts"

export type TenantContext = {
  tenantId: string
  userId: string
  permissions: readonly string[]
}

export class PermissionDeniedError extends Error {
  constructor(readonly permission: Permission) {
    super(`Permission denied: ${permission}`)
    this.name = "PermissionDeniedError"
  }
}

/**
 * The only entry point for tenant data. Checks the permission before opening the transaction,
 * then runs `fn` as the non-owner app_user role with app.tenant_id set, so Postgres RLS
 * confines every statement to the tenant. `required: null` means no specific permission.
 */
export async function runAsTenant<T>(
  db: Db,
  ctx: TenantContext,
  required: Permission | null,
  fn: (tx: Tx) => Promise<T>
): Promise<T> {
  if (required && !can(ctx.permissions, required)) throw new PermissionDeniedError(required)
  return db.transaction(async (tx) => {
    await tx.execute(sql`set local role app_user`)
    await tx.execute(sql`select set_config('app.tenant_id', ${ctx.tenantId}, true)`)
    return fn(tx)
  })
}
