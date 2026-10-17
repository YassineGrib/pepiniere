import { and, asc, desc, eq, inArray, isNull, lt, lte, gte, ne, notInArray, or, sql } from "drizzle-orm"

import {
  can,
  ConflictError,
  NotFoundError,
  ValidationError,
  generateOccurrences,
  isLate,
  canTaskTransition,
  isValidIsoDate,
  type CareTaskStatus,
  type CareStepType,
  todayInAlgeria,
  type Permission,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  careProgramSteps,
  carePrograms,
  careSchedules,
  productionBatches,
  stockLocations,
  treeSpecies,
  batchOperations,
} from "../schema.ts"
import { auditSnapshot } from "../settings/audit-snapshot.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isTx(db: Db | Tx): db is Tx {
  return typeof (db as unknown as { rollback?: unknown }).rollback === "function"
}

export async function withTx<T>(
  db: Db | Tx,
  ctx: TenantContext,
  required: Permission | null,
  fn: (tx: Tx) => Promise<T>
): Promise<T> {
  if (isTx(db)) {
    if (required && !can(ctx.permissions, required)) {
      throw new PermissionDeniedError(required)
    }
    return fn(db)
  }
  return runAsTenant(db as Db, ctx, required, fn)
}

export function checkCareReadPermission(ctx: TenantContext): void {
  if (
    !can(ctx.permissions, "care.schedule") &&
    !can(ctx.permissions, "care.record") &&
    !can(ctx.permissions, "batch.create") &&
    !can(ctx.permissions, "reports.view.agronomy")
  ) {
    throw new PermissionDeniedError("care.schedule")
  }
}

function addDaysIso(isoDate: string, days: number): string {
  const parts = isoDate.split("-")
  const yStr = parts[0]
  const mStr = parts[1]
  const dStr = parts[2]
  if (!yStr || !mStr || !dStr) {
    throw new RangeError(`Invalid ISO date "${isoDate}"`)
  }
  const y = Number(yStr)
  const m = Number(mStr)
  const d = Number(dStr)
  const dateObj = new Date(Date.UTC(y, m - 1, d + days))
  const yOut = String(dateObj.getUTCFullYear()).padStart(4, "0")
  const mOut = String(dateObj.getUTCMonth() + 1).padStart(2, "0")
  const dOut = String(dateObj.getUTCDate()).padStart(2, "0")
  return `${yOut}-${mOut}-${dOut}`
}

export type GenerateCareSchedulesOptions = {
  sowingDate: string
  resowing?: boolean
  sourceOperationId?: string | null
}

export type GenerateCareSchedulesResult = {
  generatedCount: number
}

/**
 * Generates care schedule task rows from active care programs for a batch.
 * - Active care programs where speciesId matches the batch species or is null (all species).
 * - For resowing, only steps with startDay <= 30 are generated, tagged resowing: true.
 * - Rows are inserted with ON CONFLICT (tenant_id, batch_id, step_id, due_date) DO NOTHING.
 */
export async function generateCareSchedules(
  tx: Tx,
  ctx: TenantContext,
  batchId: string,
  options: GenerateCareSchedulesOptions
): Promise<GenerateCareSchedulesResult> {
  const [batch] = await tx
    .select({
      id: productionBatches.id,
      speciesId: productionBatches.speciesId,
    })
    .from(productionBatches)
    .where(
      and(
        eq(productionBatches.tenantId, ctx.tenantId),
        eq(productionBatches.id, batchId)
      )
    )

  if (!batch) {
    throw new NotFoundError("errors.production.notFound")
  }

  const programs = await tx
    .select({
      id: carePrograms.id,
      speciesId: carePrograms.speciesId,
    })
    .from(carePrograms)
    .where(
      and(
        eq(carePrograms.tenantId, ctx.tenantId),
        eq(carePrograms.active, true),
        or(
          eq(carePrograms.speciesId, batch.speciesId),
          isNull(carePrograms.speciesId)
        )
      )
    )

  if (programs.length === 0) {
    return { generatedCount: 0 }
  }

  const programIds = programs.map((p) => p.id)
  const steps = await tx
    .select({
      id: careProgramSteps.id,
      programId: careProgramSteps.programId,
      type: careProgramSteps.type,
      startDay: careProgramSteps.startDay,
      endDay: careProgramSteps.endDay,
      everyDays: careProgramSteps.everyDays,
    })
    .from(careProgramSteps)
    .where(
      and(
        eq(careProgramSteps.tenantId, ctx.tenantId),
        inArray(careProgramSteps.programId, programIds)
      )
    )
    .orderBy(asc(careProgramSteps.position))

  if (steps.length === 0) {
    return { generatedCount: 0 }
  }

  const isResowing = Boolean(options.resowing)
  let sourceOperationId = options.sourceOperationId ?? null

  if (!sourceOperationId) {
    if (isResowing) {
      const [resowingOp] = await tx
        .select({ id: batchOperations.id })
        .from(batchOperations)
        .where(
          and(
            eq(batchOperations.tenantId, ctx.tenantId),
            eq(batchOperations.batchId, batch.id),
            eq(batchOperations.type, "sowing"),
            eq(batchOperations.status, "posted"),
            eq(batchOperations.resowing, true)
          )
        )
        .orderBy(desc(batchOperations.opDate), desc(batchOperations.createdAt), desc(batchOperations.id))
        .limit(1)
      sourceOperationId = resowingOp?.id ?? null
    } else {
      const [firstSowing] = await tx
        .select({ id: batchOperations.id })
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
        .orderBy(asc(batchOperations.opDate), asc(batchOperations.createdAt), asc(batchOperations.id))
        .limit(1)
      sourceOperationId = firstSowing?.id ?? null
    }
  }

  const rows: (typeof careSchedules.$inferInsert)[] = []

  for (const step of steps) {
    if (isResowing && step.startDay > 30) {
      continue
    }

    const occurrences = generateOccurrences(
      {
        id: step.id,
        startDay: step.startDay,
        endDay: step.endDay,
        everyDays: step.everyDays,
      },
      options.sowingDate
    )

    for (const dueDate of occurrences) {
      rows.push({
        tenantId: ctx.tenantId,
        batchId: batch.id,
        programId: step.programId,
        stepId: step.id,
        type: step.type,
        dueDate,
        status: "due",
        sourceOperationId,
        resowing: isResowing,
        createdBy: ctx.userId,
      })
    }
  }

  if (rows.length === 0) {
    return { generatedCount: 0 }
  }

  const inserted = await tx
    .insert(careSchedules)
    .values(rows)
    .onConflictDoNothing({
      target: [
        careSchedules.tenantId,
        careSchedules.batchId,
        careSchedules.stepId,
        careSchedules.dueDate,
      ],
    })
    .returning({ id: careSchedules.id })

  return { generatedCount: inserted.length }
}

export type CareTasksView = "today" | "late" | "upcoming" | "all"

export type ListCareTasksFilter = {
  view?: CareTasksView
  batchId?: string
  locationId?: string
  type?: CareStepType
  status?: CareTaskStatus
}

export type CareTaskDetail = {
  id: string
  batchId: string
  batchNumber: string
  speciesId: string
  speciesName: string
  speciesNameAr: string
  speciesNameFr: string
  locationId: string | null
  locationName: string | null
  programId: string
  programName: string
  stepId: string
  type: CareStepType
  dueDate: string
  status: CareTaskStatus
  postponedTo: string | null
  skipReason: string | null
  careRecordId: string | null
  sourceOperationId: string | null
  resowing: boolean
  isLate: boolean
  createdAt: Date
}

/**
 * Lists care schedule tasks according to view (today, late, upcoming, all) and filters.
 */
export async function listCareTasks(
  db: Db | Tx,
  ctx: TenantContext,
  filter: ListCareTasksFilter = {}
): Promise<CareTaskDetail[]> {
  checkCareReadPermission(ctx)
  const today = todayInAlgeria()

  const conditions = [
    eq(careSchedules.tenantId, ctx.tenantId),
    notInArray(productionBatches.status, ["closed", "cancelled"]),
  ]

  if (filter.batchId) {
    conditions.push(eq(careSchedules.batchId, filter.batchId))
  }
  if (filter.locationId) {
    conditions.push(eq(productionBatches.locationId, filter.locationId))
  }
  if (filter.type) {
    conditions.push(eq(careSchedules.type, filter.type))
  }
  if (filter.status) {
    conditions.push(eq(careSchedules.status, filter.status))
  }

  const view = filter.view ?? "all"
  if (view === "today") {
    conditions.push(eq(careSchedules.dueDate, today))
  } else if (view === "late") {
    conditions.push(
      lt(careSchedules.dueDate, today),
      inArray(careSchedules.status, ["due", "postponed"])
    )
  } else if (view === "upcoming") {
    const fromDate = addDaysIso(today, 1)
    const toDate = addDaysIso(today, 7)
    conditions.push(
      gte(careSchedules.dueDate, fromDate),
      lte(careSchedules.dueDate, toDate)
    )
  }

  return withTx(db, ctx, null, async (tx) => {
    const rows = await tx
      .select({
        id: careSchedules.id,
        batchId: careSchedules.batchId,
        batchNumber: productionBatches.number,
        speciesId: productionBatches.speciesId,
        speciesNameAr: treeSpecies.nameAr,
        speciesNameFr: treeSpecies.nameFr,
        locationId: productionBatches.locationId,
        locationName: stockLocations.name,
        programId: careSchedules.programId,
        programName: carePrograms.name,
        stepId: careSchedules.stepId,
        type: careSchedules.type,
        dueDate: careSchedules.dueDate,
        status: careSchedules.status,
        postponedTo: careSchedules.postponedTo,
        skipReason: careSchedules.skipReason,
        careRecordId: careSchedules.careRecordId,
        sourceOperationId: careSchedules.sourceOperationId,
        resowing: careSchedules.resowing,
        createdAt: careSchedules.createdAt,
      })
      .from(careSchedules)
      .innerJoin(productionBatches, eq(careSchedules.batchId, productionBatches.id))
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .leftJoin(stockLocations, eq(productionBatches.locationId, stockLocations.id))
      .innerJoin(carePrograms, eq(careSchedules.programId, carePrograms.id))
      .where(and(...conditions))
      .orderBy(
        asc(careSchedules.dueDate),
        asc(productionBatches.number),
        asc(careSchedules.id)
      )

    return rows.map((r) => ({
      ...r,
      type: r.type as CareStepType,
      status: r.status as CareTaskStatus,
      speciesName: r.speciesNameFr,
      isLate: isLate({ status: r.status, dueDate: r.dueDate }, today),
    }))
  })
}

/**
 * Postpones a care task to a new due date >= today in Algeria.
 * Status becomes "postponed", due_date and postponed_to move to newDate.
 * Locks the care task row FOR UPDATE.
 */
export async function postponeCareTask(
  db: Db,
  ctx: TenantContext,
  id: string,
  newDate: string
): Promise<{ id: string; status: "postponed"; dueDate: string; postponedTo: string }> {
  if (!UUID_REGEX.test(id.trim())) {
    throw new NotFoundError("errors.care.notFound")
  }

  const cleanDate = typeof newDate === "string" ? newDate.trim() : ""
  if (!cleanDate || !isValidIsoDate(cleanDate)) {
    throw new ValidationError({ dueDate: "errors.field.date", newDate: "errors.field.date" })
  }

  const today = todayInAlgeria()
  if (cleanDate < today) {
    throw new ValidationError({ dueDate: "errors.field.range", newDate: "errors.field.range" })
  }

  return runAsTenant(db, ctx, "care.schedule", async (tx) => {
    const [task] = await tx
      .select()
      .from(careSchedules)
      .where(
        and(
          eq(careSchedules.tenantId, ctx.tenantId),
          eq(careSchedules.id, id.trim())
        )
      )
      .for("update")

    if (!task) {
      throw new NotFoundError("errors.care.notFound")
    }

    if (!canTaskTransition(task.status as CareTaskStatus, "postpone")) {
      throw new ConflictError("errors.care.taskClosed")
    }

    // Check collision on unique (tenantId, batchId, stepId, dueDate)
    const [existing] = await tx
      .select({ id: careSchedules.id })
      .from(careSchedules)
      .where(
        and(
          eq(careSchedules.tenantId, ctx.tenantId),
          eq(careSchedules.batchId, task.batchId),
          eq(careSchedules.stepId, task.stepId),
          eq(careSchedules.dueDate, cleanDate),
          ne(careSchedules.id, task.id)
        )
      )

    if (existing) {
      throw new ValidationError({
        dueDate: "errors.care.duplicateDay",
        newDate: "errors.care.duplicateDay",
      })
    }

    const [updated] = await tx
      .update(careSchedules)
      .set({
        status: "postponed",
        dueDate: cleanDate,
        postponedTo: cleanDate,
      })
      .where(eq(careSchedules.id, task.id))
      .returning()

    if (!updated) {
      throw new Error("Failed to update care schedule")
    }

    await writeAudit(tx, ctx, {
      action: "care_schedule.postpone",
      entityType: "care_schedules",
      entityId: task.id,
      before: auditSnapshot(task),
      after: auditSnapshot(updated),
    })

    return {
      id: updated.id,
      status: "postponed",
      dueDate: updated.dueDate,
      postponedTo: cleanDate,
    }
  })
}

/**
 * Skips a care task with a required reason.
 * Locks the care task row FOR UPDATE.
 */
export async function skipCareTask(
  db: Db,
  ctx: TenantContext,
  id: string,
  reason: string
): Promise<{ id: string; status: "skipped"; skipReason: string }> {
  if (
    reason === undefined ||
    reason === null ||
    (typeof reason === "string" && reason.trim() === "")
  ) {
    throw new ValidationError({
      reason: "errors.care.skipReasonRequired",
      skipReason: "errors.care.skipReasonRequired",
    })
  }

  if (typeof reason !== "string" || reason.trim().length > 500) {
    throw new ValidationError({
      reason: "errors.field.range",
      skipReason: "errors.field.range",
    })
  }

  const cleanReason = reason.trim()

  if (!UUID_REGEX.test(id.trim())) {
    throw new NotFoundError("errors.care.notFound")
  }

  return runAsTenant(db, ctx, "care.schedule", async (tx) => {
    const [task] = await tx
      .select()
      .from(careSchedules)
      .where(
        and(
          eq(careSchedules.tenantId, ctx.tenantId),
          eq(careSchedules.id, id.trim())
        )
      )
      .for("update")

    if (!task) {
      throw new NotFoundError("errors.care.notFound")
    }

    if (!canTaskTransition(task.status as CareTaskStatus, "skip")) {
      throw new ConflictError("errors.care.taskClosed")
    }

    const [updated] = await tx
      .update(careSchedules)
      .set({
        status: "skipped",
        skipReason: cleanReason,
      })
      .where(eq(careSchedules.id, task.id))
      .returning()

    if (!updated) {
      throw new Error("Failed to update care schedule")
    }

    await writeAudit(tx, ctx, {
      action: "care_schedule.skip",
      entityType: "care_schedules",
      entityId: task.id,
      before: auditSnapshot(task),
      after: auditSnapshot(updated),
    })

    return {
      id: updated.id,
      status: "skipped",
      skipReason: cleanReason,
    }
  })
}

/**
 * Counts the number of late care tasks for the tenant using the current Algeria date.
 */
export async function countLateCareTasks(
  db: Db | Tx,
  ctx: TenantContext
): Promise<number> {
  checkCareReadPermission(ctx)
  const today = todayInAlgeria()

  return withTx(db, ctx, null, async (tx) => {
    const [row] = await tx
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(careSchedules)
      .innerJoin(productionBatches, eq(careSchedules.batchId, productionBatches.id))
      .where(
        and(
          eq(careSchedules.tenantId, ctx.tenantId),
          lt(careSchedules.dueDate, today),
          inArray(careSchedules.status, ["due", "postponed"]),
          notInArray(productionBatches.status, ["closed", "cancelled"])
        )
      )

    return row?.count ?? 0
  })
}

export type GrowingBatchSummary = {
  id: string
  number: string
  speciesId: string
  speciesName: string
  locationId: string | null
  sownSachets: number
}

/**
 * Selects all growing batches of a given location, along with their sown sachets count
 * (sum of sachets_sown from non-resowing posted sowing operations).
 */
export async function listGrowingBatchesAtLocation(
  db: Db | Tx,
  ctx: TenantContext,
  locationId: string
): Promise<GrowingBatchSummary[]> {
  checkCareReadPermission(ctx)
  if (!UUID_REGEX.test(locationId.trim())) {
    return []
  }

  return withTx(db, ctx, null, async (tx) => {
    const batches = await tx
      .select({
        id: productionBatches.id,
        number: productionBatches.number,
        speciesId: productionBatches.speciesId,
        speciesName: treeSpecies.nameFr,
        locationId: productionBatches.locationId,
      })
      .from(productionBatches)
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          eq(productionBatches.locationId, locationId.trim()),
          inArray(productionBatches.status, ["growing", "quality_review", "ready"])
        )
      )
      .orderBy(asc(productionBatches.number))

    if (batches.length === 0) return []

    const batchIds = batches.map((b) => b.id)
    const sowingOps = await tx
      .select({
        batchId: batchOperations.batchId,
        sachetsSown: batchOperations.sachetsSown,
      })
      .from(batchOperations)
      .where(
        and(
          eq(batchOperations.tenantId, ctx.tenantId),
          inArray(batchOperations.batchId, batchIds),
          eq(batchOperations.type, "sowing"),
          eq(batchOperations.status, "posted"),
          eq(batchOperations.resowing, false)
        )
      )

    const sownMap = new Map<string, number>()
    for (const op of sowingOps) {
      sownMap.set(op.batchId, (sownMap.get(op.batchId) ?? 0) + (op.sachetsSown ?? 0))
    }

    return batches.map((b) => ({
      ...b,
      sownSachets: sownMap.get(b.id) ?? 0,
    }))
  })
}
