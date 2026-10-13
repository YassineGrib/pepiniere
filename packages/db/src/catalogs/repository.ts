import { asc, eq } from "drizzle-orm"
import type { PgColumn, PgTable } from "drizzle-orm/pg-core"

import {
  CATALOGS,
  ConflictError,
  NotFoundError,
  ValidationError,
  isCatalogName,
  normalizeRecord,
  type CatalogName,
  type CatalogSpec,
  type CatalogValues,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  materials,
  priceLists,
  qualityCriteria,
  seedProfiles,
  stockLocations,
  suppliers,
  treatmentProtocols,
  treeSpecies,
  wageRules,
} from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"

/** Drizzle table per catalog; column keys equal the spec field names. */
export const CATALOG_TABLES: Record<CatalogName, PgTable> = {
  materials,
  stock_locations: stockLocations,
  tree_species: treeSpecies,
  seed_profiles: seedProfiles,
  wage_rules: wageRules,
  quality_criteria: qualityCriteria,
  treatment_protocols: treatmentProtocols,
  price_lists: priceLists,
  suppliers,
}

export type CatalogRow = Record<string, unknown> & { id: string; active: boolean }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function column(table: PgTable, name: string): PgColumn {
  return (table as unknown as Record<string, PgColumn>)[name]!
}

function resolve(name: CatalogName): { spec: CatalogSpec; table: PgTable } {
  if (!isCatalogName(name)) throw new NotFoundError("errors.catalog.unknown")
  return { spec: CATALOGS[name], table: CATALOG_TABLES[name] }
}

async function findVisible(tx: Tx, table: PgTable, id: string): Promise<CatalogRow> {
  if (!UUID.test(id)) throw new NotFoundError("errors.catalog.notFound")
  const [row] = await tx.select().from(table).where(eq(column(table, "id"), id))
  if (!row) throw new NotFoundError("errors.catalog.notFound")
  return row as CatalogRow
}

/**
 * Every reference must point at a record of this nursery (RLS hides others). New links may not
 * target inactive records; an existing link to a since-deactivated record may be kept.
 */
async function checkReferences(tx: Tx, spec: CatalogSpec, values: CatalogValues, existing?: CatalogRow) {
  const errors: Record<string, string> = {}
  for (const field of spec.fields) {
    if (field.kind !== "reference" || !field.catalog) continue
    const value = values[field.name]
    if (value === null || value === undefined) continue
    const target = CATALOG_TABLES[field.catalog]
    const [row] = await tx
      .select({ active: column(target, "active") })
      .from(target)
      .where(eq(column(target, "id"), String(value)))
    const keepsExistingLink = existing?.[field.name] === value
    if (!row || (row.active === false && !keepsExistingLink)) errors[field.name] = "errors.field.reference"
  }
  if (Object.keys(errors).length > 0) throw new ValidationError(errors)
}

async function mapConflicts<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write()
  } catch (error) {
    if (isUniqueViolation(error)) throw new ConflictError("errors.catalog.duplicate")
    throw error
  }
}

export async function listCatalog(
  db: Db,
  ctx: TenantContext,
  name: CatalogName,
  opts: { includeInactive?: boolean } = {}
): Promise<CatalogRow[]> {
  const { spec, table } = resolve(name)
  return runAsTenant(db, ctx, spec.readPermission ?? null, async (tx) => {
    const rows = await tx
      .select()
      .from(table)
      .where(opts.includeInactive ? undefined : eq(column(table, "active"), true))
      .orderBy(asc(column(table, spec.labelField)))
    return rows as CatalogRow[]
  })
}

export async function createCatalogRecord(db: Db, ctx: TenantContext, name: CatalogName, input: unknown) {
  const { spec, table } = resolve(name)
  return mapConflicts(() =>
    runAsTenant(db, ctx, spec.writePermission ?? "settings.manage", async (tx) => {
      const values = normalizeRecord(spec, input)
      await checkReferences(tx, spec, values)
      const [row] = await tx
        .insert(table)
        .values({ ...values, tenantId: ctx.tenantId })
        .returning()
      const created = row as CatalogRow
      await writeAudit(tx, ctx, { action: `${name}.create`, entityType: name, entityId: created.id, after: auditSnapshot(created) })
      return created
    })
  )
}

export async function updateCatalogRecord(db: Db, ctx: TenantContext, name: CatalogName, id: string, input: unknown) {
  const { spec, table } = resolve(name)
  return mapConflicts(() =>
    runAsTenant(db, ctx, spec.writePermission ?? "settings.manage", async (tx) => {
      const before = await findVisible(tx, table, id)
      const values = normalizeRecord(spec, input)
      await checkReferences(tx, spec, values, before)
      const [row] = await tx.update(table).set(values).where(eq(column(table, "id"), id)).returning()
      await writeAudit(tx, ctx, {
        action: `${name}.update`,
        entityType: name,
        entityId: id,
        before: auditSnapshot(before),
        after: auditSnapshot(row),
      })
      return row as CatalogRow
    })
  )
}

export async function setCatalogRecordActive(db: Db, ctx: TenantContext, name: CatalogName, id: string, active: boolean) {
  const { spec, table } = resolve(name)
  return runAsTenant(db, ctx, spec.writePermission ?? "settings.manage", async (tx) => {
    const before = await findVisible(tx, table, id)
    const [row] = await tx.update(table).set({ active }).where(eq(column(table, "id"), id)).returning()
    await writeAudit(tx, ctx, {
      action: `${name}.${active ? "activate" : "deactivate"}`,
      entityType: name,
      entityId: id,
      before: { active: before.active },
      after: { active },
    })
    return row as CatalogRow
  })
}
