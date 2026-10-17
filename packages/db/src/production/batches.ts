import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"

import {
  can,
  formatScaled,
  parseScaled,
  QTY_SCALE,
  ConflictError,
  NotFoundError,
  ValidationError,
  availabilityNeeds,
  canBatchTransition,
  isValidIsoDate,
  normalizeBatch,
  type BatchStatus,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  batchOperations,
  careSchedules,
  germinationCounts,
  materialLots,
  materials,
  materialValuation,
  nurseryStock,
  nurseryStockMovements,
  productionBatches,
  productionRuns,
  qualityChecks,
  sachetTypes,
  seedProfiles,
  soilRecipes,
  stockLocations,
  stockMovements,
  treeSpecies,
} from "../schema.ts"
import { auditSnapshot } from "../settings/audit-snapshot.ts"
import { readPolicies } from "../settings/policies.ts"
import { reverseStock } from "../stock/posting.ts"
import { nextDocumentNumber } from "../purchasing/numbering.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { cancelLaborForSource } from "../wages/labor.ts"
import { generateCareSchedules, withTx } from "../care/schedules.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class BatchHasReservationsError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    batch: "errors.batch.hasReservations",
  }
  constructor() {
    super("errors.batch.hasReservations")
  }
}

export class BatchInvalidStatusError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    status: "errors.production.invalidStatus",
  }
  constructor() {
    super("errors.production.invalidStatus")
  }
}

export class BatchNotEmptyError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    batch: "errors.batch.notEmpty",
  }
  constructor() {
    super("errors.batch.notEmpty")
  }
}

export class BatchNoSowingError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    sowing: "errors.production.noSowing",
  }
  constructor() {
    super("errors.production.noSowing")
  }
}

export function checkBatchReadPermission(ctx: TenantContext): void {
  if (
    !can(ctx.permissions, "batch.create") &&
    !can(ctx.permissions, "batch.approve") &&
    !can(ctx.permissions, "reports.view.production")
  ) {
    throw new PermissionDeniedError("reports.view.production")
  }
}

function canViewFinance(ctx: TenantContext): boolean {
  return can(ctx.permissions, "stock.receive") || can(ctx.permissions, "reports.view.finance")
}

export type ResourceAvailability = {
  needed: string
  available: string
  short: string
}

export type BatchAvailability = {
  substrate: ResourceAvailability
  sachets: ResourceAvailability
  seeds: ResourceAvailability
}

export type PlanBatchResult = {
  id: string
  status: "planned"
  availability: BatchAvailability
}

export type ListBatchesFilter = {
  status?: BatchStatus
  speciesId?: string
}

export type BatchSummaryRow = {
  id: string
  number: string
  speciesId: string
  speciesName: string
  sachetTypeId: string
  sachetTypeName: string
  planned: number
  filledGood: number
  sown: number
  status: BatchStatus
  expectedReadyDate: string | null
}

export type BatchHeader = {
  id: string
  number: string
  speciesId: string
  speciesName: string
  sachetTypeId: string
  sachetTypeName: string
  recipeId: string | null
  recipeName: string | null
  locationId: string | null
  locationName: string | null
  plannedSachets: number
  status: BatchStatus
  expectedReadyDate: string | null
  notes: string | null
  cancelledAt: Date | null
  cancelReason: string | null
  createdAt: Date
  createdBy: string | null
}

export type BatchCounts = {
  filledGood: number
  filledDamaged: number
  sown: number
  resown: number
  germinated?: number | null
}

export type ConsumedMaterial = {
  materialId: string
  materialName: string
  baseUnit: string
  lotId: string
  lotCode: string
  qty: string
  value: string | null
}

export type BatchOperationDetail = {
  id: string
  batchId: string
  type: "filling" | "sowing"
  opDate: string
  status: "posted" | "cancelled"
  movementGroupId: string
  reversalGroupId: string | null
  cancelReason: string | null
  cancelledAt: Date | null
  goodSachets: number | null
  damagedSachets: number | null
  bagMaterialId: string | null
  substrateMaterialId: string | null
  substrateQty: string | null
  seedLotId: string | null
  sachetsSown: number | null
  seedsPerSachet: number | null
  seedsUsed: number | null
  seedQty: string | null
  resowing: boolean
  notes: string | null
  createdAt: Date
  createdBy: string | null
  consumedMaterials: ConsumedMaterial[]
}

export type BatchDetail = BatchHeader & {
  counts: BatchCounts
  operations: BatchOperationDetail[]
}

/**
 * Creates a new production batch in "draft" status.
 * Number generated using policy numbering.batch_format with key "batch".
 */
export async function createBatch(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<{ id: string; number: string }> {
  const values = normalizeBatch(input)

  return runAsTenant(db, ctx, "batch.create", async (tx) => {
    // Reference checks
    const [species] = await tx
      .select({ id: treeSpecies.id, active: treeSpecies.active })
      .from(treeSpecies)
      .where(and(eq(treeSpecies.tenantId, ctx.tenantId), eq(treeSpecies.id, values.speciesId)))
    if (!species || !species.active) {
      throw new ValidationError({ speciesId: "errors.field.reference" })
    }

    const [sachetType] = await tx
      .select({ id: sachetTypes.id, active: sachetTypes.active })
      .from(sachetTypes)
      .where(and(eq(sachetTypes.tenantId, ctx.tenantId), eq(sachetTypes.id, values.sachetTypeId)))
    if (!sachetType || !sachetType.active) {
      throw new ValidationError({ sachetTypeId: "errors.field.reference" })
    }

    if (values.recipeId) {
      const [recipe] = await tx
        .select({ id: soilRecipes.id, status: soilRecipes.status })
        .from(soilRecipes)
        .where(and(eq(soilRecipes.tenantId, ctx.tenantId), eq(soilRecipes.id, values.recipeId)))
      if (!recipe || recipe.status !== "approved") {
        throw new ValidationError({ recipeId: "errors.field.reference" })
      }
    }

    if (values.locationId) {
      const [loc] = await tx
        .select({ id: stockLocations.id })
        .from(stockLocations)
        .where(and(eq(stockLocations.tenantId, ctx.tenantId), eq(stockLocations.id, values.locationId)))
      if (!loc) {
        throw new ValidationError({ locationId: "errors.field.reference" })
      }
    }

    const policies = await readPolicies(tx)
    const pattern = policies["numbering.batch_format"] ?? "NUR-{YYYY}-{#####}"
    const now = new Date()
    const number = await nextDocumentNumber(tx, ctx, "batch", pattern, now)

    const [inserted] = await tx
      .insert(productionBatches)
      .values({
        tenantId: ctx.tenantId,
        number,
        speciesId: values.speciesId,
        sachetTypeId: values.sachetTypeId,
        recipeId: values.recipeId,
        plannedSachets: values.plannedSachets,
        locationId: values.locationId,
        status: "draft",
        expectedReadyDate: values.expectedReadyDate,
        notes: values.notes,
        createdBy: ctx.userId,
      })
      .returning({ id: productionBatches.id, number: productionBatches.number })

    if (!inserted) {
      throw new Error("Failed to insert production batch")
    }

    await writeAudit(tx, ctx, {
      action: "batch.create",
      entityType: "production_batches",
      entityId: inserted.id,
      after: auditSnapshot({
        id: inserted.id,
        number: inserted.number,
        speciesId: values.speciesId,
        sachetTypeId: values.sachetTypeId,
        plannedSachets: values.plannedSachets,
        status: "draft",
      }),
    })

    return inserted
  })
}

/**
 * Updates an existing production batch. Only allowed when draft or planned.
 * Locks the batch row FOR UPDATE.
 */
export async function updateBatch(
  db: Db,
  ctx: TenantContext,
  id: string,
  input: unknown
): Promise<{ id: string; number: string }> {
  if (!UUID_REGEX.test(id.trim())) {
    throw new NotFoundError("errors.production.notFound")
  }

  const values = normalizeBatch(input)

  return runAsTenant(db, ctx, "batch.create", async (tx) => {
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(and(eq(productionBatches.tenantId, ctx.tenantId), eq(productionBatches.id, id.trim())))
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    if (!canBatchTransition(batch.status as BatchStatus, "edit")) {
      throw new BatchInvalidStatusError()
    }

    const [species] = await tx
      .select({ id: treeSpecies.id, active: treeSpecies.active })
      .from(treeSpecies)
      .where(and(eq(treeSpecies.tenantId, ctx.tenantId), eq(treeSpecies.id, values.speciesId)))
    if (!species || !species.active) {
      throw new ValidationError({ speciesId: "errors.field.reference" })
    }

    const [sachetType] = await tx
      .select({ id: sachetTypes.id, active: sachetTypes.active })
      .from(sachetTypes)
      .where(and(eq(sachetTypes.tenantId, ctx.tenantId), eq(sachetTypes.id, values.sachetTypeId)))
    if (!sachetType || !sachetType.active) {
      throw new ValidationError({ sachetTypeId: "errors.field.reference" })
    }

    if (values.recipeId) {
      const [recipe] = await tx
        .select({ id: soilRecipes.id, status: soilRecipes.status })
        .from(soilRecipes)
        .where(and(eq(soilRecipes.tenantId, ctx.tenantId), eq(soilRecipes.id, values.recipeId)))
      if (!recipe || recipe.status !== "approved") {
        throw new ValidationError({ recipeId: "errors.field.reference" })
      }
    }

    if (values.locationId) {
      const [loc] = await tx
        .select({ id: stockLocations.id })
        .from(stockLocations)
        .where(and(eq(stockLocations.tenantId, ctx.tenantId), eq(stockLocations.id, values.locationId)))
      if (!loc) {
        throw new ValidationError({ locationId: "errors.field.reference" })
      }
    }

    await tx
      .update(productionBatches)
      .set({
        speciesId: values.speciesId,
        sachetTypeId: values.sachetTypeId,
        recipeId: values.recipeId,
        plannedSachets: values.plannedSachets,
        locationId: values.locationId,
        expectedReadyDate: values.expectedReadyDate,
        notes: values.notes,
      })
      .where(eq(productionBatches.id, batch.id))

    await writeAudit(tx, ctx, {
      action: "batch.update",
      entityType: "production_batches",
      entityId: batch.id,
      before: auditSnapshot({
        speciesId: batch.speciesId,
        sachetTypeId: batch.sachetTypeId,
        plannedSachets: batch.plannedSachets,
      }),
      after: auditSnapshot({
        speciesId: values.speciesId,
        sachetTypeId: values.sachetTypeId,
        plannedSachets: values.plannedSachets,
      }),
    })

    return { id: batch.id, number: batch.number }
  })
}

/**
 * Transitions a draft batch to "planned" and computes resource availability.
 * Availability check is advisory (never blocks).
 * Locks the batch row FOR UPDATE.
 */
export async function planBatch(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<PlanBatchResult> {
  if (!UUID_REGEX.test(id.trim())) {
    throw new NotFoundError("errors.production.notFound")
  }

  return runAsTenant(db, ctx, "batch.create", async (tx) => {
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(and(eq(productionBatches.tenantId, ctx.tenantId), eq(productionBatches.id, id.trim())))
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    if (!canBatchTransition(batch.status as BatchStatus, "plan")) {
      throw new BatchInvalidStatusError()
    }

    const [st] = await tx
      .select({ fillWeightG: sachetTypes.fillWeightG })
      .from(sachetTypes)
      .where(and(eq(sachetTypes.tenantId, ctx.tenantId), eq(sachetTypes.id, batch.sachetTypeId)))

    const [sp] = await tx
      .select({
        seedsPerKg: seedProfiles.seedsPerKg,
        seedsPerSachet: seedProfiles.seedsPerSachet,
      })
      .from(seedProfiles)
      .where(and(eq(seedProfiles.tenantId, ctx.tenantId), eq(seedProfiles.speciesId, batch.speciesId)))

    const needs = availabilityNeeds({
      plannedSachets: batch.plannedSachets,
      fillWeightG: st?.fillWeightG,
      seedsPerSachet: sp?.seedsPerSachet,
      seedsPerKg: sp?.seedsPerKg,
    })

    // Available substrate (materials that are the OUTPUT material of at least one posted MIXING run)
    const substrateValuations = await tx
      .select({ totalQty: materialValuation.totalQty })
      .from(materials)
      .innerJoin(materialValuation, eq(materials.id, materialValuation.materialId))
      .where(
        and(
          eq(materials.tenantId, ctx.tenantId),
          eq(materials.active, true),
          sql`exists (
            select 1 from ${productionRuns}
            where ${productionRuns.tenantId} = ${ctx.tenantId}
              and ${productionRuns.type} = 'mixing'
              and ${productionRuns.status} = 'posted'
              and ${productionRuns.outputMaterialId} = ${materials.id}
          )`
        )
      )

    let availSubstrateMilli = 0n
    for (const v of substrateValuations) {
      const parsed = parseScaled(v.totalQty, QTY_SCALE)
      if (parsed > 0n) availSubstrateMilli += parsed
    }

    // Available sachets (materials in category 'bag')
    const bagValuations = await tx
      .select({ totalQty: materialValuation.totalQty })
      .from(materials)
      .innerJoin(materialValuation, eq(materials.id, materialValuation.materialId))
      .where(
        and(
          eq(materials.tenantId, ctx.tenantId),
          eq(materials.category, "bag"),
          eq(materials.active, true)
        )
      )

    let availBagsMilli = 0n
    for (const v of bagValuations) {
      const parsed = parseScaled(v.totalQty, QTY_SCALE)
      if (parsed > 0n) availBagsMilli += parsed
    }

    // Available seeds (materials in category 'seed')
    const seedValuations = await tx
      .select({ totalQty: materialValuation.totalQty })
      .from(materials)
      .innerJoin(materialValuation, eq(materials.id, materialValuation.materialId))
      .where(
        and(
          eq(materials.tenantId, ctx.tenantId),
          eq(materials.category, "seed"),
          eq(materials.active, true)
        )
      )

    let availSeedsMilli = 0n
    for (const sm of seedValuations) {
      const parsed = parseScaled(sm.totalQty, QTY_SCALE)
      if (parsed > 0n) availSeedsMilli += parsed
    }

    const substrateNeededMilli = needs.substrateMilli
    const substrateShortMilli =
      substrateNeededMilli > availSubstrateMilli ? substrateNeededMilli - availSubstrateMilli : 0n

    const sachetsNeededMilli = BigInt(needs.sachets) * 1000n
    const sachetsShortMilli =
      sachetsNeededMilli > availBagsMilli ? sachetsNeededMilli - availBagsMilli : 0n

    const seedsNeededMilli = needs.seedMilli ?? 0n
    const seedsShortMilli =
      seedsNeededMilli > availSeedsMilli ? seedsNeededMilli - availSeedsMilli : 0n

    const availability: BatchAvailability = {
      substrate: {
        needed: formatScaled(substrateNeededMilli, QTY_SCALE),
        available: formatScaled(availSubstrateMilli, QTY_SCALE),
        short: formatScaled(substrateShortMilli, QTY_SCALE),
      },
      sachets: {
        needed: formatScaled(sachetsNeededMilli, QTY_SCALE),
        available: formatScaled(availBagsMilli, QTY_SCALE),
        short: formatScaled(sachetsShortMilli, QTY_SCALE),
      },
      seeds: {
        needed: formatScaled(seedsNeededMilli, QTY_SCALE),
        available: formatScaled(availSeedsMilli, QTY_SCALE),
        short: formatScaled(seedsShortMilli, QTY_SCALE),
      },
    }

    await tx
      .update(productionBatches)
      .set({ status: "planned" })
      .where(eq(productionBatches.id, batch.id))

    await writeAudit(tx, ctx, {
      action: "batch.plan",
      entityType: "production_batches",
      entityId: batch.id,
      after: auditSnapshot({ id: batch.id, status: "planned", availability }),
    })

    return {
      id: batch.id,
      status: "planned",
      availability,
    }
  })
}

/**
 * Finishes production on an in_production batch (in_production → growing).
 * Requires at least 1 posted sowing operation.
 * Defaults expectedReadyDate to last sowing date + germinationDays from seedProfile.
 * Locks the batch row FOR UPDATE.
 */
export async function finishProduction(
  db: Db,
  ctx: TenantContext,
  id: string,
  input?: { expectedReadyDate?: string }
): Promise<{ id: string; status: "growing"; expectedReadyDate: string | null }> {
  if (!UUID_REGEX.test(id.trim())) {
    throw new NotFoundError("errors.production.notFound")
  }

  return runAsTenant(db, ctx, "batch.create", async (tx) => {
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(and(eq(productionBatches.tenantId, ctx.tenantId), eq(productionBatches.id, id.trim())))
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    if (!canBatchTransition(batch.status as BatchStatus, "finish")) {
      throw new BatchInvalidStatusError()
    }

    const postedSowings = await tx
      .select()
      .from(batchOperations)
      .where(
        and(
          eq(batchOperations.tenantId, ctx.tenantId),
          eq(batchOperations.batchId, batch.id),
          eq(batchOperations.type, "sowing"),
          eq(batchOperations.status, "posted")
        )
      )
      .orderBy(desc(batchOperations.opDate), desc(batchOperations.createdAt))

    if (postedSowings.length === 0) {
      throw new BatchNoSowingError()
    }

    let readyDate: string | null = null
    if (input?.expectedReadyDate !== undefined && input?.expectedReadyDate !== null) {
      if (typeof input.expectedReadyDate !== "string" || !isValidIsoDate(input.expectedReadyDate.trim())) {
        throw new ValidationError({ expectedReadyDate: "errors.field.date" })
      }
      readyDate = input.expectedReadyDate.trim()
    } else {
      const [profile] = await tx
        .select({ germinationDays: seedProfiles.germinationDays })
        .from(seedProfiles)
        .where(and(eq(seedProfiles.tenantId, ctx.tenantId), eq(seedProfiles.speciesId, batch.speciesId)))

      const lastSowingDateStr = postedSowings[0]?.opDate
      if (lastSowingDateStr && profile?.germinationDays != null && profile.germinationDays > 0) {
        const [yStr, mStr, dStr] = lastSowingDateStr.split("-")
        const y = Number(yStr)
        const m = Number(mStr)
        const d = Number(dStr)
        const dateObj = new Date(Date.UTC(y, m - 1, d))
        dateObj.setUTCDate(dateObj.getUTCDate() + profile.germinationDays)
        readyDate = dateObj.toISOString().slice(0, 10)
      } else {
        readyDate = batch.expectedReadyDate ?? lastSowingDateStr ?? null
      }
    }

    await tx
      .update(productionBatches)
      .set({
        status: "growing",
        expectedReadyDate: readyDate,
      })
      .where(eq(productionBatches.id, batch.id))

    // Generate care schedules from active care programs starting at the first posted non-resowing sowing op date
    const [firstSowing] = await tx
      .select({ opDate: batchOperations.opDate })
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

    const careSowingDate = firstSowing?.opDate ?? postedSowings[0]?.opDate
    if (careSowingDate) {
      await generateCareSchedules(tx, ctx, batch.id, {
        sowingDate: careSowingDate,
        resowing: false,
      })
    }

    await writeAudit(tx, ctx, {
      action: "batch.finish",
      entityType: "production_batches",
      entityId: batch.id,
      after: auditSnapshot({
        id: batch.id,
        status: "growing",
        expectedReadyDate: readyDate,
      }),
    })

    return { id: batch.id, status: "growing", expectedReadyDate: readyDate }
  })
}

async function cancelOpenCareSchedules(tx: Tx, tenantId: string, batchId: string): Promise<void> {
  await tx
    .update(careSchedules)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(careSchedules.tenantId, tenantId),
        eq(careSchedules.batchId, batchId),
        inArray(careSchedules.status, ["due", "postponed"])
      )
    )
}

/**
 * Cancels a batch.
 * - draft/planned: requires batch.create
 * - in_production/growing: requires batch.approve, reverses all posted operations newest first
 * Locks the batch row FOR UPDATE.
 */
export async function cancelBatch(
  db: Db,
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
    throw new NotFoundError("errors.production.notFound")
  }

  if (!can(ctx.permissions, "batch.create") && !can(ctx.permissions, "batch.approve")) {
    throw new PermissionDeniedError("batch.create")
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(and(eq(productionBatches.tenantId, ctx.tenantId), eq(productionBatches.id, id.trim())))
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    const stockRows = await tx
      .select({ onHand: nurseryStock.onHand })
      .from(nurseryStock)
      .where(
        and(
          eq(nurseryStock.tenantId, ctx.tenantId),
          eq(nurseryStock.batchId, batch.id)
        )
      )
      .for("update")

    const totalOnHand = stockRows.reduce((sum, r) => sum + r.onHand, 0)
    if (totalOnHand > 0) {
      throw new BatchNotEmptyError()
    }

    if (!canBatchTransition(batch.status as BatchStatus, "cancel")) {
      throw new BatchInvalidStatusError()
    }

    if (batch.status === "draft" || batch.status === "planned") {
      if (!can(ctx.permissions, "batch.create")) {
        throw new PermissionDeniedError("batch.create")
      }
    } else if (batch.status === "in_production" || batch.status === "growing") {
      if (!can(ctx.permissions, "batch.approve")) {
        throw new PermissionDeniedError("batch.approve")
      }

      const postedOps = await tx
        .select()
        .from(batchOperations)
        .where(
          and(
            eq(batchOperations.tenantId, ctx.tenantId),
            eq(batchOperations.batchId, batch.id),
            eq(batchOperations.status, "posted")
          )
        )
        .orderBy(desc(batchOperations.opDate), desc(batchOperations.createdAt), desc(batchOperations.id))
        .for("update")

      const now = new Date()
      for (const op of postedOps) {
        const [firstMovement] = await tx
          .select({ id: stockMovements.id })
          .from(stockMovements)
          .where(eq(stockMovements.groupId, op.movementGroupId))
          .limit(1)

        if (!firstMovement) {
          throw new Error(`Corrupted operation ${op.id}: no stock movement found`)
        }

        const { groupId: reversalGroupId } = await reverseStock(
          db,
          ctx,
          firstMovement.id,
          cleanReason,
          tx
        )

        await tx
          .update(batchOperations)
          .set({
            status: "cancelled",
            reversalGroupId,
            cancelReason: cleanReason,
            cancelledAt: now,
          })
          .where(eq(batchOperations.id, op.id))

        await writeAudit(tx, ctx, {
          action: "batch_operation.cancel",
          entityType: "batch_operations",
          entityId: op.id,
          after: auditSnapshot({
            id: op.id,
            status: "cancelled",
            reversalGroupId,
            cancelReason: cleanReason,
          }),
        })
      }

      if (postedOps.length > 0) {
        const opIds = postedOps.map((op) => op.id)
        await cancelLaborForSource(tx, ctx, "operation", opIds, cleanReason)
      }
    }

    const now = new Date()

    // Cancel remaining due / postponed care tasks for this batch
    await cancelOpenCareSchedules(tx, ctx.tenantId, batch.id)

    // Automatically cancel any draft quality checks of this batch
    await tx
      .update(qualityChecks)
      .set({
        status: "cancelled",
        cancelReason: "batch cancelled",
      })
      .where(
        and(
          eq(qualityChecks.tenantId, ctx.tenantId),
          eq(qualityChecks.batchId, batch.id),
          eq(qualityChecks.status, "draft")
        )
      )

    // Automatically cancel any draft germination counts of this batch
    const draftGerms = await tx
      .select({ id: germinationCounts.id, notes: germinationCounts.notes })
      .from(germinationCounts)
      .where(
        and(
          eq(germinationCounts.tenantId, ctx.tenantId),
          eq(germinationCounts.batchId, batch.id),
          eq(germinationCounts.status, "draft")
        )
      )

    for (const g of draftGerms) {
      const updatedNotes = g.notes ? `${g.notes} [Annulé: batch cancelled]` : `[Annulé: batch cancelled]`
      await tx
        .update(germinationCounts)
        .set({
          status: "cancelled",
          notes: updatedNotes,
        })
        .where(eq(germinationCounts.id, g.id))
    }

    await tx
      .update(productionBatches)
      .set({
        status: "cancelled",
        cancelledAt: now,
        cancelReason: cleanReason,
      })
      .where(eq(productionBatches.id, batch.id))

    await writeAudit(tx, ctx, {
      action: "batch.cancel",
      entityType: "production_batches",
      entityId: batch.id,
      after: auditSnapshot({
        id: batch.id,
        status: "cancelled",
        cancelReason: cleanReason,
      }),
    })

    return { id: batch.id, status: "cancelled" }
  })
}

/**
 * Lists production batches with summary counts.
 */
export async function listBatches(
  db: Db,
  ctx: TenantContext,
  filter?: ListBatchesFilter
): Promise<BatchSummaryRow[]> {
  checkBatchReadPermission(ctx)

  return runAsTenant(db, ctx, null, async (tx) => {
    const conditions = [eq(productionBatches.tenantId, ctx.tenantId)]
    if (filter?.status) {
      conditions.push(eq(productionBatches.status, filter.status))
    }
    if (filter?.speciesId) {
      conditions.push(eq(productionBatches.speciesId, filter.speciesId))
    }

    const batches = await tx
      .select({
        id: productionBatches.id,
        number: productionBatches.number,
        speciesId: productionBatches.speciesId,
        speciesName: treeSpecies.nameFr,
        sachetTypeId: productionBatches.sachetTypeId,
        sachetTypeName: sachetTypes.name,
        planned: productionBatches.plannedSachets,
        status: productionBatches.status,
        expectedReadyDate: productionBatches.expectedReadyDate,
        createdAt: productionBatches.createdAt,
      })
      .from(productionBatches)
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .innerJoin(sachetTypes, eq(productionBatches.sachetTypeId, sachetTypes.id))
      .where(and(...conditions))
      .orderBy(desc(productionBatches.createdAt), desc(productionBatches.number))

    if (batches.length === 0) {
      return []
    }

    const batchIds = batches.map((b) => b.id)
    const ops = await tx
      .select({
        batchId: batchOperations.batchId,
        type: batchOperations.type,
        goodSachets: batchOperations.goodSachets,
        sachetsSown: batchOperations.sachetsSown,
        resowing: batchOperations.resowing,
      })
      .from(batchOperations)
      .where(
        and(
          eq(batchOperations.tenantId, ctx.tenantId),
          inArray(batchOperations.batchId, batchIds),
          eq(batchOperations.status, "posted")
        )
      )

    const countsMap = new Map<string, { filledGood: number; sown: number }>()
    for (const op of ops) {
      let c = countsMap.get(op.batchId)
      if (!c) {
        c = { filledGood: 0, sown: 0 }
        countsMap.set(op.batchId, c)
      }
      if (op.type === "filling") {
        c.filledGood += op.goodSachets ?? 0
      } else if (op.type === "sowing" && !op.resowing) {
        c.sown += op.sachetsSown ?? 0
      }
    }

    return batches.map((b) => {
      const c = countsMap.get(b.id) ?? { filledGood: 0, sown: 0 }
      return {
        id: b.id,
        number: b.number,
        speciesId: b.speciesId,
        speciesName: b.speciesName,
        sachetTypeId: b.sachetTypeId,
        sachetTypeName: b.sachetTypeName,
        planned: b.planned,
        filledGood: c.filledGood,
        sown: c.sown,
        status: b.status as BatchStatus,
        expectedReadyDate: b.expectedReadyDate,
      }
    })
  })
}

/**
 * Gets detailed batch information including header, counts, and operations with consumed materials.
 */
export async function getBatch(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<BatchDetail> {
  if (!UUID_REGEX.test(id.trim())) {
    throw new NotFoundError("errors.production.notFound")
  }

  checkBatchReadPermission(ctx)

  return runAsTenant(db, ctx, null, async (tx) => {
    const [header] = await tx
      .select({
        id: productionBatches.id,
        number: productionBatches.number,
        speciesId: productionBatches.speciesId,
        speciesName: treeSpecies.nameFr,
        sachetTypeId: productionBatches.sachetTypeId,
        sachetTypeName: sachetTypes.name,
        recipeId: productionBatches.recipeId,
        recipeName: soilRecipes.name,
        locationId: productionBatches.locationId,
        locationName: stockLocations.name,
        plannedSachets: productionBatches.plannedSachets,
        status: productionBatches.status,
        expectedReadyDate: productionBatches.expectedReadyDate,
        notes: productionBatches.notes,
        cancelledAt: productionBatches.cancelledAt,
        cancelReason: productionBatches.cancelReason,
        createdAt: productionBatches.createdAt,
        createdBy: productionBatches.createdBy,
      })
      .from(productionBatches)
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .innerJoin(sachetTypes, eq(productionBatches.sachetTypeId, sachetTypes.id))
      .leftJoin(soilRecipes, eq(productionBatches.recipeId, soilRecipes.id))
      .leftJoin(stockLocations, eq(productionBatches.locationId, stockLocations.id))
      .where(and(eq(productionBatches.tenantId, ctx.tenantId), eq(productionBatches.id, id.trim())))

    if (!header) {
      throw new NotFoundError("errors.production.notFound")
    }

    const ops = await tx
      .select()
      .from(batchOperations)
      .where(and(eq(batchOperations.tenantId, ctx.tenantId), eq(batchOperations.batchId, header.id)))
      .orderBy(asc(batchOperations.opDate), asc(batchOperations.createdAt), asc(batchOperations.id))

    const counts: BatchCounts = {
      filledGood: 0,
      filledDamaged: 0,
      sown: 0,
      resown: 0,
    }

    for (const op of ops) {
      if (op.status === "posted") {
        if (op.type === "filling") {
          counts.filledGood += op.goodSachets ?? 0
          counts.filledDamaged += op.damagedSachets ?? 0
        } else if (op.type === "sowing") {
          if (op.resowing) {
            counts.resown += op.sachetsSown ?? 0
          } else {
            counts.sown += op.sachetsSown ?? 0
          }
        }
      }
    }

    const [latestApprovedGerm] = await tx
      .select({ estimatedGerminated: germinationCounts.estimatedGerminated })
      .from(germinationCounts)
      .where(
        and(
          eq(germinationCounts.tenantId, ctx.tenantId),
          eq(germinationCounts.batchId, header.id),
          eq(germinationCounts.status, "approved")
        )
      )
      .orderBy(
        desc(germinationCounts.countDate),
        desc(germinationCounts.approvedAt),
        desc(germinationCounts.createdAt)
      )
      .limit(1)

    counts.germinated = latestApprovedGerm?.estimatedGerminated ?? null

    const movementGroupIds = ops.map((o) => o.movementGroupId).filter(Boolean)
    const movements = movementGroupIds.length > 0
      ? await tx
          .select({
            id: stockMovements.id,
            groupId: stockMovements.groupId,
            type: stockMovements.type,
            materialId: stockMovements.materialId,
            materialName: materials.name,
            baseUnit: materials.baseUnit,
            lotId: stockMovements.lotId,
            lotCode: materialLots.lotCode,
            qty: stockMovements.qty,
            value: stockMovements.value,
          })
          .from(stockMovements)
          .innerJoin(materials, eq(stockMovements.materialId, materials.id))
          .innerJoin(materialLots, eq(stockMovements.lotId, materialLots.id))
          .where(
            and(
              eq(stockMovements.tenantId, ctx.tenantId),
              inArray(stockMovements.groupId, movementGroupIds),
              eq(stockMovements.type, "production_out")
            )
          )
      : []

    const visibleValues = canViewFinance(ctx)
    const movementsByGroup = new Map<string, ConsumedMaterial[]>()
    for (const m of movements) {
      let list = movementsByGroup.get(m.groupId)
      if (!list) {
        list = []
        movementsByGroup.set(m.groupId, list)
      }
      const rawQtyMilli = parseScaled(m.qty, QTY_SCALE)
      const absQtyMilli = rawQtyMilli < 0n ? -rawQtyMilli : rawQtyMilli
      list.push({
        materialId: m.materialId,
        materialName: m.materialName,
        baseUnit: m.baseUnit,
        lotId: m.lotId,
        lotCode: m.lotCode,
        qty: formatScaled(absQtyMilli, QTY_SCALE),
        value: visibleValues ? (m.value < 0n ? -m.value : m.value).toString() : null,
      })
    }

    const operationDetails: BatchOperationDetail[] = ops.map((o) => ({
      id: o.id,
      batchId: o.batchId,
      type: o.type as "filling" | "sowing",
      opDate: o.opDate,
      status: o.status as "posted" | "cancelled",
      movementGroupId: o.movementGroupId,
      reversalGroupId: o.reversalGroupId,
      cancelReason: o.cancelReason,
      cancelledAt: o.cancelledAt,
      goodSachets: o.goodSachets,
      damagedSachets: o.damagedSachets,
      bagMaterialId: o.bagMaterialId,
      substrateMaterialId: o.substrateMaterialId,
      substrateQty: o.substrateQty,
      seedLotId: o.seedLotId,
      sachetsSown: o.sachetsSown,
      seedsPerSachet: o.seedsPerSachet,
      seedsUsed: o.seedsUsed,
      seedQty: o.seedQty,
      resowing: o.resowing,
      notes: o.notes,
      createdAt: o.createdAt,
      createdBy: o.createdBy,
      consumedMaterials: movementsByGroup.get(o.movementGroupId) ?? [],
    }))

    return {
      id: header.id,
      number: header.number,
      speciesId: header.speciesId,
      speciesName: header.speciesName,
      sachetTypeId: header.sachetTypeId,
      sachetTypeName: header.sachetTypeName,
      recipeId: header.recipeId,
      recipeName: header.recipeName,
      locationId: header.locationId,
      locationName: header.locationName,
      plannedSachets: header.plannedSachets,
      status: header.status as BatchStatus,
      expectedReadyDate: header.expectedReadyDate,
      notes: header.notes,
      cancelledAt: header.cancelledAt,
      cancelReason: header.cancelReason,
      createdAt: header.createdAt,
      createdBy: header.createdBy,
      counts,
      operations: operationDetails,
    }
  })
}

export type CloseBatchOptions = {
  force?: boolean
  note?: string | null
}

/**
 * Closes a production batch.
 * - Requires batch.approve permission.
 * - Batch status must be ready.
 * - ready -> closed when Σ on_hand = 0 across all nursery locations.
 * - else force requires note -> posts loss movements (reason "closing") for every remaining balance, then closed.
 * - without force -> throws errors.batch.notEmpty.
 * Locks batch row, then nursery_stock rows in sorted order.
 */
export async function closeBatch(
  db: Db | Tx,
  ctx: TenantContext,
  batchId: string,
  options?: CloseBatchOptions
): Promise<{ id: string; status: "closed" }> {
  if (!UUID_REGEX.test(batchId.trim())) {
    throw new NotFoundError("errors.production.notFound")
  }

  if (!can(ctx.permissions, "batch.approve")) {
    throw new PermissionDeniedError("batch.approve")
  }

  return withTx(db, ctx, "batch.approve", async (tx) => {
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

    if (!canBatchTransition(batch.status as BatchStatus, "close")) {
      throw new BatchInvalidStatusError()
    }

    // 2. Lock nurseryStock rows FOR UPDATE, sorted by locationId
    const stockRows = await tx
      .select()
      .from(nurseryStock)
      .where(
        and(
          eq(nurseryStock.tenantId, ctx.tenantId),
          eq(nurseryStock.batchId, batch.id)
        )
      )
      .orderBy(asc(nurseryStock.locationId))
      .for("update")

    const totalOnHand = stockRows.reduce((sum, r) => sum + r.onHand, 0)
    const totalReserved = stockRows.reduce((sum, r) => sum + r.reserved, 0)

    if (totalReserved > 0) {
      throw new BatchHasReservationsError()
    }

    if (totalOnHand > 0) {
      if (!options?.force) {
        throw new BatchNotEmptyError()
      }

      const note = options?.note?.trim()
      if (!note) {
        throw new ValidationError({ note: "errors.field.required" })
      }

      // Post loss movements for every remaining balance with onHand > 0
      const rowsToClear = stockRows.filter((r) => r.onHand > 0)
      if (rowsToClear.length > 0) {
        const groupId = crypto.randomUUID()
        const now = new Date()
        const idempotencyKey = `close:${batch.id}`

        for (let i = 0; i < rowsToClear.length; i++) {
          const r = rowsToClear[i]
          if (!r) continue

          await tx.insert(nurseryStockMovements).values({
            tenantId: ctx.tenantId,
            groupId,
            batchId: batch.id,
            locationId: r.locationId,
            type: "loss",
            qty: -r.onHand,
            reason: "closing",
            refType: "batch",
            refId: batch.id,
            idempotencyKey: i === 0 ? idempotencyKey : null,
            postedAt: now,
            createdBy: ctx.userId,
          })

          await tx
            .update(nurseryStock)
            .set({ onHand: 0 })
            .where(eq(nurseryStock.id, r.id))
        }
      }
    }

    // Cancel remaining due / postponed care tasks for this batch
    await cancelOpenCareSchedules(tx, ctx.tenantId, batch.id)

    // Automatically cancel any draft quality checks of this batch
    await tx
      .update(qualityChecks)
      .set({
        status: "cancelled",
        cancelReason: "batch closed",
      })
      .where(
        and(
          eq(qualityChecks.tenantId, ctx.tenantId),
          eq(qualityChecks.batchId, batch.id),
          eq(qualityChecks.status, "draft")
        )
      )

    // Automatically cancel any draft germination counts of this batch
    const draftGerms = await tx
      .select({ id: germinationCounts.id, notes: germinationCounts.notes })
      .from(germinationCounts)
      .where(
        and(
          eq(germinationCounts.tenantId, ctx.tenantId),
          eq(germinationCounts.batchId, batch.id),
          eq(germinationCounts.status, "draft")
        )
      )

    for (const g of draftGerms) {
      const updatedNotes = g.notes ? `${g.notes} [Annulé: batch closed]` : `[Annulé: batch closed]`
      await tx
        .update(germinationCounts)
        .set({
          status: "cancelled",
          notes: updatedNotes,
        })
        .where(eq(germinationCounts.id, g.id))
    }

    const now = new Date()
    const closeNote = options?.note?.trim() || null

    await tx
      .update(productionBatches)
      .set({
        status: "closed",
        closedAt: now,
        closeNote,
      })
      .where(eq(productionBatches.id, batch.id))

    await writeAudit(tx, ctx, {
      action: "batch.close",
      entityType: "production_batches",
      entityId: batch.id,
      after: auditSnapshot({
        id: batch.id,
        status: "closed",
        closedAt: now,
        closeNote,
      }),
    })

    return { id: batch.id, status: "closed" }
  })
}
