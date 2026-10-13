import { and, eq, inArray } from "drizzle-orm"

import {
  checkSowingLimit,
  formatScaled,
  normalizeFilling,
  normalizeSowing,
  QTY_SCALE,
  ConflictError,
  NotFoundError,
  ValidationError,
  type FillingInput,
  type SowingInput,
} from "@workspace/domain"

import type { Db } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  batchOperations,
  materialLots,
  materials,
  productionBatches,
  sachetTypes,
  seedProfiles,
  stockLocations,
  stockMovements,
} from "../schema.ts"
import { auditSnapshot } from "../settings/audit-snapshot.ts"
import { postStock, reverseStock } from "../stock/posting.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { BatchInvalidStatusError } from "./batches.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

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

  return runAsTenant(db, ctx, "batch.create", async (tx) => {
    // 1. Lock batch row FOR UPDATE
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(and(eq(productionBatches.tenantId, ctx.tenantId), eq(productionBatches.id, batchId.trim())))
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    if (batch.status === "growing" || batch.status === "cancelled") {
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
      .select({ id: materials.id, category: materials.category })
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
    }
    if (!matMap.has(values.substrateMaterialId)) {
      refErrors.substrateMaterialId = "errors.field.reference"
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

    const postRes = await postStock(
      db,
      ctx,
      {
        kind: "production_out",
        idempotencyKey: `op:${opId}`,
        refType: "batch_operation",
        refId: opId,
        lines: stockLines,
      },
      tx
    )

    // 5. Insert batch_operation
    const notes = typeof (input as Record<string, unknown>)?.notes === "string"
      ? ((input as Record<string, unknown>).notes as string).trim() || null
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
        createdBy: ctx.userId,
      })
      .returning({ id: batchOperations.id })

    if (!inserted) {
      throw new Error("Failed to insert filling operation")
    }

    // 6. Automatically move draft or planned batch to in_production
    if (batch.status !== "in_production") {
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

  return runAsTenant(db, ctx, "batch.create", async (tx) => {
    // 1. Lock batch row FOR UPDATE
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(and(eq(productionBatches.tenantId, ctx.tenantId), eq(productionBatches.id, batchId.trim())))
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    if (batch.status === "growing" || batch.status === "cancelled") {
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
      .select({ id: materials.id, category: materials.category })
      .from(materials)
      .where(and(eq(materials.tenantId, ctx.tenantId), eq(materials.id, lot.materialId)))

    if (!mat || mat.category !== "seed") {
      throw new ValidationError({ seedLotId: "errors.field.reference" })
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
    const postRes = await postStock(
      db,
      ctx,
      {
        kind: "production_out",
        idempotencyKey: `op:${opId}`,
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

    // 6. Insert batch_operation
    const notes = typeof (input as Record<string, unknown>)?.notes === "string"
      ? ((input as Record<string, unknown>).notes as string).trim() || null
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
        createdBy: ctx.userId,
      })
      .returning({ id: batchOperations.id })

    if (!inserted) {
      throw new Error("Failed to insert sowing operation")
    }

    // 7. Update batch status to in_production if draft or planned
    if (batch.status !== "in_production") {
      await tx
        .update(productionBatches)
        .set({ status: "in_production" })
        .where(eq(productionBatches.id, batch.id))
    }

    // 8. Audit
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

  return runAsTenant(db, ctx, "batch.create", async (tx) => {
    // 1. Lock operation row FOR UPDATE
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

    // 2. Lock parent batch row FOR UPDATE
    const [batch] = await tx
      .select()
      .from(productionBatches)
      .where(and(eq(productionBatches.tenantId, ctx.tenantId), eq(productionBatches.id, op.batchId)))
      .for("update")

    if (!batch) {
      throw new NotFoundError("errors.production.notFound")
    }

    if (batch.status === "cancelled") {
      throw new BatchInvalidStatusError()
    }

    // 3. Find first movement of operation's movement group
    const [firstMovement] = await tx
      .select({ id: stockMovements.id })
      .from(stockMovements)
      .where(eq(stockMovements.groupId, op.movementGroupId))
      .limit(1)

    if (!firstMovement) {
      throw new Error(`Corrupted operation ${op.id}: no movements found for group`)
    }

    // 4. Reverse stock via reverseStock outerTx
    const { groupId: reversalGroupId } = await reverseStock(
      db,
      ctx,
      firstMovement.id,
      cleanReason,
      tx
    )

    // 5. Update operation to cancelled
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

    // 6. Audit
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
