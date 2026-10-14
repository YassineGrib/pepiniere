import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm"

import {
  can,
  estimateHealthy,
  normalizeQualityCheck,
  splitReady,
  type LossCause,
  type QualityCriteriaSnapshot,
  type ReadySplitLine,
  canBatchTransition,
  type BatchStatus,
  NotFoundError,
  ValidationError,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  batchOperations,
  germinationCounts,
  nurseryStock,
  nurseryStockMovements,
  productionBatches,
  qualityChecks,
  qualityCheckLosses,
  qualityCriteria,
  stockLocations,
} from "../schema.ts"
import { auditSnapshot } from "../settings/audit-snapshot.ts"
import { readPolicies } from "../settings/policies.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import { withTx } from "../care/schedules.ts"
import {
  QualityBatchNotGrowingError,
  QualityNotDraftError,
  QualityNotFoundError,
  checkQualityReadPermission,
} from "./germination.ts"

export class QualityHealthyExceedsAvailableError extends ValidationError {
  readonly fieldErrors: Record<string, string> = {
    healthy: "errors.quality.healthyExceedsAvailable",
  }
  constructor() {
    super({ healthy: "errors.quality.healthyExceedsAvailable" })
  }
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type QualityLossDetail = {
  cause: LossCause
  count: number
}

export type QualityCheckDetail = {
  id: string
  batchId: string
  checkDate: string
  method: "full" | "sample"
  samplePct: number | null
  inspected: number
  healthy: number
  weak: number
  rejected: number
  estimatedHealthy: number
  criteriaSnapshot: QualityCriteriaSnapshot | null
  criteriaChecklist: Record<string, boolean>
  losses: QualityLossDetail[]
  status: "draft" | "approved" | "cancelled"
  approvedBy: string | null
  approvedAt: Date | null
  cancelReason: string | null
  notes: string | null
  createdAt: Date
  createdBy: string | null
}

export type QualityAvailability = {
  sownSachets: number
  germinatedFigure: number | null
  alreadyReady: number
  availableSachets: number
}

async function getAvailableSachetsForBatch(
  tx: Tx,
  tenantId: string,
  batchId: string,
  excludeCheckId?: string
): Promise<QualityAvailability> {
  const sowingOps = await tx
    .select({ sachetsSown: batchOperations.sachetsSown })
    .from(batchOperations)
    .where(
      and(
        eq(batchOperations.tenantId, tenantId),
        eq(batchOperations.batchId, batchId),
        eq(batchOperations.type, "sowing"),
        eq(batchOperations.status, "posted"),
        eq(batchOperations.resowing, false)
      )
    )

  const sownSachets = sowingOps.reduce((sum, op) => sum + (op.sachetsSown ?? 0), 0)

  const [latestApprovedGerm] = await tx
    .select({ estimatedGerminated: germinationCounts.estimatedGerminated })
    .from(germinationCounts)
    .where(
      and(
        eq(germinationCounts.tenantId, tenantId),
        eq(germinationCounts.batchId, batchId),
        eq(germinationCounts.status, "approved")
      )
    )
    .orderBy(
      desc(germinationCounts.countDate),
      desc(germinationCounts.approvedAt),
      desc(germinationCounts.createdAt)
    )
    .limit(1)

  const germinatedFigure =
    latestApprovedGerm &&
    latestApprovedGerm.estimatedGerminated !== null &&
    latestApprovedGerm.estimatedGerminated !== undefined
      ? latestApprovedGerm.estimatedGerminated
      : null

  const baseSachets = germinatedFigure ?? sownSachets

  const checkConditions = [
    eq(qualityChecks.tenantId, tenantId),
    eq(qualityChecks.batchId, batchId),
    eq(qualityChecks.status, "approved"),
  ]
  if (excludeCheckId) {
    checkConditions.push(ne(qualityChecks.id, excludeCheckId))
  }

  const approvedChecks = await tx
    .select({ estimatedHealthy: qualityChecks.estimatedHealthy })
    .from(qualityChecks)
    .where(and(...checkConditions))

  const alreadyReady = approvedChecks.reduce(
    (sum, c) => sum + (c.estimatedHealthy ?? 0),
    0
  )

  const available = baseSachets - alreadyReady
  const availableSachets = Math.max(0, available)

  return {
    sownSachets,
    germinatedFigure,
    alreadyReady,
    availableSachets,
  }
}

async function getSpeciesCriteriaSnapshot(
  tx: Tx,
  tenantId: string,
  speciesId: string
): Promise<QualityCriteriaSnapshot | null> {
  const [criteriaRow] = await tx
    .select()
    .from(qualityCriteria)
    .where(
      and(
        eq(qualityCriteria.tenantId, tenantId),
        eq(qualityCriteria.speciesId, speciesId)
      )
    )

  if (!criteriaRow) return null

  return {
    speciesId: criteriaRow.speciesId,
    minAgeDays: criteriaRow.minAgeDays,
    minHeightCm: criteriaRow.minHeightCm != null ? Number(criteriaRow.minHeightCm) : null,
    minStemMm: criteriaRow.minStemMm != null ? Number(criteriaRow.minStemMm) : null,
    rootCriteria: criteriaRow.rootCriteria,
    hardeningDays: criteriaRow.hardeningDays,
  }
}

export async function createQualityCheck(
  db: Db | Tx,
  ctx: TenantContext,
  batchId: string,
  input: unknown
): Promise<QualityCheckDetail> {
  if (
    !can(ctx.permissions, "care.record") &&
    !can(ctx.permissions, "quality.approve")
  ) {
    throw new PermissionDeniedError("care.record")
  }

  if (!UUID_REGEX.test(batchId.trim())) {
    throw new NotFoundError("errors.production.notFound")
  }

  return withTx(db, ctx, null, async (tx) => {
    // 1. Lock batch row FOR UPDATE
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          eq(productionBatches.id, batchId.trim())
        )
      )
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    // Allowed status: growing or ready
    if (batch.status !== "growing" && batch.status !== "ready") {
      throw new QualityBatchNotGrowingError()
    }

    // 2. Fetch criteria snapshot for species
    const criteriaSnapshot = await getSpeciesCriteriaSnapshot(
      tx,
      ctx.tenantId,
      batch.speciesId
    )

    // 3. Determine available sachets (latest approved germination estimate, else sown sachets minus approved healthy)
    const { availableSachets } = await getAvailableSachetsForBatch(
      tx,
      ctx.tenantId,
      batch.id
    )

    // 4. Normalize quality check input
    const policies = await readPolicies(tx)
    const values = normalizeQualityCheck(
      input,
      criteriaSnapshot,
      policies["quality.count_method"]
    )

    if (values.method === "full" && values.healthy > availableSachets) {
      throw new ValidationError({ healthy: "errors.quality.healthyExceedsAvailable" })
    }

    // 5. Estimate healthy seedlings
    const estimatedHealthy = estimateHealthy({
      method: values.method,
      inspected: values.inspected,
      healthy: values.healthy,
      availableSachets,
    })

    // 6. Transition batch: growing moves to quality_review
    if (batch.status === "growing") {
      await tx
        .update(productionBatches)
        .set({ status: "quality_review" })
        .where(eq(productionBatches.id, batch.id))
    }

    // 7. Insert quality check row
    const [inserted] = await tx
      .insert(qualityChecks)
      .values({
        tenantId: ctx.tenantId,
        batchId: batch.id,
        checkDate: values.date,
        method: values.method,
        samplePct: values.samplePct,
        inspected: values.inspected,
        healthy: values.healthy,
        weak: values.weak,
        rejected: values.rejected,
        estimatedHealthy,
        criteria: {
          snapshot: values.criteriaSnapshot,
          checklist: values.criteriaChecklist,
        },
        status: "draft",
        notes: values.notes,
        createdBy: ctx.userId,
      })
      .returning()

    if (!inserted) {
      throw new Error("Failed to insert quality check")
    }

    // 8. Insert losses if any
    const losses: QualityLossDetail[] = []
    if (values.losses.length > 0) {
      const lossInserts = values.losses.map((l) => ({
        tenantId: ctx.tenantId,
        checkId: inserted.id,
        cause: l.cause,
        count: l.count,
      }))
      const insertedLosses = await tx
        .insert(qualityCheckLosses)
        .values(lossInserts)
        .returning()
      for (const il of insertedLosses) {
        losses.push({ cause: il.cause as LossCause, count: il.count })
      }
    }

    await writeAudit(tx, ctx, {
      action: "quality_check.create",
      entityType: "quality_checks",
      entityId: inserted.id,
      after: auditSnapshot({
        id: inserted.id,
        batchId: batch.id,
        checkDate: values.date,
        method: values.method,
        samplePct: values.samplePct,
        inspected: values.inspected,
        healthy: values.healthy,
        weak: values.weak,
        rejected: values.rejected,
        estimatedHealthy,
        status: "draft",
      }),
    })

    return {
      id: inserted.id,
      batchId: inserted.batchId,
      checkDate: inserted.checkDate,
      method: inserted.method as "full" | "sample",
      samplePct: inserted.samplePct,
      inspected: inserted.inspected,
      healthy: inserted.healthy,
      weak: inserted.weak,
      rejected: inserted.rejected,
      estimatedHealthy: inserted.estimatedHealthy ?? 0,
      criteriaSnapshot: values.criteriaSnapshot,
      criteriaChecklist: values.criteriaChecklist,
      losses,
      status: "draft",
      approvedBy: null,
      approvedAt: null,
      cancelReason: null,
      notes: inserted.notes,
      createdAt: inserted.createdAt,
      createdBy: inserted.createdBy,
    }
  })
}

export async function updateQualityCheck(
  db: Db | Tx,
  ctx: TenantContext,
  id: string,
  input: unknown
): Promise<QualityCheckDetail> {
  if (
    !can(ctx.permissions, "care.record") &&
    !can(ctx.permissions, "quality.approve")
  ) {
    throw new PermissionDeniedError("care.record")
  }

  if (!UUID_REGEX.test(id.trim())) {
    throw new QualityNotFoundError()
  }

  return withTx(db, ctx, null, async (tx) => {
    // 1. Read check row WITHOUT lock to obtain batchId
    const [checkInfo] = await tx
      .select({
        id: qualityChecks.id,
        batchId: qualityChecks.batchId,
        status: qualityChecks.status,
      })
      .from(qualityChecks)
      .where(
        and(
          eq(qualityChecks.tenantId, ctx.tenantId),
          eq(qualityChecks.id, id.trim())
        )
      )

    if (!checkInfo) {
      throw new QualityNotFoundError()
    }

    if (checkInfo.status !== "draft") {
      throw new QualityNotDraftError()
    }

    // 2. Lock batch row FOR UPDATE
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          eq(productionBatches.id, checkInfo.batchId)
        )
      )
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    // 3. Lock check row FOR UPDATE and re-verify status
    const [check] = await tx
      .select()
      .from(qualityChecks)
      .where(
        and(
          eq(qualityChecks.tenantId, ctx.tenantId),
          eq(qualityChecks.id, checkInfo.id)
        )
      )
      .for("update")

    if (!check) {
      throw new QualityNotFoundError()
    }

    if (check.status !== "draft") {
      throw new QualityNotDraftError()
    }

    const criteriaSnapshot = await getSpeciesCriteriaSnapshot(
      tx,
      ctx.tenantId,
      batch.speciesId
    )

    const { availableSachets } = await getAvailableSachetsForBatch(
      tx,
      ctx.tenantId,
      batch.id,
      check.id
    )

    const policies = await readPolicies(tx)
    const values = normalizeQualityCheck(
      input,
      criteriaSnapshot,
      policies["quality.count_method"]
    )

    if (values.method === "full" && values.healthy > availableSachets) {
      throw new ValidationError({ healthy: "errors.quality.healthyExceedsAvailable" })
    }

    const estimatedHealthy = estimateHealthy({
      method: values.method,
      inspected: values.inspected,
      healthy: values.healthy,
      availableSachets,
    })

    const [updated] = await tx
      .update(qualityChecks)
      .set({
        checkDate: values.date,
        method: values.method,
        samplePct: values.samplePct,
        inspected: values.inspected,
        healthy: values.healthy,
        weak: values.weak,
        rejected: values.rejected,
        estimatedHealthy,
        criteria: {
          snapshot: values.criteriaSnapshot,
          checklist: values.criteriaChecklist,
        },
        notes: values.notes,
      })
      .where(eq(qualityChecks.id, check.id))
      .returning()

    if (!updated) {
      throw new Error("Failed to update quality check")
    }

    // Replace losses
    await tx
      .delete(qualityCheckLosses)
      .where(
        and(
          eq(qualityCheckLosses.tenantId, ctx.tenantId),
          eq(qualityCheckLosses.checkId, check.id)
        )
      )

    const losses: QualityLossDetail[] = []
    if (values.losses.length > 0) {
      const lossInserts = values.losses.map((l) => ({
        tenantId: ctx.tenantId,
        checkId: check.id,
        cause: l.cause,
        count: l.count,
      }))
      const insertedLosses = await tx
        .insert(qualityCheckLosses)
        .values(lossInserts)
        .returning()
      for (const il of insertedLosses) {
        losses.push({ cause: il.cause as LossCause, count: il.count })
      }
    }

    await writeAudit(tx, ctx, {
      action: "quality_check.update",
      entityType: "quality_checks",
      entityId: check.id,
      after: auditSnapshot({
        id: check.id,
        checkDate: values.date,
        method: values.method,
        samplePct: values.samplePct,
        inspected: values.inspected,
        healthy: values.healthy,
        weak: values.weak,
        rejected: values.rejected,
        estimatedHealthy,
      }),
    })

    return {
      id: updated.id,
      batchId: updated.batchId,
      checkDate: updated.checkDate,
      method: updated.method as "full" | "sample",
      samplePct: updated.samplePct,
      inspected: updated.inspected,
      healthy: updated.healthy,
      weak: updated.weak,
      rejected: updated.rejected,
      estimatedHealthy: updated.estimatedHealthy ?? 0,
      criteriaSnapshot: values.criteriaSnapshot,
      criteriaChecklist: values.criteriaChecklist,
      losses,
      status: "draft",
      approvedBy: null,
      approvedAt: null,
      cancelReason: null,
      notes: updated.notes,
      createdAt: updated.createdAt,
      createdBy: updated.createdBy,
    }
  })
}

export type ApproveQualityCheckResult = {
  check: QualityCheckDetail
  batchStatus: string
  stockMovementGroupId: string | null
}

export async function approveQualityCheck(
  db: Db | Tx,
  ctx: TenantContext,
  id: string,
  split: unknown
): Promise<ApproveQualityCheckResult> {
  if (!UUID_REGEX.test(id.trim())) {
    throw new QualityNotFoundError()
  }

  return withTx(db, ctx, "quality.approve", async (tx) => {
    // 1. Read check row WITHOUT lock to obtain batchId
    const [checkInfo] = await tx
      .select({
        id: qualityChecks.id,
        batchId: qualityChecks.batchId,
        status: qualityChecks.status,
      })
      .from(qualityChecks)
      .where(
        and(
          eq(qualityChecks.tenantId, ctx.tenantId),
          eq(qualityChecks.id, id.trim())
        )
      )

    if (!checkInfo) {
      throw new QualityNotFoundError()
    }

    if (checkInfo.status !== "draft") {
      throw new QualityNotDraftError()
    }

    // 2. Lock batch row FOR UPDATE
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          eq(productionBatches.id, checkInfo.batchId)
        )
      )
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    if (!canBatchTransition(batch.status as BatchStatus, "approve_quality")) {
      throw new QualityBatchNotGrowingError()
    }

    // 3. Lock quality check row FOR UPDATE and re-verify status
    const [check] = await tx
      .select()
      .from(qualityChecks)
      .where(
        and(
          eq(qualityChecks.tenantId, ctx.tenantId),
          eq(qualityChecks.id, checkInfo.id)
        )
      )
      .for("update")

    if (!check) {
      throw new QualityNotFoundError()
    }

    if (check.status !== "draft") {
      throw new QualityNotDraftError()
    }

    // 4. Recompute available sachets and estimated healthy under batch lock
    const { availableSachets } = await getAvailableSachetsForBatch(
      tx,
      ctx.tenantId,
      batch.id,
      check.id
    )

    if (check.method === "full" && check.healthy > availableSachets) {
      throw new ValidationError({ healthy: "errors.quality.healthyExceedsAvailable" })
    }

    const estimatedHealthy = estimateHealthy({
      method: check.method as "full" | "sample",
      inspected: check.inspected,
      healthy: check.healthy,
      availableSachets,
    })

    const now = new Date()

    if (estimatedHealthy === 0) {
      // Healthy estimate 0 -> batch back to growing only when in quality_review and no other open check
      let nextBatchStatus = batch.status
      if (batch.status === "quality_review") {
        const otherDrafts = await tx
          .select({ id: qualityChecks.id })
          .from(qualityChecks)
          .where(
            and(
              eq(qualityChecks.tenantId, ctx.tenantId),
              eq(qualityChecks.batchId, batch.id),
              eq(qualityChecks.status, "draft"),
              ne(qualityChecks.id, check.id)
            )
          )

        if (otherDrafts.length === 0) {
          nextBatchStatus = "growing"
          await tx
            .update(productionBatches)
            .set({ status: "growing" })
            .where(eq(productionBatches.id, batch.id))
        }
      }

      const [approvedCheck] = await tx
        .update(qualityChecks)
        .set({
          status: "approved",
          approvedBy: ctx.userId,
          approvedAt: now,
          estimatedHealthy: 0,
        })
        .where(eq(qualityChecks.id, check.id))
        .returning()

      if (!approvedCheck) {
        throw new Error("Failed to approve quality check")
      }

      await writeAudit(tx, ctx, {
        action: "quality_check.approve",
        entityType: "quality_checks",
        entityId: check.id,
        after: auditSnapshot({
          id: check.id,
          status: "approved",
          approvedBy: ctx.userId,
          approvedAt: now,
          estimatedHealthy: 0,
          batchStatus: nextBatchStatus,
        }),
      })

      const losses = await tx
        .select()
        .from(qualityCheckLosses)
        .where(
          and(
            eq(qualityCheckLosses.tenantId, ctx.tenantId),
            eq(qualityCheckLosses.checkId, check.id)
          )
        )

      const rawCrit = approvedCheck.criteria as {
        snapshot?: QualityCriteriaSnapshot | null
        checklist?: Record<string, boolean>
      } | null

      return {
        check: {
          id: approvedCheck.id,
          batchId: approvedCheck.batchId,
          checkDate: approvedCheck.checkDate,
          method: approvedCheck.method as "full" | "sample",
          samplePct: approvedCheck.samplePct,
          inspected: approvedCheck.inspected,
          healthy: approvedCheck.healthy,
          weak: approvedCheck.weak,
          rejected: approvedCheck.rejected,
          estimatedHealthy: 0,
          criteriaSnapshot: rawCrit?.snapshot ?? null,
          criteriaChecklist: rawCrit?.checklist ?? {},
          losses: losses.map((l) => ({ cause: l.cause as LossCause, count: l.count })),
          status: "approved",
          approvedBy: approvedCheck.approvedBy,
          approvedAt: approvedCheck.approvedAt,
          cancelReason: null,
          notes: approvedCheck.notes,
          createdAt: approvedCheck.createdAt,
          createdBy: approvedCheck.createdBy,
        },
        batchStatus: nextBatchStatus,
        stockMovementGroupId: null,
      }
    }

    // Healthy estimate > 0 -> validate splitReady
    const validatedSplit: ReadySplitLine[] = splitReady(estimatedHealthy, split)

    // Verify referenced stock locations
    const splitLocationIds = validatedSplit.map((s) => s.locationId)
    const locRows = await tx
      .select({ id: stockLocations.id, active: stockLocations.active })
      .from(stockLocations)
      .where(
        and(
          eq(stockLocations.tenantId, ctx.tenantId),
          inArray(stockLocations.id, splitLocationIds)
        )
      )

    const locMap = new Map(locRows.map((l) => [l.id, l]))
    for (let i = 0; i < validatedSplit.length; i++) {
      const line = validatedSplit[i]
      if (!line) continue
      const loc = locMap.get(line.locationId)
      if (!loc || !loc.active) {
        throw new ValidationError({ [`split.${i}.locationId`]: "errors.field.reference" })
      }
    }

    // Lock nursery_stock rows sorted by location_id
    const sortedLocationIds = [...new Set(splitLocationIds)].sort()
    for (const locId of sortedLocationIds) {
      await tx
        .insert(nurseryStock)
        .values({
          tenantId: ctx.tenantId,
          batchId: batch.id,
          locationId: locId,
          onHand: 0,
          reserved: 0,
        })
        .onConflictDoNothing({
          target: [nurseryStock.tenantId, nurseryStock.batchId, nurseryStock.locationId],
        })
    }

    await tx
      .select()
      .from(nurseryStock)
      .where(
        and(
          eq(nurseryStock.tenantId, ctx.tenantId),
          eq(nurseryStock.batchId, batch.id),
          inArray(nurseryStock.locationId, sortedLocationIds)
        )
      )
      .orderBy(asc(nurseryStock.locationId))
      .for("update")

    // Post ready_in nursery stock movements in ONE group
    const groupId = crypto.randomUUID()
    const idempotencyKey = `qc:${check.id}`

    for (let i = 0; i < validatedSplit.length; i++) {
      const line = validatedSplit[i]
      if (!line) continue

      await tx.insert(nurseryStockMovements).values({
        tenantId: ctx.tenantId,
        groupId,
        batchId: batch.id,
        locationId: line.locationId,
        type: "ready_in",
        qty: line.qty,
        reason: null,
        refType: "quality_check",
        refId: check.id,
        idempotencyKey: i === 0 ? idempotencyKey : null,
        postedAt: now,
        createdBy: ctx.userId,
      })

      // Update balance
      await tx
        .update(nurseryStock)
        .set({ onHand: sql`${nurseryStock.onHand} + ${line.qty}` })
        .where(
          and(
            eq(nurseryStock.tenantId, ctx.tenantId),
            eq(nurseryStock.batchId, batch.id),
            eq(nurseryStock.locationId, line.locationId)
          )
        )
    }

    // Move batch to ready
    await tx
      .update(productionBatches)
      .set({ status: "ready" })
      .where(eq(productionBatches.id, batch.id))

    // Update quality check status
    const [approvedCheck] = await tx
      .update(qualityChecks)
      .set({
        status: "approved",
        approvedBy: ctx.userId,
        approvedAt: now,
        estimatedHealthy,
      })
      .where(eq(qualityChecks.id, check.id))
      .returning()

    if (!approvedCheck) {
      throw new Error("Failed to approve quality check")
    }

    await writeAudit(tx, ctx, {
      action: "quality_check.approve",
      entityType: "quality_checks",
      entityId: check.id,
      after: auditSnapshot({
        id: check.id,
        status: "approved",
        approvedBy: ctx.userId,
        approvedAt: now,
        estimatedHealthy,
        split: validatedSplit,
        movementGroupId: groupId,
      }),
    })

    const losses = await tx
      .select()
      .from(qualityCheckLosses)
      .where(
        and(
          eq(qualityCheckLosses.tenantId, ctx.tenantId),
          eq(qualityCheckLosses.checkId, check.id)
        )
      )

    const rawCrit = approvedCheck.criteria as {
      snapshot?: QualityCriteriaSnapshot | null
      checklist?: Record<string, boolean>
    } | null

    return {
      check: {
        id: approvedCheck.id,
        batchId: approvedCheck.batchId,
        checkDate: approvedCheck.checkDate,
        method: approvedCheck.method as "full" | "sample",
        samplePct: approvedCheck.samplePct,
        inspected: approvedCheck.inspected,
        healthy: approvedCheck.healthy,
        weak: approvedCheck.weak,
        rejected: approvedCheck.rejected,
        estimatedHealthy,
        criteriaSnapshot: rawCrit?.snapshot ?? null,
        criteriaChecklist: rawCrit?.checklist ?? {},
        losses: losses.map((l) => ({ cause: l.cause as LossCause, count: l.count })),
        status: "approved",
        approvedBy: approvedCheck.approvedBy,
        approvedAt: approvedCheck.approvedAt,
        cancelReason: null,
        notes: approvedCheck.notes,
        createdAt: approvedCheck.createdAt,
        createdBy: approvedCheck.createdBy,
      },
      batchStatus: "ready",
      stockMovementGroupId: groupId,
    }
  })
}

export async function cancelQualityCheck(
  db: Db | Tx,
  ctx: TenantContext,
  id: string,
  reason: string
): Promise<{ id: string; status: "cancelled" }> {
  if (reason === undefined || reason === null || (typeof reason === "string" && reason.trim() === "")) {
    throw new ValidationError({ reason: "errors.field.required" })
  }
  if (typeof reason !== "string" || reason.trim().length > 200) {
    throw new ValidationError({ reason: "errors.field.range" })
  }
  const cleanReason = reason.trim()

  if (!UUID_REGEX.test(id.trim())) {
    throw new QualityNotFoundError()
  }

  return withTx(db, ctx, "quality.approve", async (tx) => {
    // 1. Read check row WITHOUT lock to obtain batchId
    const [checkInfo] = await tx
      .select({
        id: qualityChecks.id,
        batchId: qualityChecks.batchId,
        status: qualityChecks.status,
      })
      .from(qualityChecks)
      .where(
        and(
          eq(qualityChecks.tenantId, ctx.tenantId),
          eq(qualityChecks.id, id.trim())
        )
      )

    if (!checkInfo) {
      throw new QualityNotFoundError()
    }

    if (checkInfo.status !== "draft") {
      throw new QualityNotDraftError()
    }

    // 2. Lock batch row FOR UPDATE
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          eq(productionBatches.id, checkInfo.batchId)
        )
      )
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    // 3. Lock check row FOR UPDATE and re-verify status
    const [check] = await tx
      .select()
      .from(qualityChecks)
      .where(
        and(
          eq(qualityChecks.tenantId, ctx.tenantId),
          eq(qualityChecks.id, checkInfo.id)
        )
      )
      .for("update")

    if (!check) {
      throw new QualityNotFoundError()
    }

    if (check.status !== "draft") {
      throw new QualityNotDraftError()
    }

    // 4. Batch back to growing when it was quality_review and no other open check
    if (batch.status === "quality_review") {
      const otherDrafts = await tx
        .select({ id: qualityChecks.id })
        .from(qualityChecks)
        .where(
          and(
            eq(qualityChecks.tenantId, ctx.tenantId),
            eq(qualityChecks.batchId, batch.id),
            eq(qualityChecks.status, "draft"),
            ne(qualityChecks.id, check.id)
          )
        )

      if (otherDrafts.length === 0) {
        await tx
          .update(productionBatches)
          .set({ status: "growing" })
          .where(eq(productionBatches.id, batch.id))
      }
    }

    await tx
      .update(qualityChecks)
      .set({
        status: "cancelled",
        cancelReason: cleanReason,
      })
      .where(eq(qualityChecks.id, check.id))

    await writeAudit(tx, ctx, {
      action: "quality_check.cancel",
      entityType: "quality_checks",
      entityId: check.id,
      after: auditSnapshot({
        id: check.id,
        status: "cancelled",
        cancelReason: cleanReason,
      }),
    })

    return { id: check.id, status: "cancelled" }
  })
}

export async function listQualityChecks(
  db: Db | Tx,
  ctx: TenantContext,
  batchId: string
): Promise<QualityCheckDetail[]> {
  checkQualityReadPermission(ctx)

  if (!UUID_REGEX.test(batchId.trim())) {
    throw new NotFoundError("errors.production.notFound")
  }

  return withTx(db, ctx, null, async (tx) => {
    const [batch] = await tx
      .select({ id: productionBatches.id })
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          eq(productionBatches.id, batchId.trim())
        )
      )

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    const checks = await tx
      .select()
      .from(qualityChecks)
      .where(
        and(
          eq(qualityChecks.tenantId, ctx.tenantId),
          eq(qualityChecks.batchId, batch.id)
        )
      )
      .orderBy(
        desc(qualityChecks.checkDate),
        desc(qualityChecks.createdAt),
        desc(qualityChecks.id)
      )

    if (checks.length === 0) {
      return []
    }

    const checkIds = checks.map((c) => c.id)
    const lossRows = await tx
      .select()
      .from(qualityCheckLosses)
      .where(
        and(
          eq(qualityCheckLosses.tenantId, ctx.tenantId),
          inArray(qualityCheckLosses.checkId, checkIds)
        )
      )

    const lossesByCheck = new Map<string, QualityLossDetail[]>()
    for (const l of lossRows) {
      let list = lossesByCheck.get(l.checkId)
      if (!list) {
        list = []
        lossesByCheck.set(l.checkId, list)
      }
      list.push({ cause: l.cause as LossCause, count: l.count })
    }

    return checks.map((c) => {
      const rawCrit = c.criteria as {
        snapshot?: QualityCriteriaSnapshot | null
        checklist?: Record<string, boolean>
      } | null

      return {
        id: c.id,
        batchId: c.batchId,
        checkDate: c.checkDate,
        method: c.method as "full" | "sample",
        samplePct: c.samplePct,
        inspected: c.inspected,
        healthy: c.healthy,
        weak: c.weak,
        rejected: c.rejected,
        estimatedHealthy: c.estimatedHealthy ?? 0,
        criteriaSnapshot: rawCrit?.snapshot ?? null,
        criteriaChecklist: rawCrit?.checklist ?? {},
        losses: lossesByCheck.get(c.id) ?? [],
        status: c.status as "draft" | "approved" | "cancelled",
        approvedBy: c.approvedBy,
        approvedAt: c.approvedAt,
        cancelReason: c.cancelReason,
        notes: c.notes,
        createdAt: c.createdAt,
        createdBy: c.createdBy,
      }
    })
  })
}

export async function getQualityAvailability(
  db: Db | Tx,
  ctx: TenantContext,
  batchId: string
): Promise<{
  sownSachets: number
  germinatedFigure: number | null
  alreadyReady: number
  availableSachets: number
}> {
  checkQualityReadPermission(ctx)

  if (!UUID_REGEX.test(batchId.trim())) {
    throw new NotFoundError("errors.production.notFound")
  }

  return withTx(db, ctx, null, async (tx) => {
    const [batch] = await tx
      .select({ id: productionBatches.id })
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          eq(productionBatches.id, batchId.trim())
        )
      )

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    return getAvailableSachetsForBatch(tx, ctx.tenantId, batch.id)
  })
}
