import { and, eq, gte, lte, sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"

import {
  can,
  normalizeReportFilter,
  REPORT_ROW_LIMIT,
  todayInAlgeria,
  type Permission,
  type ReportFilter,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import {
  nurseryStockMovements,
  productionBatches,
  qualityCheckLosses,
  qualityChecks,
} from "../schema.ts"
import {
  PermissionDeniedError,
  runAsTenant,
  type TenantContext,
} from "../tenant.ts"

export { canViewWagesMoney } from "../wages/shared.ts"
export { canViewCosts } from "../costing/shared.ts"
export { canSeeMargin } from "../sales/shared.ts"

export type ReportGroup =
  | "production"
  | "workers"
  | "stock"
  | "finance"
  | "sales"
  | "agronomy"

export type ReportTable<T> = { rows: T[]; truncated: boolean }

const FIRST_KEY: Record<ReportGroup, Permission> = {
  production: "reports.view.production",
  workers: "wages.view",
  stock: "reports.view.stock",
  finance: "reports.view.finance",
  sales: "reports.view.sales",
  agronomy: "reports.view.agronomy",
}

export function canReadReport(ctx: TenantContext, group: ReportGroup): boolean {
  switch (group) {
    case "production":
      return can(ctx.permissions, "reports.view.production")
    case "workers":
      return (
        can(ctx.permissions, "wages.view") ||
        can(ctx.permissions, "wages.record")
      )
    case "stock":
      return can(ctx.permissions, "reports.view.stock")
    case "finance":
      return can(ctx.permissions, "reports.view.finance")
    case "sales":
      return (
        can(ctx.permissions, "reports.view.sales") ||
        can(ctx.permissions, "reports.view.finance")
      )
    case "agronomy":
      return can(ctx.permissions, "reports.view.agronomy")
  }
}

export function assertReportAccess(ctx: TenantContext, group: ReportGroup): void {
  if (!canReadReport(ctx, group)) {
    throw new PermissionDeniedError(FIRST_KEY[group])
  }
}

export function toReportTable<T>(rows: T[]): ReportTable<T> {
  if (rows.length > REPORT_ROW_LIMIT) {
    return {
      rows: rows.slice(0, REPORT_ROW_LIMIT),
      truncated: true,
    }
  }
  return {
    rows: [...rows],
    truncated: false,
  }
}

export function algeriaDate(column: SQL | AnyPgColumn): SQL<string> {
  return sql<string>`(${column} at time zone 'Africa/Algiers')::date`
}

export async function withReportTx<T>(
  db: Db,
  ctx: TenantContext,
  group: ReportGroup,
  input: unknown,
  fn: (tx: Tx, filter: ReportFilter) => Promise<T>
): Promise<T & { filter: ReportFilter }> {
  assertReportAccess(ctx, group)
  const filter = normalizeReportFilter(input, todayInAlgeria())
  return runAsTenant(db, ctx, null, async (tx) => {
    const result = await fn(tx, filter)
    return { ...result, filter }
  })
}

/** `not exists` a reversal row (`reverses_id = id`) for a nursery stock movement id column. */
export function notReversed(movementId: SQL | AnyPgColumn): SQL {
  return sql`not exists (select 1 from nursery_stock_movements r where r.reverses_id = ${movementId})`
}

export type SpeciesRef = {
  speciesId: string
  speciesNameAr: string
  speciesNameFr: string
}

export const LOSS_CAUSES = [
  "disease",
  "drought",
  "pests",
  "damage",
  "other",
] as const

export type LossCause = (typeof LOSS_CAUSES)[number]

export type LossCauseRow = {
  cause: LossCause
  source: "quality" | "nursery" | "return"
  qty: number
}

function isLossCause(value: unknown): value is LossCause {
  return (
    typeof value === "string" &&
    (LOSS_CAUSES as readonly string[]).includes(value as LossCause)
  )
}

export async function loadLossCauses(
  tx: Tx,
  ctx: TenantContext,
  filter: ReportFilter
): Promise<LossCauseRow[]> {
  // Query 1: quality_check_losses of approved checks with check_date in period (source quality)
  const qualityConditions = [
    eq(qualityChecks.tenantId, ctx.tenantId),
    eq(qualityChecks.status, "approved"),
    gte(qualityChecks.checkDate, filter.from),
    lte(qualityChecks.checkDate, filter.to),
  ]
  if (filter.speciesId) {
    qualityConditions.push(eq(productionBatches.speciesId, filter.speciesId))
  }
  if (filter.batchId) {
    qualityConditions.push(eq(qualityChecks.batchId, filter.batchId))
  }

  const qualityLosses = await tx
    .select({
      cause: qualityCheckLosses.cause,
      count: sql<number>`coalesce(sum(${qualityCheckLosses.count}), 0)::int`,
    })
    .from(qualityCheckLosses)
    .innerJoin(qualityChecks, eq(qualityCheckLosses.checkId, qualityChecks.id))
    .innerJoin(productionBatches, eq(qualityChecks.batchId, productionBatches.id))
    .where(and(...qualityConditions))
    .groupBy(qualityCheckLosses.cause)

  // Query 2: nursery loss movements posted in period. A reversed loss is not a loss, and the
  // batch-closing write-off (reason "closing", ref_type "batch") clears the remaining balance of a
  // closed batch: it is not a loss cause and is excluded from the production/agronomy causes.
  const nurseryConditions = [
    eq(nurseryStockMovements.tenantId, ctx.tenantId),
    eq(nurseryStockMovements.type, "loss"),
    notReversed(nurseryStockMovements.id),
    sql`not (${nurseryStockMovements.refType} is not distinct from 'batch' and ${nurseryStockMovements.reason} is not distinct from 'closing')`,
    gte(algeriaDate(nurseryStockMovements.postedAt), filter.from),
    lte(algeriaDate(nurseryStockMovements.postedAt), filter.to),
  ]
  if (filter.speciesId) {
    nurseryConditions.push(eq(productionBatches.speciesId, filter.speciesId))
  }
  if (filter.batchId) {
    nurseryConditions.push(eq(nurseryStockMovements.batchId, filter.batchId))
  }

  const nurseryLosses = await tx
    .select({
      reason: nurseryStockMovements.reason,
      qty: sql<number>`coalesce(sum(abs(${nurseryStockMovements.qty})), 0)::int`,
    })
    .from(nurseryStockMovements)
    .innerJoin(productionBatches, eq(nurseryStockMovements.batchId, productionBatches.id))
    .where(and(...nurseryConditions))
    .groupBy(nurseryStockMovements.reason)

  const map = new Map<string, LossCauseRow>()

  const addRow = (
    source: "quality" | "nursery" | "return",
    cause: LossCause,
    qty: number
  ) => {
    if (qty <= 0) return
    const key = `${source}:${cause}`
    const existing = map.get(key)
    if (existing) {
      existing.qty += qty
    } else {
      map.set(key, { source, cause, qty })
    }
  }

  for (const q of qualityLosses) {
    const cause = isLossCause(q.cause) ? q.cause : "other"
    addRow("quality", cause, Number(q.count))
  }

  for (const n of nurseryLosses) {
    let source: "nursery" | "return" = "nursery"
    let causeRaw = n.reason ?? ""
    if (causeRaw.startsWith("return:")) {
      source = "return"
      causeRaw = causeRaw.slice(7)
    }
    const cause = isLossCause(causeRaw) ? causeRaw : "other"
    addRow(source, cause, Number(n.qty))
  }

  const rows = Array.from(map.values())
  rows.sort((a, b) => {
    if (b.qty !== a.qty) return b.qty - a.qty
    if (a.source !== b.source) return a.source.localeCompare(b.source)
    return a.cause.localeCompare(b.cause)
  })

  return rows
}
