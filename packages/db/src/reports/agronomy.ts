import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm"

import {
  rateBp,
  REPORT_ROW_LIMIT,
  todayInAlgeria,
  type ReportFilter,
} from "@workspace/domain"

import type { Db } from "../client.ts"
import {
  batchOperations,
  careSchedules,
  germinationCounts,
  nurseryStock,
  productionBatches,
  qualityChecks,
  stockLocations,
  treeSpecies,
} from "../schema.ts"
import type { TenantContext } from "../tenant.ts"
import {
  algeriaDate,
  loadLossCauses,
  toReportTable,
  withReportTx,
  type LossCauseRow,
  type ReportTable,
  type SpeciesRef,
} from "./shared.ts"

export type CareType =
  | "irrigation"
  | "fertilization"
  | "treatment"
  | "weeding"
  | "root_pruning"

const CARE_TYPES: readonly CareType[] = [
  "irrigation",
  "fertilization",
  "treatment",
  "weeding",
  "root_pruning",
] as const

function isCareType(value: unknown): value is CareType {
  return (
    typeof value === "string" &&
    (CARE_TYPES as readonly string[]).includes(value as CareType)
  )
}

export type AgronomyReport = {
  filter: ReportFilter
  germination: ReportTable<
    SpeciesRef & {
      batchId: string
      batchNumber: string
      sown: number
      germinated: number | null
      germinationBp: number | null
      healthy: number
      yieldBp: number | null
      lossBp: number | null
    }
  >
  care: ReportTable<{
    type: CareType
    done: number
    skipped: number
    late: number
    upcoming: number
    completionBp: number | null
  }>
  losses: LossCauseRow[]
  readyAndExpected: ReportTable<
    SpeciesRef & {
      onHand: number
      reserved: number
      available: number
      expected: number
      expectedBatches: number
    }
  >
}

export async function getAgronomyReport(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<AgronomyReport> {
  return withReportTx(db, ctx, "agronomy", input, async (tx, filter) => {
    // -------------------------------------------------------------------------
    // 1. Germination & Loss Rates per Batch
    // -------------------------------------------------------------------------
    // Batches with initial sowing opDate <= filter.to and (closed_at is null or algeriaDate(closed_at) >= filter.from)
    // status not in (draft, planned, cancelled), ordered by number, <= 2000
    const initialSowings = tx
      .select({
        batchId: batchOperations.batchId,
      })
      .from(batchOperations)
      .where(
        and(
          eq(batchOperations.tenantId, ctx.tenantId),
          eq(batchOperations.type, "sowing"),
          eq(batchOperations.resowing, false),
          eq(batchOperations.status, "posted"),
          lte(batchOperations.opDate, filter.to)
        )
      )
      .groupBy(batchOperations.batchId)
      .as("initial_sowings")

    const batchConditions = [
      eq(productionBatches.tenantId, ctx.tenantId),
      sql`${productionBatches.status} not in ('draft', 'planned', 'cancelled')`,
      sql`(${productionBatches.closedAt} is null or ${algeriaDate(productionBatches.closedAt)} >= ${filter.from})`,
    ]
    if (filter.speciesId) {
      batchConditions.push(eq(productionBatches.speciesId, filter.speciesId))
    }
    if (filter.batchId) {
      batchConditions.push(eq(productionBatches.id, filter.batchId))
    }

    const batchList = await tx
      .select({
        id: productionBatches.id,
        number: productionBatches.number,
        speciesId: productionBatches.speciesId,
        speciesNameFr: treeSpecies.nameFr,
        speciesNameAr: treeSpecies.nameAr,
      })
      .from(productionBatches)
      .innerJoin(initialSowings, eq(productionBatches.id, initialSowings.batchId))
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .where(and(...batchConditions))
      .orderBy(asc(productionBatches.number))
      .limit(REPORT_ROW_LIMIT + 1)

    const eligibleBatchIds = batchList.map((b) => b.id)

    let germinationRows: AgronomyReport["germination"]["rows"] = []

    if (eligibleBatchIds.length > 0) {
      // Sum of sown sachets per batch (non-resowing, posted)
      const sowingSums = await tx
        .select({
          batchId: batchOperations.batchId,
          totalSown: sql<number>`coalesce(sum(${batchOperations.sachetsSown}), 0)::int`,
        })
        .from(batchOperations)
        .where(
          and(
            eq(batchOperations.tenantId, ctx.tenantId),
            eq(batchOperations.type, "sowing"),
            eq(batchOperations.resowing, false),
            eq(batchOperations.status, "posted"),
            inArray(batchOperations.batchId, eligibleBatchIds)
          )
        )
        .groupBy(batchOperations.batchId)

      const sownMap = new Map(sowingSums.map((s) => [s.batchId, s.totalSown]))

      // Approved germination counts (latest per batch: count_date desc, approved_at desc, created_at desc)
      const approvedGermCounts = await tx
        .select({
          batchId: germinationCounts.batchId,
          countDate: germinationCounts.countDate,
          approvedAt: germinationCounts.approvedAt,
          createdAt: germinationCounts.createdAt,
          id: germinationCounts.id,
          germinated: germinationCounts.germinated,
          estimatedGerminated: germinationCounts.estimatedGerminated,
        })
        .from(germinationCounts)
        .where(
          and(
            eq(germinationCounts.tenantId, ctx.tenantId),
            eq(germinationCounts.status, "approved"),
            inArray(germinationCounts.batchId, eligibleBatchIds)
          )
        )
        .orderBy(
          desc(germinationCounts.countDate),
          desc(germinationCounts.approvedAt),
          desc(germinationCounts.createdAt)
        )

      const latestGermMap = new Map<string, number>()
      for (const gc of approvedGermCounts) {
        if (!latestGermMap.has(gc.batchId)) {
          const germVal = gc.estimatedGerminated ?? gc.germinated
          latestGermMap.set(gc.batchId, germVal)
        }
      }

      // Sum of healthy seedlings from approved quality checks
      const qualityRows = await tx
        .select({
          batchId: qualityChecks.batchId,
          healthySum: sql<number>`coalesce(sum(coalesce(${qualityChecks.estimatedHealthy}, ${qualityChecks.healthy})), 0)::int`,
        })
        .from(qualityChecks)
        .where(
          and(
            eq(qualityChecks.tenantId, ctx.tenantId),
            eq(qualityChecks.status, "approved"),
            inArray(qualityChecks.batchId, eligibleBatchIds)
          )
        )
        .groupBy(qualityChecks.batchId)

      const healthyMap = new Map(qualityRows.map((q) => [q.batchId, q.healthySum]))

      germinationRows = batchList.map((b) => {
        const sown = sownMap.get(b.id) ?? 0
        const germinated = latestGermMap.has(b.id)
          ? (latestGermMap.get(b.id) ?? null)
          : null
        const germinationBp =
          germinated !== null ? rateBp(germinated, sown) : null

        const healthy = healthyMap.get(b.id) ?? 0
        const yieldBp = rateBp(healthy, sown)
        const lossBp = healthy > 0 ? rateBp(sown - healthy, sown) : null

        return {
          speciesId: b.speciesId,
          speciesNameFr: b.speciesNameFr,
          speciesNameAr: b.speciesNameAr,
          batchId: b.id,
          batchNumber: b.number,
          sown,
          germinated,
          germinationBp,
          healthy,
          yieldBp,
          lossBp,
        }
      })
    }

    // -------------------------------------------------------------------------
    // 2. Care Done vs Late
    // -------------------------------------------------------------------------
    const effectiveDateSql = sql<string>`coalesce(${careSchedules.postponedTo}, ${careSchedules.dueDate})`
    const careConditions = [
      eq(careSchedules.tenantId, ctx.tenantId),
      gte(effectiveDateSql, filter.from),
      lte(effectiveDateSql, filter.to),
    ]
    if (filter.batchId) {
      careConditions.push(eq(careSchedules.batchId, filter.batchId))
    }
    if (filter.speciesId) {
      careConditions.push(eq(productionBatches.speciesId, filter.speciesId))
    }

    const careScheduleRows = await tx
      .select({
        id: careSchedules.id,
        type: careSchedules.type,
        status: careSchedules.status,
        effectiveDate: effectiveDateSql,
      })
      .from(careSchedules)
      .innerJoin(productionBatches, eq(careSchedules.batchId, productionBatches.id))
      .where(and(...careConditions))

    type CareAcc = {
      type: CareType
      done: number
      skipped: number
      late: number
      upcoming: number
    }
    const careMap = new Map<CareType, CareAcc>()
    const today = todayInAlgeria()

    for (const sc of careScheduleRows) {
      if (!isCareType(sc.type)) continue
      const existing = careMap.get(sc.type) ?? {
        type: sc.type,
        done: 0,
        skipped: 0,
        late: 0,
        upcoming: 0,
      }

      if (sc.status === "done") {
        existing.done += 1
      } else if (sc.status === "skipped") {
        existing.skipped += 1
      } else if (sc.status === "due" || sc.status === "postponed") {
        if (sc.effectiveDate < today) {
          existing.late += 1
        } else {
          existing.upcoming += 1
        }
      }
      careMap.set(sc.type, existing)
    }

    const careList: AgronomyReport["care"]["rows"] = []
    for (const cType of CARE_TYPES) {
      const acc = careMap.get(cType)
      if (!acc) continue
      const totalEvaluated = acc.done + acc.late
      const completionBp = totalEvaluated > 0 ? rateBp(acc.done, totalEvaluated) : null
      careList.push({
        type: acc.type,
        done: acc.done,
        skipped: acc.skipped,
        late: acc.late,
        upcoming: acc.upcoming,
        completionBp,
      })
    }

    // -------------------------------------------------------------------------
    // 3. Losses
    // -------------------------------------------------------------------------
    const losses = await loadLossCauses(tx, ctx, filter)

    // -------------------------------------------------------------------------
    // 4. Ready and Expected Seedlings
    // -------------------------------------------------------------------------
    // Ready: nursery_stock per species, available = Σ max(0, on_hand − reserved)
    // over active non-quarantine locations
    const stockConditions = [
      eq(nurseryStock.tenantId, ctx.tenantId),
    ]
    if (filter.speciesId) {
      stockConditions.push(eq(productionBatches.speciesId, filter.speciesId))
    }
    if (filter.batchId) {
      stockConditions.push(eq(nurseryStock.batchId, filter.batchId))
    }

    const stockRows = await tx
      .select({
        speciesId: productionBatches.speciesId,
        speciesNameFr: treeSpecies.nameFr,
        speciesNameAr: treeSpecies.nameAr,
        onHand: nurseryStock.onHand,
        reserved: nurseryStock.reserved,
        locationType: stockLocations.type,
        locationActive: stockLocations.active,
      })
      .from(nurseryStock)
      .innerJoin(productionBatches, eq(nurseryStock.batchId, productionBatches.id))
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .innerJoin(stockLocations, eq(nurseryStock.locationId, stockLocations.id))
      .where(and(...stockConditions))

    type ReadyExpectedAcc = SpeciesRef & {
      onHand: number
      reserved: number
      available: number
      expected: number
      expectedBatches: number
    }
    const speciesMap = new Map<string, ReadyExpectedAcc>()

    for (const r of stockRows) {
      const existing = speciesMap.get(r.speciesId) ?? {
        speciesId: r.speciesId,
        speciesNameFr: r.speciesNameFr,
        speciesNameAr: r.speciesNameAr,
        onHand: 0,
        reserved: 0,
        available: 0,
        expected: 0,
        expectedBatches: 0,
      }
      existing.onHand += r.onHand
      existing.reserved += r.reserved
      if (r.locationActive && r.locationType !== "quarantine") {
        existing.available += Math.max(0, r.onHand - r.reserved)
      }
      speciesMap.set(r.speciesId, existing)
    }

    // Expected: batches in {in_production, growing, quality_review} with expected_ready_date in period
    const expectedConditions = [
      eq(productionBatches.tenantId, ctx.tenantId),
      sql`${productionBatches.status} in ('in_production', 'growing', 'quality_review')`,
      gte(productionBatches.expectedReadyDate, filter.from),
      lte(productionBatches.expectedReadyDate, filter.to),
    ]
    if (filter.speciesId) {
      expectedConditions.push(eq(productionBatches.speciesId, filter.speciesId))
    }
    if (filter.batchId) {
      expectedConditions.push(eq(productionBatches.id, filter.batchId))
    }

    const expectedBatchRows = await tx
      .select({
        batchId: productionBatches.id,
        speciesId: productionBatches.speciesId,
        speciesNameFr: treeSpecies.nameFr,
        speciesNameAr: treeSpecies.nameAr,
      })
      .from(productionBatches)
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .where(and(...expectedConditions))

    const expBatchIds = expectedBatchRows.map((b) => b.batchId)
    const expSownRows =
      expBatchIds.length > 0
        ? await tx
            .select({
              batchId: batchOperations.batchId,
              sown: sql<number>`coalesce(sum(${batchOperations.sachetsSown}), 0)::int`,
            })
            .from(batchOperations)
            .where(
              and(
                eq(batchOperations.tenantId, ctx.tenantId),
                eq(batchOperations.type, "sowing"),
                eq(batchOperations.resowing, false),
                eq(batchOperations.status, "posted"),
                inArray(batchOperations.batchId, expBatchIds)
              )
            )
            .groupBy(batchOperations.batchId)
        : []

    const expSownMap = new Map(expSownRows.map((r) => [r.batchId, r.sown]))

    for (const eb of expectedBatchRows) {
      const existing = speciesMap.get(eb.speciesId) ?? {
        speciesId: eb.speciesId,
        speciesNameFr: eb.speciesNameFr,
        speciesNameAr: eb.speciesNameAr,
        onHand: 0,
        reserved: 0,
        available: 0,
        expected: 0,
        expectedBatches: 0,
      }
      existing.expected += expSownMap.get(eb.batchId) ?? 0
      existing.expectedBatches += 1
      speciesMap.set(eb.speciesId, existing)
    }

    const readyAndExpectedList = Array.from(speciesMap.values())
      .filter((sp) => sp.onHand > 0 || sp.expectedBatches > 0)
      .sort((a, b) => a.speciesNameFr.localeCompare(b.speciesNameFr))

    return {
      germination: toReportTable(germinationRows),
      care: toReportTable(careList),
      losses,
      readyAndExpected: toReportTable(readyAndExpectedList),
    }
  })
}
