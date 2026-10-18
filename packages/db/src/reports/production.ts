import { and, asc, desc, eq, gte, inArray, lt, lte, ne, sql } from "drizzle-orm"

import {
  daysBetween,
  rateBp,
  todayInAlgeria,
  type BatchStatus,
  type ReportFilter,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import {
  batchOperations,
  germinationCounts,
  nurseryStock,
  nurseryStockMovements,
  productionBatches,
  qualityChecks,
  treeSpecies,
} from "../schema.ts"
import type { TenantContext } from "../tenant.ts"
import {
  loadLossCauses,
  notReversed,
  toReportTable,
  withReportTx,
  type LossCauseRow,
  type ReportTable,
  type SpeciesRef,
} from "./shared.ts"

export type ProductionBatchRow = SpeciesRef & {
  batchId: string
  batchNumber: string
  status: BatchStatus
  plannedSachets: number
  filledGood: number
  filledDamaged: number
  sown: number
  resown: number
  germinated: number | null
  germinationBp: number | null
  healthy: number
  yieldBp: number | null
  readyIn: number
  onHand: number
  expectedReadyDate: string | null
  lateDays: number | null
}

export type ProductionDayRow = {
  date: string
  filledGood: number
  filledDamaged: number
  sown: number
}

export type ProductionSpeciesRow = SpeciesRef & {
  batches: number
  planned: number
  sown: number
  germinated: number
  healthy: number
  readyIn: number
  germinationBp: number | null
  yieldBp: number | null
}

export type ProductionReport = {
  filter: ReportFilter
  batches: ReportTable<ProductionBatchRow>
  days: ReportTable<ProductionDayRow>
  species: ReportTable<ProductionSpeciesRow>
  statuses: Array<{ status: BatchStatus; count: number }>
  late: ReportTable<ProductionBatchRow>
  lossCauses: LossCauseRow[]
}

type BatchOperationsAgg = {
  batchId: string
  filledGood: number
  filledDamaged: number
  sown: number
  resown: number
}

export async function getProductionReport(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<ProductionReport> {
  return withReportTx(db, ctx, "production", input, async (tx: Tx, filter: ReportFilter) => {
    const today = todayInAlgeria()

    // 1. Batches of the period: batches with a posted filling or sowing whose op_date in period
    const opFilter = [
      eq(batchOperations.tenantId, ctx.tenantId),
      eq(batchOperations.status, "posted"),
      inArray(batchOperations.type, ["filling", "sowing"]),
      gte(batchOperations.opDate, filter.from),
      lte(batchOperations.opDate, filter.to),
    ]
    if (filter.batchId) {
      opFilter.push(eq(batchOperations.batchId, filter.batchId))
    }

    const opSums: BatchOperationsAgg[] = await tx
      .select({
        batchId: batchOperations.batchId,
        filledGood: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'filling' then ${batchOperations.goodSachets} else 0 end), 0)::int`,
        filledDamaged: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'filling' then ${batchOperations.damagedSachets} else 0 end), 0)::int`,
        sown: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'sowing' and ${batchOperations.resowing} = false then ${batchOperations.sachetsSown} else 0 end), 0)::int`,
        resown: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'sowing' and ${batchOperations.resowing} = true then ${batchOperations.sachetsSown} else 0 end), 0)::int`,
      })
      .from(batchOperations)
      .innerJoin(productionBatches, eq(batchOperations.batchId, productionBatches.id))
      .where(
        and(
          ...opFilter,
          filter.speciesId ? eq(productionBatches.speciesId, filter.speciesId) : undefined
        )
      )
      .groupBy(batchOperations.batchId)

    const opSumsMap = new Map(opSums.map((r) => [r.batchId, r]))
    const eligibleBatchIds = Array.from(opSumsMap.keys())

    let batchDbRows: Array<{
      id: string
      number: string
      status: string
      plannedSachets: number
      expectedReadyDate: string | null
      speciesId: string
      speciesNameAr: string
      speciesNameFr: string
    }> = []

    if (eligibleBatchIds.length > 0) {
      batchDbRows = await tx
        .select({
          id: productionBatches.id,
          number: productionBatches.number,
          status: productionBatches.status,
          plannedSachets: productionBatches.plannedSachets,
          expectedReadyDate: productionBatches.expectedReadyDate,
          speciesId: productionBatches.speciesId,
          speciesNameAr: treeSpecies.nameAr,
          speciesNameFr: treeSpecies.nameFr,
        })
        .from(productionBatches)
        .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
        .where(
          and(
            eq(productionBatches.tenantId, ctx.tenantId),
            inArray(productionBatches.id, eligibleBatchIds)
          )
        )
        .orderBy(asc(productionBatches.number))
        .limit(2001)
    }

    // 2. Late batches: expected_ready_date < today and status in (in_production, growing, quality_review)
    const lateConditions = [
      eq(productionBatches.tenantId, ctx.tenantId),
      lt(productionBatches.expectedReadyDate, today),
      inArray(productionBatches.status, ["in_production", "growing", "quality_review"]),
    ]
    if (filter.speciesId) {
      lateConditions.push(eq(productionBatches.speciesId, filter.speciesId))
    }
    if (filter.batchId) {
      lateConditions.push(eq(productionBatches.id, filter.batchId))
    }

    const lateDbRows = await tx
      .select({
        id: productionBatches.id,
        number: productionBatches.number,
        status: productionBatches.status,
        plannedSachets: productionBatches.plannedSachets,
        expectedReadyDate: productionBatches.expectedReadyDate,
        speciesId: productionBatches.speciesId,
        speciesNameAr: treeSpecies.nameAr,
        speciesNameFr: treeSpecies.nameFr,
      })
      .from(productionBatches)
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .where(and(...lateConditions))
      .orderBy(asc(productionBatches.number))
      .limit(2001)

    // Collect all batch IDs for which figures are needed
    const allBatchIds = Array.from(
      new Set([...batchDbRows.map((b) => b.id), ...lateDbRows.map((b) => b.id)])
    )

    // For any late batches not in eligibleBatchIds, load their ops across all time
    const missingOpBatchIds = lateDbRows
      .map((b) => b.id)
      .filter((id) => !opSumsMap.has(id))

    if (missingOpBatchIds.length > 0) {
      const extraOpSums = await tx
        .select({
          batchId: batchOperations.batchId,
          filledGood: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'filling' then ${batchOperations.goodSachets} else 0 end), 0)::int`,
          filledDamaged: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'filling' then ${batchOperations.damagedSachets} else 0 end), 0)::int`,
          sown: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'sowing' and ${batchOperations.resowing} = false then ${batchOperations.sachetsSown} else 0 end), 0)::int`,
          resown: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'sowing' and ${batchOperations.resowing} = true then ${batchOperations.sachetsSown} else 0 end), 0)::int`,
        })
        .from(batchOperations)
        .where(
          and(
            eq(batchOperations.tenantId, ctx.tenantId),
            eq(batchOperations.status, "posted"),
            inArray(batchOperations.type, ["filling", "sowing"]),
            inArray(batchOperations.batchId, missingOpBatchIds)
          )
        )
        .groupBy(batchOperations.batchId)

      for (const op of extraOpSums) {
        opSumsMap.set(op.batchId, op)
      }
    }

    const germinatedMap = new Map<string, number>()
    const healthyMap = new Map<string, number>()
    const readyInMap = new Map<string, number>()
    const onHandMap = new Map<string, number>()

    if (allBatchIds.length > 0) {
      // Latest approved germination count per batch (countDate desc, approvedAt desc, createdAt desc)
      const germCounts = await tx
        .select({
          batchId: germinationCounts.batchId,
          germinated: sql<number>`coalesce(${germinationCounts.estimatedGerminated}, ${germinationCounts.germinated})::int`,
        })
        .from(germinationCounts)
        .where(
          and(
            eq(germinationCounts.tenantId, ctx.tenantId),
            eq(germinationCounts.status, "approved"),
            inArray(germinationCounts.batchId, allBatchIds)
          )
        )
        .orderBy(
          desc(germinationCounts.countDate),
          desc(germinationCounts.approvedAt),
          desc(germinationCounts.createdAt)
        )

      for (const row of germCounts) {
        if (!germinatedMap.has(row.batchId)) {
          germinatedMap.set(row.batchId, row.germinated)
        }
      }

      // Healthy from approved quality checks
      const healthyCounts = await tx
        .select({
          batchId: qualityChecks.batchId,
          healthy: sql<number>`coalesce(sum(coalesce(${qualityChecks.estimatedHealthy}, ${qualityChecks.healthy})), 0)::int`,
        })
        .from(qualityChecks)
        .where(
          and(
            eq(qualityChecks.tenantId, ctx.tenantId),
            eq(qualityChecks.status, "approved"),
            inArray(qualityChecks.batchId, allBatchIds)
          )
        )
        .groupBy(qualityChecks.batchId)

      for (const row of healthyCounts) {
        healthyMap.set(row.batchId, row.healthy)
      }

      // ReadyIn from ready_in nursery stock movements
      const readyInCounts = await tx
        .select({
          batchId: nurseryStockMovements.batchId,
          readyIn: sql<number>`coalesce(sum(${nurseryStockMovements.qty}), 0)::int`,
        })
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, ctx.tenantId),
            eq(nurseryStockMovements.type, "ready_in"),
            notReversed(nurseryStockMovements.id),
            inArray(nurseryStockMovements.batchId, allBatchIds)
          )
        )
        .groupBy(nurseryStockMovements.batchId)

      for (const row of readyInCounts) {
        readyInMap.set(row.batchId, row.readyIn)
      }

      // OnHand from nursery_stock
      const onHandCounts = await tx
        .select({
          batchId: nurseryStock.batchId,
          onHand: sql<number>`coalesce(sum(${nurseryStock.onHand}), 0)::int`,
        })
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, ctx.tenantId),
            inArray(nurseryStock.batchId, allBatchIds)
          )
        )
        .groupBy(nurseryStock.batchId)

      for (const row of onHandCounts) {
        onHandMap.set(row.batchId, row.onHand)
      }
    }

    const buildBatchRow = (b: {
      id: string
      number: string
      status: string
      plannedSachets: number
      expectedReadyDate: string | null
      speciesId: string
      speciesNameAr: string
      speciesNameFr: string
    }): ProductionBatchRow => {
      const op = opSumsMap.get(b.id)
      const filledGood = op?.filledGood ?? 0
      const filledDamaged = op?.filledDamaged ?? 0
      const sown = op?.sown ?? 0
      const resown = op?.resown ?? 0
      const germinated = germinatedMap.get(b.id) ?? null
      const germinationBp =
        germinated !== null && sown > 0 ? rateBp(germinated, sown) : null
      const healthy = healthyMap.get(b.id) ?? 0
      const yieldBp = sown > 0 ? rateBp(healthy, sown) : null
      const readyIn = readyInMap.get(b.id) ?? 0
      const onHand = onHandMap.get(b.id) ?? 0

      const isLate =
        b.expectedReadyDate !== null &&
        b.expectedReadyDate < today &&
        (b.status === "in_production" ||
          b.status === "growing" ||
          b.status === "quality_review")
      const lateDays =
        isLate && b.expectedReadyDate !== null
          ? daysBetween(b.expectedReadyDate, today)
          : null

      return {
        speciesId: b.speciesId,
        speciesNameAr: b.speciesNameAr,
        speciesNameFr: b.speciesNameFr,
        batchId: b.id,
        batchNumber: b.number,
        status: b.status as BatchStatus,
        plannedSachets: b.plannedSachets,
        filledGood,
        filledDamaged,
        sown,
        resown,
        germinated,
        germinationBp,
        healthy,
        yieldBp,
        readyIn,
        onHand,
        expectedReadyDate: b.expectedReadyDate,
        lateDays,
      }
    }

    const batchesList = batchDbRows.map(buildBatchRow)
    const batchesTable = toReportTable(batchesList)

    const lateBatchesList = lateDbRows.map(buildBatchRow)
    const lateTable = toReportTable(lateBatchesList)

    // 3. Days: sachets filled and sown per day in period
    const dayConditions = [
      eq(batchOperations.tenantId, ctx.tenantId),
      eq(batchOperations.status, "posted"),
      inArray(batchOperations.type, ["filling", "sowing"]),
      gte(batchOperations.opDate, filter.from),
      lte(batchOperations.opDate, filter.to),
    ]
    if (filter.batchId) {
      dayConditions.push(eq(batchOperations.batchId, filter.batchId))
    }

    const dayRows = await tx
      .select({
        date: batchOperations.opDate,
        filledGood: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'filling' then ${batchOperations.goodSachets} else 0 end), 0)::int`,
        filledDamaged: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'filling' then ${batchOperations.damagedSachets} else 0 end), 0)::int`,
        sown: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'sowing' then ${batchOperations.sachetsSown} else 0 end), 0)::int`,
      })
      .from(batchOperations)
      .innerJoin(productionBatches, eq(batchOperations.batchId, productionBatches.id))
      .where(
        and(
          ...dayConditions,
          filter.speciesId ? eq(productionBatches.speciesId, filter.speciesId) : undefined
        )
      )
      .groupBy(batchOperations.opDate)
      .orderBy(asc(batchOperations.opDate))
      .limit(2001)

    const daysTable = toReportTable(dayRows)

    // 4. Species: aggregated from the period's batches
    const speciesMap = new Map<string, ProductionSpeciesRow>()
    for (const b of batchesTable.rows) {
      let item = speciesMap.get(b.speciesId)
      if (!item) {
        item = {
          speciesId: b.speciesId,
          speciesNameAr: b.speciesNameAr,
          speciesNameFr: b.speciesNameFr,
          batches: 0,
          planned: 0,
          sown: 0,
          germinated: 0,
          healthy: 0,
          readyIn: 0,
          germinationBp: null,
          yieldBp: null,
        }
        speciesMap.set(b.speciesId, item)
      }
      item.batches += 1
      item.planned += b.plannedSachets
      item.sown += b.sown
      item.germinated += b.germinated ?? 0
      item.healthy += b.healthy
      item.readyIn += b.readyIn
    }

    for (const item of speciesMap.values()) {
      item.germinationBp = item.sown > 0 ? rateBp(item.germinated, item.sown) : null
      item.yieldBp = item.sown > 0 ? rateBp(item.healthy, item.sown) : null
    }

    const speciesList = Array.from(speciesMap.values()).sort((a, b) =>
      a.speciesNameFr.localeCompare(b.speciesNameFr)
    )
    const speciesTable = toReportTable(speciesList)

    // 5. Statuses: counts of all non-cancelled batches (not period-bound)
    const statusConditions = [
      eq(productionBatches.tenantId, ctx.tenantId),
      ne(productionBatches.status, "cancelled"),
    ]
    if (filter.speciesId) {
      statusConditions.push(eq(productionBatches.speciesId, filter.speciesId))
    }
    if (filter.batchId) {
      statusConditions.push(eq(productionBatches.id, filter.batchId))
    }

    const statusRows = await tx
      .select({
        status: productionBatches.status,
        count: sql<number>`count(*)::int`,
      })
      .from(productionBatches)
      .where(and(...statusConditions))
      .groupBy(productionBatches.status)
      .orderBy(asc(productionBatches.status))

    // 6. Loss causes from shared helper
    const lossCauses = await loadLossCauses(tx, ctx, filter)

    return {
      batches: batchesTable,
      days: daysTable,
      species: speciesTable,
      statuses: statusRows.map((s) => ({
        status: s.status as BatchStatus,
        count: s.count,
      })),
      late: lateTable,
      lossCauses,
    }
  })
}
