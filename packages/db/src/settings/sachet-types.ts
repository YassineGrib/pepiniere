import { asc, eq } from "drizzle-orm"

import { ConflictError, NotFoundError, normalizeSachetType } from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import { sachetTypes } from "../schema.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { auditSnapshot, isUniqueViolation } from "./audit-snapshot.ts"

export type SachetTypeRow = typeof sachetTypes.$inferSelect

const DUPLICATE = "errors.sachetType.duplicateCode"
const NOT_FOUND = "errors.sachetType.notFound"

export function listSachetTypes(
  db: Db,
  ctx: TenantContext,
  opts: { includeInactive?: boolean } = {}
): Promise<SachetTypeRow[]> {
  return runAsTenant(db, ctx, null, (tx) =>
    tx
      .select()
      .from(sachetTypes)
      .where(opts.includeInactive ? undefined : eq(sachetTypes.active, true))
      .orderBy(asc(sachetTypes.code))
  )
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function findVisible(tx: Tx, id: string) {
  // A malformed id can never match a row: answer NotFound instead of a Postgres cast error.
  if (!UUID.test(id)) throw new NotFoundError(NOT_FOUND)
  const [row] = await tx.select().from(sachetTypes).where(eq(sachetTypes.id, id))
  if (!row) throw new NotFoundError(NOT_FOUND)
  return row
}

/** Runs a write and maps a unique violation (code taken) to a ConflictError. */
async function mapConflicts<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write()
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError(DUPLICATE)
    throw error
  }
}

export function createSachetType(db: Db, ctx: TenantContext, input: unknown): Promise<SachetTypeRow> {
  const values = normalizeSachetType(input)
  return mapConflicts(() =>
    runAsTenant(db, ctx, "settings.manage", async (tx) => {
      const [row] = await tx
        .insert(sachetTypes)
        .values({ ...values, tenantId: ctx.tenantId })
        .returning()
      await writeAudit(tx, ctx, {
        action: "sachet_type.create",
        entityType: "sachet_types",
        entityId: row!.id,
        after: auditSnapshot(row),
      })
      return row!
    })
  )
}

export function updateSachetType(db: Db, ctx: TenantContext, id: string, input: unknown): Promise<SachetTypeRow> {
  const values = normalizeSachetType(input)
  return mapConflicts(() =>
    runAsTenant(db, ctx, "settings.manage", async (tx) => {
      const before = await findVisible(tx, id)
      const [row] = await tx.update(sachetTypes).set(values).where(eq(sachetTypes.id, id)).returning()
      await writeAudit(tx, ctx, {
        action: "sachet_type.update",
        entityType: "sachet_types",
        entityId: id,
        before: auditSnapshot(before),
        after: auditSnapshot(row),
      })
      return row!
    })
  )
}

export function setSachetTypeActive(db: Db, ctx: TenantContext, id: string, active: boolean): Promise<SachetTypeRow> {
  return runAsTenant(db, ctx, "settings.manage", async (tx) => {
    const before = await findVisible(tx, id)
    const [row] = await tx.update(sachetTypes).set({ active }).where(eq(sachetTypes.id, id)).returning()
    await writeAudit(tx, ctx, {
      action: active ? "sachet_type.activate" : "sachet_type.deactivate",
      entityType: "sachet_types",
      entityId: id,
      before: auditSnapshot({ active: before.active }),
      after: auditSnapshot({ active }),
    })
    return row!
  })
}
