import { and, eq, inArray } from "drizzle-orm"

import {
  can,
  canBatchTransition,
  checkSowingLimit,
  formatScaled,
  normalizeFilling,
  normalizeSowing,
  QTY_SCALE,
  sourceDefaultQuantities,
  ConflictError,
  NotFoundError,
  ValidationError,
  type BatchStatus,
  type FillingInput,
  type SowingInput,
} from "@workspace/domain"

import type { Db } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  batchOperations,
  careSchedules,
  materialLots,
  materials,
  productionBatches,
  sachetTypes,
  seedProfiles,
  stockLocations,
  stockMovements,
} from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { postStock, reverseStock } from "../stock/posting.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { cancelLaborForSource, createLaborEntries } from "../wages/labor.ts"
import { BatchInvalidStatusError } from "./batches.ts"
import { generateCareSchedules } from "../care/schedules.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function hasLaborInput(labor: unknown): boolean {
  if (labor === undefined || labor === null) return false
  if (Array.isArray(labor)) return labor.length > 0
  if (typeof labor === "object") {
    const obj = labor as Record<string, unknown>
    if (Array.isArray(obj.employeeIds) && obj.employeeIds.length > 0) return true
    if (Array.isArray(obj.perWorker) && obj.perWorker.length > 0) return true
    if (Array.isArray(obj.workers) && obj.workers.length > 0) return true
    if (obj.mode === "team" || obj.mode === "per_worker") return true
  }
  return false
}

function isConstraintViolation(error: unknown, name: string): boolean {
  if (!isUniqueViolation(error)) return false
  const err = error as { constraint?: string; cause?: { constraint?: string; message?: string }; message?: string }
  const constraint = err.constraint ?? err.cause?.constraint
  if (constraint === name) return true
  const msg = err.cause?.message ?? err.message
  return typeof msg === "string" && msg.includes(name)
}

function validateIdempotencyKey(key: unknown): string {
  if (key === undefined || key === null || (typeof key === "string" && key.trim() === "")) {
    throw new ValidationError({ idempotencyKey: "errors.field.required" })
  }
  if (typeof key !== "string" || key.trim().length > 100) {
    throw new ValidationError({ idempotencyKey: "errors.field.range" })
  }
  return key.trim()
}

export type AddFillingResult = {
  id: string
  batchId: string
  status: "posted"
  movementGroupId: string
}

export type AddSowingResult = {
  id: string
  batchId: string
  status: "posted"
  movementGroupId: string
}

export type CancelOperationResult = {
  id: string
  status: "cancelled"
  reversalGroupId: string
}

/**
 * Adds a filling operation to a batch.
 * - Automatically advances a draft or planned batch to "in_production".
 * - Posts production_out stock movements for bags and substrate:
 *   - bags qtyMilli = (good + damaged) * 1000 (unit material)
 *   - substrate qtyMilli = substrateQtyMilli from normalizeFilling
 *   - ref: batch_operation/opId, idempotencyKey: `op:${opId}`
 * - Locks the batch row FOR UPDATE first.
 */
export async function addFilling(
  db: Db,
  ctx: TenantContext,
  batchId: string,
  input: FillingInput | unknown
): Promise<AddFillingResult> {
  if (!UUID_REGEX.test(batchId.trim())) {
    throw new NotFoundError("errors.production.notFound")
  }

  const rawInput = (typeof input === "object" && input !== null && !Array.isArray(input))
    ? (input as Record<string, unknown>)
    : {}
  const idempotencyKey = validateIdempotencyKey(rawInput.idempotencyKey)

  try {
    return await runAsTenant(db, ctx, "batch.create", async (tx) => {
      // 0. Replay check
      const [existing] = await tx
        .select({
          id: batchOperations.id,
          batchId: batchOperations.batchId,
          status: batchOperations.status,
          movementGroupId: batchOperations.movementGroupId,
        })
        .from(batchOperations)
        .where(
          and(
            eq(batchOperations.tenantId, ctx.tenantId),
            eq(batchOperations.idempotencyKey, idempotencyKey)
          )
        )
      if (existing) {
        return {
          id: existing.id,
          batchId: existing.batchId,
          status: existing.status as "posted",
          movementGroupId: existing.movementGroupId,
        }
      }

      // 1. Lock batch row FOR UPDATE
      const [batch] = await tx
        .select()
        .from(productionBatches)
        .where(and(eq(productionBatches.tenantId, ctx.tenantId), eq(productionBatches.id, batchId.trim())))
        .for("update")

      if (!batch) {
        throw new NotFoundError("errors.production.notFound")
      }

      if (!canBatchTransition(batch.status as BatchStatus, "add_operation")) {
        throw new BatchInvalidStatusError()
      }

      // 2. Lookup sachet type for normalization
      const [sachetType] = await tx
        .select({ fillWeightG: sachetTypes.fillWeightG })
        .from(sachetTypes)
        .where(and(eq(sachetTypes.tenantId, ctx.tenantId), eq(sachetTypes.id, batch.sachetTypeId)))

      if (!sachetType) {
        throw new ValidationError({ sachetTypeId: "errors.field.reference" })
      }

      const values = normalizeFilling(input, sachetType)

      // 3. Batched reference checks for materials and locations
      const matRows = await tx
        .select({ id: materials.id, category: materials.category, baseUnit: materials.baseUnit })
        .from(materials)
        .where(
          and(
            eq(materials.tenantId, ctx.tenantId),
            inArray(materials.id, [values.bagMaterialId, values.substrateMaterialId])
          )
        )
      const matMap = new Map(matRows.map((m) => [m.id, m]))
      const refErrors: Record<string, string> = {}
      const bagMat = matMap.get(values.bagMaterialId)
      if (!bagMat || bagMat.category !== "bag") {
        refErrors.bagMaterialId = "errors.field.reference"
      } else if (bagMat.baseUnit !== "unit") {
        refErrors.bagMaterialId = "errors.stock.unitMismatch"
      }

      const subMat = matMap.get(values.substrateMaterialId)
      if (!subMat) {
        refErrors.substrateMaterialId = "errors.field.reference"
      } else if (subMat.baseUnit !== "g") {
        refErrors.substrateMaterialId = "errors.stock.unitMismatch"
      }

      const locRows = await tx
        .select({ id: stockLocations.id })
        .from(stockLocations)
        .where(
          and(
            eq(stockLocations.tenantId, ctx.tenantId),
            inArray(stockLocations.id, [values.bagLocationId, values.substrateLocationId])
          )
        )
      const foundLocIds = new Set(locRows.map((l) => l.id))
      if (!foundLocIds.has(values.bagLocationId)) {
        refErrors.bagLocationId = "errors.field.reference"
      }
      if (!foundLocIds.has(values.substrateLocationId)) {
        refErrors.substrateLocationId = "errors.field.reference"
      }

      if (Object.keys(refErrors).length > 0) {
        throw new ValidationError(refErrors)
      }

      // 4. Post stock: production_out lines
      const opId = crypto.randomUUID()
      const totalBags = BigInt(values.goodSachets + values.damagedSachets)
      const bagsQtyMilli = totalBags * 1000n

      const stockLines: unknown[] = [
        {
          materialId: values.bagMaterialId,
          locationId: values.bagLocationId,
          qtyMilli: bagsQtyMilli,
        },
      ]

      if (values.substrateQtyMilli > 0n) {
        stockLines.push({
          materialId: values.substrateMaterialId,
          locationId: values.substrateLocationId,
          qtyMilli: values.substrateQtyMilli,
        })
      }

      let postRes: Awaited<ReturnType<typeof postStock>>
      try {
        postRes = await postStock(
          db,
          ctx,
          {
            kind: "production_out",
            idempotencyKey: `op:${idempotencyKey}`,
            refType: "batch_operation",
            refId: opId,
            lines: stockLines,
          },
          tx
        )
      } catch (err) {
        if (err instanceof ValidationError) {
          const rekeyed: Record<string, string> = {}
          for (const [k, v] of Object.entries(err.fieldErrors)) {
            if (k.startsWith("lines.0.")) {
              rekeyed["bagMaterialId"] = v
            } else if (k.startsWith("lines.1.")) {
              rekeyed["substrateMaterialId"] = v
            } else {
              rekeyed[k] = v
            }
          }
          throw new ValidationError(rekeyed, err.params)
        }
        throw err
      }

      // 5. Insert batch_operation
      const notes = typeof rawInput.notes === "string"
        ? rawInput.notes.trim() || null
        : null

      const [inserted] = await tx
        .insert(batchOperations)
        .values({
          id: opId,
          tenantId: ctx.tenantId,
          batchId: batch.id,
          type: "filling",
          opDate: values.opDate,
          status: "posted",
          movementGroupId: postRes.groupId,
          goodSachets: values.goodSachets,
          damagedSachets: values.damagedSachets,
          bagMaterialId: values.bagMaterialId,
          substrateMaterialId: values.substrateMaterialId,
          substrateQty: formatScaled(values.substrateQtyMilli, QTY_SCALE),
          notes,
          idempotencyKey,
          createdBy: ctx.userId,
        })
        .returning({ id: batchOperations.id })

      if (!inserted) {
        throw new Error("Failed to insert filling operation")
      }

      if (hasLaborInput(rawInput.labor)) {
        if (!can(ctx.permissions, "wages.record")) {
          throw new PermissionDeniedError("wages.record")
        }
        const defaults = sourceDefaultQuantities("filling", {
          goodSachets: values.goodSachets,
          damagedSachets: values.damagedSachets,
        })
        await createLaborEntries(tx, ctx, {
          task: "filling",
          workDate: values.opDate,
          sourceType: "operation",
          sourceId: opId,
          labor: rawInput.labor,
          defaultQuantities: defaults,
        })
      }

      // 6. Automatically move draft or planned batch to in_production
      if (batch.status === "draft" || batch.status === "planned") {
        await tx
          .update(productionBatches)
          .set({ status: "in_production" })
          .where(eq(productionBatches.id, batch.id))
      }

      // 7. Audit
      await writeAudit(tx, ctx, {
        action: "batch_operation.create",
        entityType: "batch_operations",
        entityId: opId,
        after: auditSnapshot({
          id: opId,
          batchId: batch.id,
          type: "filling",
          goodSachets: values.goodSachets,
          damagedSachets: values.damagedSachets,
          substrateQtyMilli: values.substrateQtyMilli.toString(),
        }),
      })

      return {
        id: opId,
        batchId: batch.id,
        status: "posted",
        movementGroupId: postRes.groupId,
      }
    })
  } catch (err) {
    if (isConstraintViolation(err, "batch_operations_idempotency")) {
      const [existing] = await runAsTenant(db, ctx, "batch.create", async (tx) => {
        return tx
          .select({
            id: batchOperations.id,
            batchId: batchOperations.batchId,
            status: batchOperations.status,
            movementGroupId: batchOperations.movementGroupId,
          })
          .from(batchOperations)
          .where(
            and(
              eq(batchOperations.tenantId, ctx.tenantId),
              eq(batchOperations.idempotencyKey, idempotencyKey)
            )
          )
      })
      if (existing) {
        return {
          id: existing.id,
          batchId: existing.batchId,
          status: existing.status as "posted",
          movementGroupId: existing.movementGroupId,
        }
      }
    }
    throw err
  }
}

/**
 * Adds a sowing operation to a batch.
 * - Sowing limit: checked against counts from posted operations under the locked batch row.
 * - Resowing is allowed beyond the filled limit.
 * - Posts production_out stock movement of the chosen seed lot.
 * - Locks the batch row FOR UPDATE first.
 */
export async function addSowing(
  db: Db,
  ctx: TenantContext,
  batchId: string,
  input: SowingInput | unknown
): Promise<AddSowingResult> {
  if (!UUID_REGEX.test(batchId.trim())) {
    throw new NotFoundError("errors.production.notFound")
  }

  const rawInput = (typeof input === "object" && input !== null && !Array.isArray(input))
    ? (input as Record<string, unknown>)
    : {}
  const idempotencyKey = validateIdempotencyKey(rawInput.idempotencyKey)

  try {
    return await runAsTenant(db, ctx, "batch.create", async (tx) => {
      // 0. Replay check
      const [existing] = await tx
        .select({
          id: batchOperations.id,
          batchId: batchOperations.batchId,
          status: batchOperations.status,
          movementGroupId: batchOperations.movementGroupId,
        })
        .from(batchOperations)
        .where(
          and(
            eq(batchOperations.tenantId, ctx.tenantId),
            eq(batchOperations.idempotencyKey, idempotencyKey)
          )
        )
      if (existing) {
        return {
          id: existing.id,
          batchId: existing.batchId,
          status: existing.status as "posted",
          movementGroupId: existing.movementGroupId,
        }
      }

      // 1. Lock batch row FOR UPDATE
      const [batch] = await tx
        .select()
        .from(productionBatches)
        .where(and(eq(productionBatches.tenantId, ctx.tenantId), eq(productionBatches.id, batchId.trim())))
        .for("update")

      if (!batch) {
        throw new NotFoundError("errors.production.notFound")
      }

      const rawResowing =
        typeof input === "object" && input !== null
          ? (input as Record<string, unknown>).resowing
          : undefined
      const isResowing =
        rawResowing === true ||
        (typeof rawResowing === "string" && rawResowing.trim().toLowerCase() === "true")

      const earlyAction = isResowing ? "resow" : "add_operation"
      if (!canBatchTransition(batch.status as BatchStatus, earlyAction)) {
        throw new BatchInvalidStatusError()
      }

      // 2. Read seedProfile for species
      const [profile] = await tx
        .select({
          seedsPerKg: seedProfiles.seedsPerKg,
          seedsPerSachet: seedProfiles.seedsPerSachet,
          germinationDays: seedProfiles.germinationDays,
        })
        .from(seedProfiles)
        .where(and(eq(seedProfiles.tenantId, ctx.tenantId), eq(seedProfiles.speciesId, batch.speciesId)))

      const values = normalizeSowing(input, profile ?? null)

      const action = values.resowing ? "resow" : "add_operation"
      if (!canBatchTransition(batch.status as BatchStatus, action)) {
        throw new BatchInvalidStatusError()
      }

      // 3. Check sowing limit from posted operations under the locked batch row
      const postedOps = await tx
        .select({
          type: batchOperations.type,
          goodSachets: batchOperations.goodSachets,
          sachetsSown: batchOperations.sachetsSown,
          resowing: batchOperations.resowing,
        })
        .from(batchOperations)
        .where(
          and(
            eq(batchOperations.tenantId, ctx.tenantId),
            eq(batchOperations.batchId, batch.id),
            eq(batchOperations.status, "posted")
          )
        )

      let filledGood = 0
      let sown = 0
      for (const op of postedOps) {
        if (op.type === "filling") {
          filledGood += op.goodSachets ?? 0
        } else if (op.type === "sowing" && !op.resowing) {
          sown += op.sachetsSown ?? 0
        }
      }

      checkSowingLimit({
        filledGood,
        sown,
        sachetsSown: values.sachetsSown,
        resowing: values.resowing,
      })

      // 4. Seed lot validation: must belong to a material and be visible for this tenant
      const [lot] = await tx
        .select({
          id: materialLots.id,
          materialId: materialLots.materialId,
        })
        .from(materialLots)
        .where(and(eq(materialLots.tenantId, ctx.tenantId), eq(materialLots.id, values.seedLotId)))

      if (!lot) {
        throw new ValidationError({ seedLotId: "errors.field.reference" })
      }

      const [mat] = await tx
        .select({ id: materials.id, category: materials.category, baseUnit: materials.baseUnit })
        .from(materials)
        .where(and(eq(materials.tenantId, ctx.tenantId), eq(materials.id, lot.materialId)))

      if (!mat || mat.category !== "seed") {
        throw new ValidationError({ seedLotId: "errors.field.reference" })
      }

      if (mat.baseUnit !== "g") {
        throw new ValidationError({ seedLotId: "errors.stock.unitMismatch" })
      }

      const [loc] = await tx
        .select({ id: stockLocations.id })
        .from(stockLocations)
        .where(and(eq(stockLocations.tenantId, ctx.tenantId), eq(stockLocations.id, values.seedLocationId)))

      if (!loc) {
        throw new ValidationError({ seedLocationId: "errors.field.reference" })
      }

      // 5. Post stock production_out of the seed lot
      const opId = crypto.randomUUID()
      let postRes: Awaited<ReturnType<typeof postStock>>
      try {
        postRes = await postStock(
          db,
          ctx,
          {
            kind: "production_out",
            idempotencyKey: `op:${idempotencyKey}`,
            refType: "batch_operation",
            refId: opId,
            lines: [
              {
                materialId: lot.materialId,
                locationId: values.seedLocationId,
                lotId: lot.id,
                qtyMilli: values.seedQtyMilli,
              },
            ],
          },
          tx
        )
      } catch (err) {
        if (err instanceof ValidationError) {
          const rekeyed: Record<string, string> = {}
          for (const [k, v] of Object.entries(err.fieldErrors)) {
            if (k.startsWith("lines.0.")) {
              rekeyed["seedLotId"] = v
            } else {
              rekeyed[k] = v
            }
          }
          throw new ValidationError(rekeyed, err.params)
        }
        throw err
      }

      // 6. Insert batch_operation
      const notes = typeof rawInput.notes === "string"
        ? rawInput.notes.trim() || null
        : null

      const [inserted] = await tx
        .insert(batchOperations)
        .values({
          id: opId,
          tenantId: ctx.tenantId,
          batchId: batch.id,
          type: "sowing",
          opDate: values.opDate,
          status: "posted",
          movementGroupId: postRes.groupId,
          seedLotId: lot.id,
          sachetsSown: values.sachetsSown,
          seedsPerSachet: values.seedsPerSachet,
          seedsUsed: values.seedsUsed,
          seedQty: formatScaled(values.seedQtyMilli, QTY_SCALE),
          resowing: values.resowing,
          notes,
          idempotencyKey,
          createdBy: ctx.userId,
        })
        .returning({ id: batchOperations.id })

      if (!inserted) {
        throw new Error("Failed to insert sowing operation")
      }

      if (hasLaborInput(rawInput.labor)) {
        if (!can(ctx.permissions, "wages.record")) {
          throw new PermissionDeniedError("wages.record")
        }
        const defaults = sourceDefaultQuantities("sowing", {
          sachetsSown: values.sachetsSown,
        })
        await createLaborEntries(tx, ctx, {
          task: "sowing",
          workDate: values.opDate,
          sourceType: "operation",
          sourceId: opId,
          labor: rawInput.labor,
          defaultQuantities: defaults,
        })
      }

      // 7. Update batch status to in_production if draft or planned
      if (batch.status === "draft" || batch.status === "planned") {
        await tx
          .update(productionBatches)
          .set({ status: "in_production" })
          .where(eq(productionBatches.id, batch.id))
      }

      // 8. Generate care schedules if resowing on a growing batch
      if (batch.status === "growing" && values.resowing) {
        await generateCareSchedules(tx, ctx, batch.id, {
          sowingDate: values.opDate,
          resowing: true,
          sourceOperationId: opId,
        })
      }

      // 9. Audit
      await writeAudit(tx, ctx, {
        action: "batch_operation.create",
        entityType: "batch_operations",
        entityId: opId,
        after: auditSnapshot({
          id: opId,
          batchId: batch.id,
          type: "sowing",
          sachetsSown: values.sachetsSown,
          seedsUsed: values.seedsUsed,
          seedQtyMilli: values.seedQtyMilli.toString(),
          resowing: values.resowing,
        }),
      })

      return {
        id: opId,
        batchId: batch.id,
        status: "posted",
        movementGroupId: postRes.groupId,
      }
    })
  } catch (err) {
    if (isConstraintViolation(err, "batch_operations_idempotency")) {
      const [existing] = await runAsTenant(db, ctx, "batch.create", async (tx) => {
        return tx
          .select({
            id: batchOperations.id,
            batchId: batchOperations.batchId,
            status: batchOperations.status,
            movementGroupId: batchOperations.movementGroupId,
          })
          .from(batchOperations)
          .where(
            and(
              eq(batchOperations.tenantId, ctx.tenantId),
              eq(batchOperations.idempotencyKey, idempotencyKey)
            )
          )
      })
      if (existing) {
        return {
          id: existing.id,
          batchId: existing.batchId,
          status: existing.status as "posted",
          movementGroupId: existing.movementGroupId,
        }
      }
    }
    throw err
  }
}

/**
 * Cancels a batch operation:
 * - Reverses the stock movement of its group via reverseStock(..., tx).
 * - Updates operation status to cancelled.
 * - Recomputes counts naturally from remaining posted operations.
 * - Locks operation and batch rows FOR UPDATE.
 */
export async function cancelOperation(
  db: Db,
  ctx: TenantContext,
  operationId: string,
  reason: string
): Promise<CancelOperationResult> {
  if (reason === undefined || reason === null || (typeof reason === "string" && reason.trim() === "")) {
    throw new ValidationError({ reason: "errors.field.required" })
  }
  if (typeof reason !== "string" || reason.trim().length > 200) {
    throw new ValidationError({ reason: "errors.field.range" })
  }
  const cleanReason = reason.trim()

  if (!UUID_REGEX.test(operationId.trim())) {
    throw new NotFoundError("errors.production.notFound")
  }

  if (!can(ctx.permissions, "batch.create") && !can(ctx.permissions, "batch.approve")) {
    throw new PermissionDeniedError("batch.create")
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    // 1. Read operation's batchId WITHOUT lock (R6)
    const [opHeader] = await tx
      .select({ batchId: batchOperations.batchId })
      .from(batchOperations)
      .where(and(eq(batchOperations.tenantId, ctx.tenantId), eq(batchOperations.id, operationId.trim())))

    if (!opHeader) {
      throw new NotFoundError("errors.production.notFound")
    }

    // 2. Lock parent batch row FOR UPDATE (R6)
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(and(eq(productionBatches.tenantId, ctx.tenantId), eq(productionBatches.id, opHeader.batchId)))
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    if (!canBatchTransition(batch.status as BatchStatus, "cancel_operation")) {
      throw new BatchInvalidStatusError()
    }

    // On a GROWING batch, cancelling ANY operation requires batch.approve (R5)
    if (batch.status === "growing") {
      if (!can(ctx.permissions, "batch.approve")) {
        throw new PermissionDeniedError("batch.approve")
      }
    } else {
      // in_production batch: batch.create or batch.approve
      if (!can(ctx.permissions, "batch.create") && !can(ctx.permissions, "batch.approve")) {
        throw new PermissionDeniedError("batch.create")
      }
    }

    // 3. Lock operation row FOR UPDATE and re-check its status (R6)
    const [op] = await tx
      .select()
      .from(batchOperations)
      .where(and(eq(batchOperations.tenantId, ctx.tenantId), eq(batchOperations.id, operationId.trim())))
      .for("update")

    if (!op) {
      throw new NotFoundError("errors.production.notFound")
    }

    if (op.status === "cancelled") {
      throw new ConflictError("errors.stock.alreadyReversed")
    }

    // Invariants check from posted operations (R5)
    const postedOps = await tx
      .select({
        id: batchOperations.id,
        type: batchOperations.type,
        goodSachets: batchOperations.goodSachets,
        sachetsSown: batchOperations.sachetsSown,
        resowing: batchOperations.resowing,
      })
      .from(batchOperations)
      .where(
        and(
          eq(batchOperations.tenantId, ctx.tenantId),
          eq(batchOperations.batchId, batch.id),
          eq(batchOperations.status, "posted")
        )
      )

    // Invariant 1: refuse cancelling a FILLING when (Σ good of posted fillings − this filling's good) < Σ sown (non-resowing posted sowings)
    if (op.type === "filling") {
      let totalGood = 0
      let totalSown = 0
      for (const o of postedOps) {
        if (o.type === "filling") {
          totalGood += o.goodSachets ?? 0
        } else if (o.type === "sowing" && !o.resowing) {
          totalSown += o.sachetsSown ?? 0
        }
      }
      const remainingGood = totalGood - (op.goodSachets ?? 0)
      if (remainingGood < totalSown) {
        throw new ConflictError("errors.production.fillingInUse")
      }
    }

    // Invariant 2: on a growing batch, cancelling the LAST posted non-resowing sowing is refused
    if (batch.status === "growing" && op.type === "sowing" && !op.resowing) {
      const nonResowingSowings = postedOps.filter((o) => o.type === "sowing" && !o.resowing)
      if (nonResowingSowings.length <= 1) {
        throw new ConflictError("errors.production.lastSowing")
      }
    }

    // 4. Find first movement of operation's movement group
    const [firstMovement] = await tx
      .select({ id: stockMovements.id })
      .from(stockMovements)
      .where(eq(stockMovements.groupId, op.movementGroupId))
      .limit(1)

    if (!firstMovement) {
      throw new Error(`Corrupted operation ${op.id}: no movements found for group`)
    }

    // 5. Reverse stock via reverseStock outerTx
    const { groupId: reversalGroupId } = await reverseStock(
      db,
      ctx,
      firstMovement.id,
      cleanReason,
      tx
    )

    await cancelLaborForSource(tx, ctx, "operation", op.id, cleanReason)

    // If sowing operation, cancel its open (due/postponed) tasks in the same transaction (R5)
    if (op.type === "sowing") {
      await tx
        .update(careSchedules)
        .set({
          status: "cancelled",
        })
        .where(
          and(
            eq(careSchedules.tenantId, ctx.tenantId),
            eq(careSchedules.sourceOperationId, op.id),
            inArray(careSchedules.status, ["due", "postponed"])
          )
        )
    }

    // 6. Update operation to cancelled
    const now = new Date()
    await tx
      .update(batchOperations)
      .set({
        status: "cancelled",
        reversalGroupId,
        cancelReason: cleanReason,
        cancelledAt: now,
      })
      .where(eq(batchOperations.id, op.id))

    // 7. Audit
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

    return {
      id: op.id,
      status: "cancelled",
      reversalGroupId,
    }
  })
}
