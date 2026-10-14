import { createServerFn } from "@tanstack/react-start"
import { and, desc, eq, inArray } from "drizzle-orm"
import { z } from "zod"

import {
  approveGerminationCount,
  approveQualityCheck,
  batchOperations,
  cancelGerminationCount,
  cancelQualityCheck,
  checkNurseryStockReadPermission,
  checkQualityReadPermission,
  closeBatch,
  createGerminationCount,
  createQualityCheck,
  germinationCounts,
  listGerminationCounts,
  listNurseryMovements,
  listNurseryStock,
  listQualityChecks,
  nurseryStock,
  PermissionDeniedError,
  postNurseryStock,
  productionBatches,
  qualityChecks,
  qualityCheckLosses,
  qualityCriteria,
  readPolicies,
  reverseNurseryMovement,
  runAsTenant,
  stockLocations,
  treeSpecies,
  updateQualityCheck,
  type CreateGerminationCountResult,
  type GerminationCountItem,
  type NurseryMovementRow,
  type NurseryStockRow,
  type PostNurseryStockRequest,
  type PostNurseryStockResult,
  type QualityCheckDetail,
} from "@workspace/db"
import {
  can,
  resolveCountMethodPolicy,
  type LossCause,
  type NurseryLineKind,
  type QualityCriteriaSnapshot,
} from "@workspace/domain"

import { action, type ActionResult } from "./action"
import { tenantFn } from "./tenant"

// -----------------------------------------------------------------------------
// DTOs
// -----------------------------------------------------------------------------

export type GerminationCountItemDto = Omit<GerminationCountItem, "createdAt" | "approvedAt"> & {
  createdAt: string
  approvedAt: string | null
  ratePct: number
}

export type GerminationCountsListDto = {
  items: GerminationCountItemDto[]
  germinatedFigure: number | null
  sownSachets: number
}

export type ApproveGerminationCountResultDto = {
  id: string
  batchId: string
  status: "approved"
  approvedBy: string
  approvedAt: string
  estimatedGerminated: number
}

export type ApproveGerminationCountResult = ApproveGerminationCountResultDto

export type QualityLossDetailDto = {
  cause: LossCause
  count: number
}

export type QualityCheckDetailDto = Omit<QualityCheckDetail, "createdAt" | "approvedAt"> & {
  createdAt: string
  approvedAt: string | null
}

export type QualityBatchOptionsDto = {
  batchId: string
  batchNumber: string
  speciesId: string
  speciesName: string
  speciesNameAr: string
  speciesNameFr: string
  status: string
  sownSachets: number
  availableSachets: number
  germinatedFigure: number | null
  criteriaSnapshot: QualityCriteriaSnapshot | null
  policy: {
    method: "full" | "sample"
    samplePct: number | null
  }
  locations: {
    id: string
    name: string
    type: string
  }[]
}

export type NurseryStockRowDto = NurseryStockRow & {
  batchStatus: string
}

export type NurseryMovementRowDto = Omit<NurseryMovementRow, "postedAt" | "createdAt"> & {
  postedAt: string
  createdAt: string
}

export type ReadyStockSpeciesSummaryDto = {
  speciesId: string
  speciesNameAr: string
  speciesNameFr: string
  totalOnHand: number
  totalReserved: number
  totalAvailable: number
}

export type ReadyStockSummaryResultDto = {
  items: ReadyStockSpeciesSummaryDto[]
  grandTotalOnHand: number
  grandTotalAvailable: number
}

export type DraftApprovalQueueItemDto = {
  kind: "germination" | "quality"
  id: string
  batchId: string
  batchNumber: string
  speciesId: string
  speciesNameAr: string
  speciesNameFr: string
  date: string
  method: "full" | "sample"
  samplePct: number | null
  inspected: number
  germinated?: number
  estimatedGerminated?: number
  ratePct?: number
  healthy?: number
  weak?: number
  rejected?: number
  estimatedHealthy?: number
  losses?: QualityLossDetailDto[]
  notes: string | null
  createdAt: string
}

export type GerminationCountRowDto = GerminationCountItemDto
export type QualityCheckRowDto = QualityCheckDetailDto

export type ApprovalQueueResultDto = {
  counts: DraftApprovalQueueItemDto[]
  checks: DraftApprovalQueueItemDto[]
  locations: {
    id: string
    name: string
    type: string
  }[]
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------

function toGerminationCountItemDto(
  item: GerminationCountItem | CreateGerminationCountResult
): GerminationCountItemDto {
  const ratePct =
    item.inspected > 0
      ? Number(((item.germinated / item.inspected) * 100).toFixed(1))
      : 0
  const approvedAt =
    "approvedAt" in item && item.approvedAt ? item.approvedAt.toISOString() : null
  const approvedBy = "approvedBy" in item ? item.approvedBy : null
  return {
    id: item.id,
    batchId: item.batchId,
    countDate: item.countDate,
    method: item.method,
    samplePct: item.samplePct,
    inspected: item.inspected,
    germinated: item.germinated,
    estimatedGerminated: item.estimatedGerminated,
    status: item.status,
    notes: item.notes,
    createdBy: item.createdBy,
    approvedBy,
    approvedAt,
    createdAt: item.createdAt.toISOString(),
    ratePct,
  }
}

function toQualityCheckDetailDto(item: QualityCheckDetail): QualityCheckDetailDto {
  return {
    ...item,
    createdAt: item.createdAt.toISOString(),
    approvedAt: item.approvedAt ? item.approvedAt.toISOString() : null,
  }
}

function toNurseryMovementRowDto(item: NurseryMovementRow): NurseryMovementRowDto {
  return {
    ...item,
    postedAt: item.postedAt.toISOString(),
    createdAt: item.createdAt.toISOString(),
  }
}

// -----------------------------------------------------------------------------
// Options & Batch Metadata
// -----------------------------------------------------------------------------

const getQualityBatchOptionsInput = z.object({
  batchId: z.string().uuid(),
})

export const getQualityBatchOptionsFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getQualityBatchOptionsInput.parse(input))
  .handler(async ({ context, data }): Promise<QualityBatchOptionsDto> => {
    try {
      checkQualityReadPermission(context.tenant)
      return await runAsTenant(context.appDb, context.tenant, null, async (tx) => {
        // 1. Fetch batch row
        const [batch] = await tx
          .select({
            id: productionBatches.id,
            number: productionBatches.number,
            speciesId: productionBatches.speciesId,
            status: productionBatches.status,
            speciesNameAr: treeSpecies.nameAr,
            speciesNameFr: treeSpecies.nameFr,
          })
          .from(productionBatches)
          .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
          .where(
            and(
              eq(productionBatches.tenantId, context.tenant.tenantId),
              eq(productionBatches.id, data.batchId)
            )
          )

        if (!batch) {
          throw new Error("errors.production.notFound")
        }

        // 2. Compute sownSachets
        const sowingOps = await tx
          .select({ sachetsSown: batchOperations.sachetsSown })
          .from(batchOperations)
          .where(
            and(
              eq(batchOperations.tenantId, context.tenant.tenantId),
              eq(batchOperations.batchId, batch.id),
              eq(batchOperations.type, "sowing"),
              eq(batchOperations.status, "posted"),
              eq(batchOperations.resowing, false)
            )
          )

        const sownSachets = sowingOps.reduce((sum, op) => sum + (op.sachetsSown ?? 0), 0)

        // 3. Latest approved germination estimate
        const [latestGerm] = await tx
          .select({ estimatedGerminated: germinationCounts.estimatedGerminated })
          .from(germinationCounts)
          .where(
            and(
              eq(germinationCounts.tenantId, context.tenant.tenantId),
              eq(germinationCounts.batchId, batch.id),
              eq(germinationCounts.status, "approved")
            )
          )
          .orderBy(desc(germinationCounts.countDate), desc(germinationCounts.approvedAt))
          .limit(1)

        const germinatedFigure = latestGerm?.estimatedGerminated ?? null
        const availableSachets = germinatedFigure ?? sownSachets

        // 4. Criteria snapshot
        const [critRow] = await tx
          .select()
          .from(qualityCriteria)
          .where(
            and(
              eq(qualityCriteria.tenantId, context.tenant.tenantId),
              eq(qualityCriteria.speciesId, batch.speciesId)
            )
          )

        const criteriaSnapshot: QualityCriteriaSnapshot | null = critRow
          ? {
              speciesId: critRow.speciesId,
              minAgeDays: critRow.minAgeDays,
              minHeightCm: critRow.minHeightCm != null ? Number(critRow.minHeightCm) : null,
              minStemMm: critRow.minStemMm != null ? Number(critRow.minStemMm) : null,
              rootCriteria: critRow.rootCriteria,
              hardeningDays: critRow.hardeningDays,
            }
          : null

        // 5. Policy
        const policies = await readPolicies(tx)
        const policy = resolveCountMethodPolicy(policies["quality.count_method"])

        // 6. Active locations
        const locRows = await tx
          .select({
            id: stockLocations.id,
            name: stockLocations.name,
            type: stockLocations.type,
          })
          .from(stockLocations)
          .where(
            and(
              eq(stockLocations.tenantId, context.tenant.tenantId),
              eq(stockLocations.active, true)
            )
          )
          .orderBy(stockLocations.name)

        return {
          batchId: batch.id,
          batchNumber: batch.number,
          speciesId: batch.speciesId,
          speciesName: `${batch.speciesNameFr} (${batch.speciesNameAr})`,
          speciesNameAr: batch.speciesNameAr,
          speciesNameFr: batch.speciesNameFr,
          status: batch.status,
          sownSachets,
          availableSachets,
          germinatedFigure,
          criteriaSnapshot,
          policy,
          locations: locRows,
        }
      })
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

// -----------------------------------------------------------------------------
// Germination Server Functions
// -----------------------------------------------------------------------------

const listGerminationCountsInput = z.object({
  batchId: z.string().uuid(),
})

export const listGerminationCountsFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listGerminationCountsInput.parse(input))
  .handler(async ({ context, data }): Promise<GerminationCountsListDto> => {
    try {
      const list = await listGerminationCounts(context.appDb, context.tenant, data.batchId)
      const items = list.map(toGerminationCountItemDto)
      const sownSachets = (list as unknown as { sownSachets?: number }).sownSachets ?? 0

      return {
        items,
        germinatedFigure: list.germinatedFigure,
        sownSachets,
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const createGerminationCountInput = z.object({
  batchId: z.string().uuid(),
  input: z.unknown(),
})

export const createGerminationCountFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => createGerminationCountInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<CreateGerminationCountResult>> =>
      action(async () => {
        return await createGerminationCount(
          context.appDb,
          context.tenant,
          data.batchId,
          data.input
        )
      })
  )

const approveGerminationCountInput = z.object({
  id: z.string().uuid(),
})

export const approveGerminationCountFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => approveGerminationCountInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<ApproveGerminationCountResultDto>> =>
      action(async () => {
        const res = await approveGerminationCount(context.appDb, context.tenant, data.id)
        return {
          id: res.id,
          batchId: res.batchId,
          status: res.status,
          approvedBy: res.approvedBy,
          approvedAt: res.approvedAt.toISOString(),
          estimatedGerminated: res.estimatedGerminated,
        }
      })
  )

const cancelGerminationCountInput = z.object({
  id: z.string().uuid(),
  reason: z.string().min(1).max(200),
})

export const cancelGerminationCountFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => cancelGerminationCountInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string; status: "cancelled" }>> =>
      action(async () => {
        return await cancelGerminationCount(
          context.appDb,
          context.tenant,
          data.id,
          data.reason
        )
      })
  )

// -----------------------------------------------------------------------------
// Quality Checks Server Functions
// -----------------------------------------------------------------------------

const listQualityChecksInput = z.object({
  batchId: z.string().uuid(),
})

export const listQualityChecksFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listQualityChecksInput.parse(input))
  .handler(async ({ context, data }): Promise<QualityCheckDetailDto[]> => {
    try {
      const checks = await listQualityChecks(context.appDb, context.tenant, data.batchId)
      return checks.map(toQualityCheckDetailDto)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const createQualityCheckInput = z.object({
  batchId: z.string().uuid(),
  input: z.unknown(),
})

export const createQualityCheckFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => createQualityCheckInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<QualityCheckDetailDto>> =>
      action(async () => {
        const res = await createQualityCheck(
          context.appDb,
          context.tenant,
          data.batchId,
          data.input
        )
        return toQualityCheckDetailDto(res)
      })
  )

const updateQualityCheckInput = z.object({
  id: z.string().uuid(),
  input: z.unknown(),
})

export const updateQualityCheckFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => updateQualityCheckInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<QualityCheckDetailDto>> =>
      action(async () => {
        const res = await updateQualityCheck(
          context.appDb,
          context.tenant,
          data.id,
          data.input
        )
        return toQualityCheckDetailDto(res)
      })
  )

const approveQualityCheckInput = z.object({
  id: z.string().uuid(),
  split: z.unknown(),
})

export const approveQualityCheckFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => approveQualityCheckInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{
      check: QualityCheckDetailDto
      batchStatus: string
      stockMovementGroupId: string | null
    }>> =>
      action(async () => {
        const res = await approveQualityCheck(
          context.appDb,
          context.tenant,
          data.id,
          data.split
        )
        return {
          check: toQualityCheckDetailDto(res.check),
          batchStatus: res.batchStatus,
          stockMovementGroupId: res.stockMovementGroupId,
        }
      })
  )

const cancelQualityCheckInput = z.object({
  id: z.string().uuid(),
  reason: z.string().min(1).max(200),
})

export const cancelQualityCheckFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => cancelQualityCheckInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string; status: "cancelled" }>> =>
      action(async () => {
        return await cancelQualityCheck(
          context.appDb,
          context.tenant,
          data.id,
          data.reason
        )
      })
  )

// -----------------------------------------------------------------------------
// Approval Queue Server Function (/quality)
// -----------------------------------------------------------------------------

export const listApprovalQueueFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .handler(async ({ context }): Promise<ApprovalQueueResultDto> => {
    return runAsTenant(context.appDb, context.tenant, null, async (tx) => {
      if (
        !can(context.tenant.permissions, "batch.create") &&
        !can(context.tenant.permissions, "quality.approve") &&
        !can(context.tenant.permissions, "care.record") &&
        !can(context.tenant.permissions, "reports.view.agronomy")
      ) {
        throw new PermissionDeniedError("reports.view.agronomy")
      }

      // 1. Query draft germination counts
      const countRows = await tx
        .select({
          id: germinationCounts.id,
          batchId: germinationCounts.batchId,
          batchNumber: productionBatches.number,
          speciesId: productionBatches.speciesId,
          speciesNameAr: treeSpecies.nameAr,
          speciesNameFr: treeSpecies.nameFr,
          date: germinationCounts.countDate,
          method: germinationCounts.method,
          samplePct: germinationCounts.samplePct,
          inspected: germinationCounts.inspected,
          germinated: germinationCounts.germinated,
          estimatedGerminated: germinationCounts.estimatedGerminated,
          notes: germinationCounts.notes,
          createdAt: germinationCounts.createdAt,
        })
        .from(germinationCounts)
        .innerJoin(productionBatches, eq(germinationCounts.batchId, productionBatches.id))
        .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
        .where(
          and(
            eq(germinationCounts.tenantId, context.tenant.tenantId),
            eq(germinationCounts.status, "draft")
          )
        )
        .orderBy(desc(germinationCounts.countDate), desc(germinationCounts.createdAt))

      const draftCounts: DraftApprovalQueueItemDto[] = countRows.map((c) => ({
        kind: "germination",
        id: c.id,
        batchId: c.batchId,
        batchNumber: c.batchNumber,
        speciesId: c.speciesId,
        speciesNameAr: c.speciesNameAr,
        speciesNameFr: c.speciesNameFr,
        date: c.date,
        method: c.method as "full" | "sample",
        samplePct: c.samplePct,
        inspected: c.inspected,
        germinated: c.germinated,
        estimatedGerminated: c.estimatedGerminated ?? 0,
        ratePct: c.inspected > 0 ? Number(((c.germinated / c.inspected) * 100).toFixed(1)) : 0,
        notes: c.notes,
        createdAt: c.createdAt.toISOString(),
      }))

      // 2. Query draft quality checks
      const checkRows = await tx
        .select({
          id: qualityChecks.id,
          batchId: qualityChecks.batchId,
          batchNumber: productionBatches.number,
          speciesId: productionBatches.speciesId,
          speciesNameAr: treeSpecies.nameAr,
          speciesNameFr: treeSpecies.nameFr,
          date: qualityChecks.checkDate,
          method: qualityChecks.method,
          samplePct: qualityChecks.samplePct,
          inspected: qualityChecks.inspected,
          healthy: qualityChecks.healthy,
          weak: qualityChecks.weak,
          rejected: qualityChecks.rejected,
          estimatedHealthy: qualityChecks.estimatedHealthy,
          notes: qualityChecks.notes,
          createdAt: qualityChecks.createdAt,
        })
        .from(qualityChecks)
        .innerJoin(productionBatches, eq(qualityChecks.batchId, productionBatches.id))
        .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
        .where(
          and(
            eq(qualityChecks.tenantId, context.tenant.tenantId),
            eq(qualityChecks.status, "draft")
          )
        )
        .orderBy(desc(qualityChecks.checkDate), desc(qualityChecks.createdAt))

      const checkIds = checkRows.map((c) => c.id)
      const lossesMap = new Map<string, QualityLossDetailDto[]>()
      if (checkIds.length > 0) {
        const lossRows = await tx
          .select({
            checkId: qualityCheckLosses.checkId,
            cause: qualityCheckLosses.cause,
            count: qualityCheckLosses.count,
          })
          .from(qualityCheckLosses)
          .where(
            and(
              eq(qualityCheckLosses.tenantId, context.tenant.tenantId),
              inArray(qualityCheckLosses.checkId, checkIds)
            )
          )
        for (const l of lossRows) {
          const list = lossesMap.get(l.checkId) ?? []
          list.push({ cause: l.cause as LossCause, count: l.count })
          lossesMap.set(l.checkId, list)
        }
      }

      const draftChecks: DraftApprovalQueueItemDto[] = checkRows.map((c) => ({
        kind: "quality",
        id: c.id,
        batchId: c.batchId,
        batchNumber: c.batchNumber,
        speciesId: c.speciesId,
        speciesNameAr: c.speciesNameAr,
        speciesNameFr: c.speciesNameFr,
        date: c.date,
        method: c.method as "full" | "sample",
        samplePct: c.samplePct,
        inspected: c.inspected,
        healthy: c.healthy,
        weak: c.weak,
        rejected: c.rejected,
        estimatedHealthy: c.estimatedHealthy ?? 0,
        losses: lossesMap.get(c.id) ?? [],
        notes: c.notes,
        createdAt: c.createdAt.toISOString(),
      }))

      // 3. Active stock locations (for approving quality checks in the queue)
      const locRows = await tx
        .select({
          id: stockLocations.id,
          name: stockLocations.name,
          type: stockLocations.type,
        })
        .from(stockLocations)
        .where(
          and(
            eq(stockLocations.tenantId, context.tenant.tenantId),
            eq(stockLocations.active, true)
          )
        )
        .orderBy(stockLocations.name)

      return {
        counts: draftCounts,
        checks: draftChecks,
        locations: locRows,
      }
    })
  })

// -----------------------------------------------------------------------------
// Nursery Stock Server Functions (/nursery-stock)
// -----------------------------------------------------------------------------

const listNurseryStockInput = z.object({
  filter: z
    .object({
      speciesId: z.string().uuid().optional(),
      locationId: z.string().uuid().optional(),
      batchId: z.string().uuid().optional(),
    })
    .optional(),
})

export const listNurseryStockFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listNurseryStockInput.parse(input))
  .handler(async ({ context, data }): Promise<NurseryStockRowDto[]> => {
    try {
      return (await listNurseryStock(context.appDb, context.tenant, data.filter)) as unknown as NurseryStockRowDto[]
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const listNurseryMovementsInput = z.object({
  filter: z
    .object({
      batchId: z.string().uuid().optional(),
      locationId: z.string().uuid().optional(),
      type: z.string().optional(),
      fromDate: z.string().optional(),
      toDate: z.string().optional(),
    })
    .optional(),
})

export const listNurseryMovementsFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listNurseryMovementsInput.parse(input))
  .handler(async ({ context, data }): Promise<NurseryMovementRowDto[]> => {
    try {
      const rows = await listNurseryMovements(context.appDb, context.tenant, data.filter)
      return rows.map(toNurseryMovementRowDto)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const postNurseryStockInput = z.union([
  z.object({
    request: z.object({
      kind: z.enum(["transfer", "loss", "adjustment"]),
      idempotencyKey: z.string().min(1).max(100),
      batchId: z.string().uuid(),
      locationId: z.string().uuid(),
      toLocationId: z.string().uuid().nullable().optional(),
      qty: z.number(),
      reason: z.string().nullable().optional(),
    }),
  }),
  z.object({
    kind: z.enum(["transfer", "loss", "adjustment"]).optional(),
    type: z.enum(["transfer", "loss", "adjustment"]).optional(),
    idempotencyKey: z.string().min(1).max(100),
    batchId: z.string().uuid(),
    locationId: z.string().uuid(),
    toLocationId: z.string().uuid().nullable().optional(),
    qty: z.number(),
    reason: z.string().nullable().optional(),
  }),
])

export const postNurseryStockFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => postNurseryStockInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<PostNurseryStockResult>> =>
      action(async () => {
        const req: PostNurseryStockRequest =
          "request" in data
            ? (data.request as PostNurseryStockRequest)
            : {
                kind: ((data.kind ?? data.type ?? "") as NurseryLineKind),
                idempotencyKey: data.idempotencyKey,
                batchId: data.batchId,
                locationId: data.locationId,
                toLocationId: data.toLocationId,
                qty: data.qty,
                reason: data.reason,
              }
        return await postNurseryStock(context.appDb, context.tenant, req)
      })
  )

const reverseNurseryMovementInput = z.object({
  id: z.string().uuid().optional(),
  movementId: z.string().uuid().optional(),
  reason: z.string().min(1).max(200),
})

export const reverseNurseryMovementFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => reverseNurseryMovementInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ groupId: string }>> =>
      action(async () => {
        const movementId = data.id ?? data.movementId ?? ""
        return await reverseNurseryMovement(
          context.appDb,
          context.tenant,
          movementId,
          data.reason
        )
      })
  )

export const getNurseryStockOptionsFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .handler(async ({ context }): Promise<{
    locations: { id: string; name: string }[]
    species: { id: string; nameFr: string; nameAr: string }[]
  }> => {
    try {
      checkNurseryStockReadPermission(context.tenant)
      return await runAsTenant(context.appDb, context.tenant, null, async (tx) => {
        const locRows = await tx
          .select({
            id: stockLocations.id,
            name: stockLocations.name,
          })
          .from(stockLocations)
          .where(
            and(
              eq(stockLocations.tenantId, context.tenant.tenantId),
              eq(stockLocations.active, true)
            )
          )
          .orderBy(stockLocations.name)

        const speciesRows = await tx
          .select({
            id: treeSpecies.id,
            nameFr: treeSpecies.nameFr,
            nameAr: treeSpecies.nameAr,
          })
          .from(treeSpecies)
          .where(
            and(
              eq(treeSpecies.tenantId, context.tenant.tenantId),
              eq(treeSpecies.active, true)
            )
          )
          .orderBy(treeSpecies.nameFr)

        return {
          locations: locRows,
          species: speciesRows,
        }
      })
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

export const getReadyStockSummaryFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .handler(async ({ context }): Promise<ReadyStockSummaryResultDto> => {
    try {
      checkNurseryStockReadPermission(context.tenant)
      return await runAsTenant(context.appDb, context.tenant, null, async (tx) => {
        const rows = await tx
          .select({
            speciesId: productionBatches.speciesId,
            speciesNameAr: treeSpecies.nameAr,
            speciesNameFr: treeSpecies.nameFr,
            onHand: nurseryStock.onHand,
            reserved: nurseryStock.reserved,
          })
          .from(nurseryStock)
          .innerJoin(productionBatches, eq(nurseryStock.batchId, productionBatches.id))
          .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
          .where(eq(nurseryStock.tenantId, context.tenant.tenantId))

        const map = new Map<string, ReadyStockSpeciesSummaryDto>()
        let grandTotalOnHand = 0
        let grandTotalAvailable = 0

        for (const r of rows) {
          let item = map.get(r.speciesId)
          if (!item) {
            item = {
              speciesId: r.speciesId,
              speciesNameAr: r.speciesNameAr,
              speciesNameFr: r.speciesNameFr,
              totalOnHand: 0,
              totalReserved: 0,
              totalAvailable: 0,
            }
            map.set(r.speciesId, item)
          }
          item.totalOnHand += r.onHand
          item.totalReserved += r.reserved
          item.totalAvailable += (r.onHand - r.reserved)
          grandTotalOnHand += r.onHand
          grandTotalAvailable += (r.onHand - r.reserved)
        }

        const items = Array.from(map.values())
          .filter((i) => i.totalOnHand > 0)
          .sort((a, b) => b.totalOnHand - a.totalOnHand)

        return {
          items,
          grandTotalOnHand,
          grandTotalAvailable,
        }
      })
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

// -----------------------------------------------------------------------------
// Batch Close & Stock Query
// -----------------------------------------------------------------------------

const getBatchNurseryStockInput = z.object({
  batchId: z.string().uuid(),
})

export const getBatchNurseryStockFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getBatchNurseryStockInput.parse(input))
  .handler(async ({ context, data }): Promise<NurseryStockRowDto[]> => {
    try {
      return (await listNurseryStock(context.appDb, context.tenant, {
        batchId: data.batchId,
      })) as unknown as NurseryStockRowDto[]
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const closeBatchInput = z.object({
  batchId: z.string().uuid(),
  options: z
    .object({
      force: z.boolean().optional(),
      note: z.string().nullable().optional(),
    })
    .optional(),
})

export const closeBatchFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => closeBatchInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string; status: "closed" }>> =>
      action(async () => {
        return await closeBatch(
          context.appDb,
          context.tenant,
          data.batchId,
          data.options
        )
      })
  )
