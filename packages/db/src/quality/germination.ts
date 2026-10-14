import { and, desc, eq } from "drizzle-orm"

import {
  can,
  estimateGerminated,
  normalizeGerminationCount,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  batchOperations,
  germinationCounts,
  productionBatches,
} from "../schema.ts"
import { auditSnapshot } from "../settings/audit-snapshot.ts"
import { readPolicies } from "../settings/policies.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import { withTx } from "../care/schedules.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class QualityBatchNotGrowingError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    batchId: "errors.quality.batchNotGrowing",
  }
  constructor() {
    super("errors.quality.batchNotGrowing")
  }
}

export class QualityNotFoundError extends NotFoundError {
  constructor() {
    super("errors.quality.notFound")
  }
}

export class QualityNotDraftError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    status: "errors.quality.notDraft",
  }
  constructor() {
    super("errors.quality.notDraft")
  }
}

export function checkQualityReadPermission(ctx: TenantContext): void {
  if (
    !can(ctx.permissions, "batch.create") &&
    !can(ctx.permissions, "quality.approve") &&
    !can(ctx.permissions, "care.record") &&
    !can(ctx.permissions, "reports.view.agronomy")
  ) {
    throw new PermissionDeniedError("reports.view.agronomy")
  }
}

export type CreateGerminationCountResult = {
  id: string
  batchId: string
  countDate: string
  method: "full" | "sample"
  samplePct: number | null
  inspected: number
  germinated: number
  estimatedGerminated: number
  status: "draft"
  notes: string | null
  createdAt: Date
  createdBy: string | null
}

export async function createGerminationCount(
  db: Db | Tx,
  ctx: TenantContext,
  batchId: string,
  input: unknown
): Promise<CreateGerminationCountResult> {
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

    // Batch status check: growing, quality_review, or ready
    if (
      batch.status !== "growing" &&
      batch.status !== "quality_review" &&
      batch.status !== "ready"
    ) {
      throw new QualityBatchNotGrowingError()
    }

    // 2. Compute sownSachets = Σ posted non-resowing sowings
    const sowingOps = await tx
      .select({ sachetsSown: batchOperations.sachetsSown })
      .from(batchOperations)
      .where(
        and(
          eq(batchOperations.tenantId, ctx.tenantId),
          eq(batchOperations.batchId, batch.id),
          eq(batchOperations.type, "sowing"),
          eq(batchOperations.status, "posted"),
          eq(batchOperations.resowing, false)
        )
      )

    const sownSachets = sowingOps.reduce((sum, op) => sum + (op.sachetsSown ?? 0), 0)

    // 3. Normalize input using policy
    const policies = await readPolicies(tx)
    const values = normalizeGerminationCount(input, policies["quality.count_method"])

    // 4. Estimate germinated sachets
    const estimatedGerminated = estimateGerminated({
      method: values.method,
      inspected: values.inspected,
      germinated: values.germinated,
      sownSachets,
    })

    // 5. Insert germination count
    const [inserted] = await tx
      .insert(germinationCounts)
      .values({
        tenantId: ctx.tenantId,
        batchId: batch.id,
        countDate: values.date,
        method: values.method,
        samplePct: values.samplePct,
        inspected: values.inspected,
        germinated: values.germinated,
        estimatedGerminated,
        status: "draft",
        notes: values.notes,
        createdBy: ctx.userId,
      })
      .returning()

    if (!inserted) {
      throw new Error("Failed to insert germination count")
    }

    await writeAudit(tx, ctx, {
      action: "germination.create",
      entityType: "germination_counts",
      entityId: inserted.id,
      after: auditSnapshot({
        id: inserted.id,
        batchId: batch.id,
        countDate: values.date,
        method: values.method,
        samplePct: values.samplePct,
        inspected: values.inspected,
        germinated: values.germinated,
        estimatedGerminated,
        status: "draft",
      }),
    })

    return {
      id: inserted.id,
      batchId: inserted.batchId,
      countDate: inserted.countDate,
      method: inserted.method as "full" | "sample",
      samplePct: inserted.samplePct,
      inspected: inserted.inspected,
      germinated: inserted.germinated,
      estimatedGerminated: inserted.estimatedGerminated ?? 0,
      status: "draft",
      notes: inserted.notes,
      createdAt: inserted.createdAt,
      createdBy: inserted.createdBy,
    }
  })
}

export type ApproveGerminationCountResult = {
  id: string
  batchId: string
  status: "approved"
  approvedBy: string
  approvedAt: Date
  estimatedGerminated: number
}

export async function approveGerminationCount(
  db: Db | Tx,
  ctx: TenantContext,
  id: string
): Promise<ApproveGerminationCountResult> {
  if (!UUID_REGEX.test(id.trim())) {
    throw new NotFoundError("errors.quality.notFound")
  }

  return withTx(db, ctx, "quality.approve", async (tx) => {
    // 1. Read count row WITHOUT lock to obtain batchId
    const [countInfo] = await tx
      .select({
        id: germinationCounts.id,
        batchId: germinationCounts.batchId,
        status: germinationCounts.status,
      })
      .from(germinationCounts)
      .where(
        and(
          eq(germinationCounts.tenantId, ctx.tenantId),
          eq(germinationCounts.id, id.trim())
        )
      )

    if (!countInfo) {
      throw new NotFoundError("errors.quality.notFound")
    }

    if (countInfo.status !== "draft") {
      throw new QualityNotDraftError()
    }

    // 2. Lock batch row FOR UPDATE
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          eq(productionBatches.id, countInfo.batchId)
        )
      )
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    // Refuse unless batch status is growing, quality_review or ready
    if (
      batch.status !== "growing" &&
      batch.status !== "quality_review" &&
      batch.status !== "ready"
    ) {
      throw new QualityBatchNotGrowingError()
    }

    // 3. Lock germination count row FOR UPDATE and re-verify status
    const [count] = await tx
      .select()
      .from(germinationCounts)
      .where(
        and(
          eq(germinationCounts.tenantId, ctx.tenantId),
          eq(germinationCounts.id, countInfo.id)
        )
      )
      .for("update")

    if (!count) {
      throw new NotFoundError("errors.quality.notFound")
    }

    if (count.status !== "draft") {
      throw new QualityNotDraftError()
    }

    const now = new Date()
    const [updated] = await tx
      .update(germinationCounts)
      .set({
        status: "approved",
        approvedBy: ctx.userId,
        approvedAt: now,
      })
      .where(eq(germinationCounts.id, count.id))
      .returning()

    if (!updated) {
      throw new Error("Failed to approve germination count")
    }

    await writeAudit(tx, ctx, {
      action: "germination.approve",
      entityType: "germination_counts",
      entityId: count.id,
      after: auditSnapshot({
        id: count.id,
        status: "approved",
        approvedBy: ctx.userId,
        approvedAt: now,
      }),
    })

    return {
      id: updated.id,
      batchId: updated.batchId,
      status: "approved",
      approvedBy: ctx.userId,
      approvedAt: now,
      estimatedGerminated: updated.estimatedGerminated ?? 0,
    }
  })
}

export async function cancelGerminationCount(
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
    throw new NotFoundError("errors.quality.notFound")
  }

  return withTx(db, ctx, "quality.approve", async (tx) => {
    // 1. Read count row WITHOUT lock to obtain batchId
    const [countInfo] = await tx
      .select({
        id: germinationCounts.id,
        batchId: germinationCounts.batchId,
        status: germinationCounts.status,
      })
      .from(germinationCounts)
      .where(
        and(
          eq(germinationCounts.tenantId, ctx.tenantId),
          eq(germinationCounts.id, id.trim())
        )
      )

    if (!countInfo) {
      throw new NotFoundError("errors.quality.notFound")
    }

    if (countInfo.status !== "draft") {
      throw new QualityNotDraftError()
    }

    // 2. Lock batch row FOR UPDATE
    const [batch] = await tx
      .select({ id: productionBatches.id })
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          eq(productionBatches.id, countInfo.batchId)
        )
      )
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    // 3. Lock germination count row FOR UPDATE and re-verify status
    const [count] = await tx
      .select()
      .from(germinationCounts)
      .where(
        and(
          eq(germinationCounts.tenantId, ctx.tenantId),
          eq(germinationCounts.id, countInfo.id)
        )
      )
      .for("update")

    if (!count) {
      throw new NotFoundError("errors.quality.notFound")
    }

    if (count.status !== "draft") {
      throw new QualityNotDraftError()
    }

    const updatedNotes = count.notes ? `${count.notes} [Annulé: ${cleanReason}]` : `[Annulé: ${cleanReason}]`

    await tx
      .update(germinationCounts)
      .set({
        status: "cancelled",
        notes: updatedNotes,
      })
      .where(eq(germinationCounts.id, count.id))

    await writeAudit(tx, ctx, {
      action: "germination.cancel",
      entityType: "germination_counts",
      entityId: count.id,
      after: auditSnapshot({
        id: count.id,
        status: "cancelled",
        cancelReason: cleanReason,
      }),
    })

    return { id: count.id, status: "cancelled" }
  })
}

export type GerminationCountItem = {
  id: string
  batchId: string
  countDate: string
  method: "full" | "sample"
  samplePct: number | null
  inspected: number
  germinated: number
  estimatedGerminated: number | null
  status: "draft" | "approved" | "cancelled"
  approvedBy: string | null
  approvedAt: Date | null
  notes: string | null
  createdAt: Date
  createdBy: string | null
}

export type GerminationCountsList = GerminationCountItem[] & {
  germinatedFigure: number | null
  sownSachets: number
}

export async function listGerminationCounts(
  db: Db | Tx,
  ctx: TenantContext,
  batchId: string
): Promise<GerminationCountsList> {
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

    // Compute sownSachets = Σ posted non-resowing sowings
    const sowingOps = await tx
      .select({ sachetsSown: batchOperations.sachetsSown })
      .from(batchOperations)
      .where(
        and(
          eq(batchOperations.tenantId, ctx.tenantId),
          eq(batchOperations.batchId, batch.id),
          eq(batchOperations.type, "sowing"),
          eq(batchOperations.status, "posted"),
          eq(batchOperations.resowing, false)
        )
      )

    const sownSachets = sowingOps.reduce((sum, op) => sum + (op.sachetsSown ?? 0), 0)

    const rows = await tx
      .select()
      .from(germinationCounts)
      .where(
        and(
          eq(germinationCounts.tenantId, ctx.tenantId),
          eq(germinationCounts.batchId, batch.id)
        )
      )
      .orderBy(
        desc(germinationCounts.countDate),
        desc(germinationCounts.approvedAt),
        desc(germinationCounts.createdAt)
      )

    const items: GerminationCountItem[] = rows.map((r) => ({
      id: r.id,
      batchId: r.batchId,
      countDate: r.countDate,
      method: r.method as "full" | "sample",
      samplePct: r.samplePct,
      inspected: r.inspected,
      germinated: r.germinated,
      estimatedGerminated: r.estimatedGerminated,
      status: r.status as "draft" | "approved" | "cancelled",
      approvedBy: r.approvedBy,
      approvedAt: r.approvedAt,
      notes: r.notes,
      createdAt: r.createdAt,
      createdBy: r.createdBy,
    }))

    // Latest approved count using count_date desc, approved_at desc, created_at desc
    const [latestApproved] = await tx
      .select({ estimatedGerminated: germinationCounts.estimatedGerminated })
      .from(germinationCounts)
      .where(
        and(
          eq(germinationCounts.tenantId, ctx.tenantId),
          eq(germinationCounts.batchId, batch.id),
          eq(germinationCounts.status, "approved")
        )
      )
      .orderBy(
        desc(germinationCounts.countDate),
        desc(germinationCounts.approvedAt),
        desc(germinationCounts.createdAt)
      )
      .limit(1)

    const germinatedFigure = latestApproved?.estimatedGerminated ?? null

    const result = Object.assign(items, { germinatedFigure, sownSachets })
    return result
  })
}

export async function getBatchGerminatedFigure(
  db: Db | Tx,
  ctx: TenantContext,
  batchId: string
): Promise<number | null> {
  const list = await listGerminationCounts(db, ctx, batchId)
  return list.germinatedFigure
}
