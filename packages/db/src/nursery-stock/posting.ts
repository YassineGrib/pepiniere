import { and, asc, eq, inArray } from "drizzle-orm"

import {
  checkNurseryStock,
  normalizeNurseryLine,
  NURSERY_LINE_KINDS,
  type NurseryLineKind,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  nurseryStock,
  nurseryStockMovements,
  productionBatches,
  stockLocations,
} from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { type TenantContext } from "../tenant.ts"
import { withTx } from "../care/schedules.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class NurseryStockNotFoundError extends NotFoundError {
  constructor() {
    super("errors.nurseryStock.notFound")
  }
}

export class NurseryStockAlreadyReversedError extends ValidationError {
  readonly fieldErrors: Record<string, string> = {
    movementId: "errors.nurseryStock.alreadyReversed",
  }
  constructor() {
    super({ movementId: "errors.nurseryStock.alreadyReversed" })
  }
}

export class NurseryStockBatchNotReadyError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    batchId: "errors.nurseryStock.batchNotReady",
  }
  constructor() {
    super("errors.nurseryStock.batchNotReady")
  }
}

export class NurseryStockNotReversibleError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    movementId: "errors.nurseryStock.notReversible",
  }
  constructor() {
    super("errors.nurseryStock.notReversible")
  }
}

export class NurseryStockIdempotencyConflictError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    idempotencyKey: "errors.nurseryStock.idempotencyConflict",
  }
  constructor() {
    super("errors.nurseryStock.idempotencyConflict")
  }
}

export type PostNurseryStockRequest = {
  kind: NurseryLineKind | string
  idempotencyKey: string
  batchId: string
  locationId: string
  toLocationId?: string | null
  qty: number
  reason?: string | null
}

export type PostNurseryStockResult = {
  groupId: string
  movementIds: string[]
  replayed: boolean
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

function verifyNurseryPayload(
  groupMovements: (typeof nurseryStockMovements.$inferSelect)[],
  kind: string,
  line: {
    batchId: string
    locationId: string
    toLocationId?: string | null
    qty: number
    reason?: string | null
  }
): boolean {
  if (groupMovements.length === 0) return false
  if (groupMovements.some((m) => m.batchId !== line.batchId)) return false

  const normReason = line.reason ?? null

  if (kind === "transfer") {
    if (groupMovements.length !== 2) return false
    const outMv = groupMovements.find((m) => m.type === "transfer_out")
    const inMv = groupMovements.find((m) => m.type === "transfer_in")
    if (!outMv || !inMv) return false
    return (
      outMv.locationId === line.locationId &&
      outMv.qty === -line.qty &&
      outMv.reason === normReason &&
      inMv.locationId === line.toLocationId &&
      inMv.qty === line.qty &&
      inMv.reason === normReason
    )
  } else if (kind === "loss") {
    if (groupMovements.length !== 1) return false
    const m = groupMovements[0]
    return (
      m?.type === "loss" &&
      m.locationId === line.locationId &&
      m.qty === -line.qty &&
      m.reason === normReason
    )
  } else if (kind === "adjustment") {
    if (groupMovements.length !== 1) return false
    const m = groupMovements[0]
    return (
      m?.type === "adjustment" &&
      m.locationId === line.locationId &&
      m.qty === line.qty &&
      m.reason === normReason
    )
  }
  return false
}

export async function postNurseryStock(
  db: Db | Tx,
  ctx: TenantContext,
  request: PostNurseryStockRequest
): Promise<PostNurseryStockResult> {
  const idempotencyKey = validateIdempotencyKey(request.idempotencyKey)

  // M4 Validate kind against domain NURSERY_LINE_KINDS
  if (
    !request.kind ||
    typeof request.kind !== "string" ||
    !(NURSERY_LINE_KINDS as readonly string[]).includes(request.kind)
  ) {
    throw new ValidationError({ kind: "errors.field.choice" })
  }

  const line = normalizeNurseryLine(request.kind, request)

  try {
    return await withTx(db, ctx, "batch.approve", async (tx) => {
      // 1. Idempotency check inside transaction
      const [existing] = await tx
        .select({ groupId: nurseryStockMovements.groupId })
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, ctx.tenantId),
            eq(nurseryStockMovements.idempotencyKey, idempotencyKey)
          )
        )
        .limit(1)

      if (existing) {
        const rows = await tx
          .select()
          .from(nurseryStockMovements)
          .where(eq(nurseryStockMovements.groupId, existing.groupId))
          .orderBy(asc(nurseryStockMovements.postedAt), asc(nurseryStockMovements.id))

        if (!verifyNurseryPayload(rows, request.kind, line)) {
          throw new NurseryStockIdempotencyConflictError()
        }

        return {
          groupId: existing.groupId,
          movementIds: rows.map((r) => r.id),
          replayed: true,
        }
      }

      // 2. Lock batch row FOR UPDATE FIRST (I1)
      const [batch] = await tx
        .select({ id: productionBatches.id, status: productionBatches.status })
        .from(productionBatches)
        .where(
          and(
            eq(productionBatches.tenantId, ctx.tenantId),
            eq(productionBatches.id, line.batchId)
          )
        )
        .for("update")

      if (!batch) {
        throw new ValidationError({ batchId: "errors.field.reference" })
      }

      if (batch.status !== "ready") {
        throw new NurseryStockBatchNotReadyError()
      }

      // Reference checks: locations
      const targetLocIds = line.toLocationId
        ? [...new Set([line.locationId, line.toLocationId])].sort()
        : [line.locationId]

      const locRows = await tx
        .select({ id: stockLocations.id, active: stockLocations.active })
        .from(stockLocations)
        .where(
          and(
            eq(stockLocations.tenantId, ctx.tenantId),
            inArray(stockLocations.id, targetLocIds)
          )
        )

      const locMap = new Map(locRows.map((l) => [l.id, l]))
      for (const locId of targetLocIds) {
        const l = locMap.get(locId)
        if (!l || !l.active) {
          throw new ValidationError({ locationId: "errors.field.reference" })
        }
      }

      // 3. Lock nursery_stock rows in sorted order (location_id)
      for (const locId of targetLocIds) {
        await tx
          .insert(nurseryStock)
          .values({
            tenantId: ctx.tenantId,
            batchId: line.batchId,
            locationId: locId,
            onHand: 0,
            reserved: 0,
          })
          .onConflictDoNothing({
            target: [nurseryStock.tenantId, nurseryStock.batchId, nurseryStock.locationId],
          })
      }

      const lockedBalances = await tx
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, ctx.tenantId),
            eq(nurseryStock.batchId, line.batchId),
            inArray(nurseryStock.locationId, targetLocIds)
          )
        )
        .orderBy(asc(nurseryStock.locationId))
        .for("update")

      const balanceMap = new Map(lockedBalances.map((b) => [b.locationId, b]))

      // 4. Plan movements and check balances (M2 available = on_hand - reserved)
      type PlannedLine = {
        locationId: string
        type: string
        qty: number
        reason: string | null
      }
      const plannedMovements: PlannedLine[] = []
      const updatedBalances = new Map<string, number>()

      if (request.kind === "transfer") {
        const toLocId = line.toLocationId
        if (!toLocId) {
          throw new ValidationError({ toLocationId: "errors.field.required" })
        }

        const srcBalance = balanceMap.get(line.locationId)
        const srcOnHand = srcBalance?.onHand ?? 0
        const srcReserved = srcBalance?.reserved ?? 0
        const srcAvailable = srcOnHand - srcReserved
        checkNurseryStock(srcAvailable, line.qty)

        const destBalance = balanceMap.get(toLocId)
        const destOnHand = destBalance?.onHand ?? 0

        plannedMovements.push({
          locationId: line.locationId,
          type: "transfer_out",
          qty: -line.qty,
          reason: line.reason,
        })
        plannedMovements.push({
          locationId: toLocId,
          type: "transfer_in",
          qty: line.qty,
          reason: line.reason,
        })

        updatedBalances.set(line.locationId, srcOnHand - line.qty)
        updatedBalances.set(toLocId, destOnHand + line.qty)
      } else if (request.kind === "loss") {
        const curBalance = balanceMap.get(line.locationId)
        const curOnHand = curBalance?.onHand ?? 0
        const curReserved = curBalance?.reserved ?? 0
        const curAvailable = curOnHand - curReserved
        checkNurseryStock(curAvailable, line.qty)

        plannedMovements.push({
          locationId: line.locationId,
          type: "loss",
          qty: -line.qty,
          reason: line.reason,
        })

        updatedBalances.set(line.locationId, curOnHand - line.qty)
      } else if (request.kind === "adjustment") {
        const curBalance = balanceMap.get(line.locationId)
        const curOnHand = curBalance?.onHand ?? 0
        const curReserved = curBalance?.reserved ?? 0
        const curAvailable = curOnHand - curReserved

        if (line.qty < 0) {
          const absQty = -line.qty
          checkNurseryStock(curAvailable, absQty)
        }

        plannedMovements.push({
          locationId: line.locationId,
          type: "adjustment",
          qty: line.qty,
          reason: line.reason,
        })

        updatedBalances.set(line.locationId, curOnHand + line.qty)
      }

      // 5. Update balances
      for (const [locId, newOnHand] of updatedBalances.entries()) {
        await tx
          .update(nurseryStock)
          .set({ onHand: newOnHand })
          .where(
            and(
              eq(nurseryStock.tenantId, ctx.tenantId),
              eq(nurseryStock.batchId, line.batchId),
              eq(nurseryStock.locationId, locId)
            )
          )
      }

      // 6. Insert movements in ONE group
      const groupId = crypto.randomUUID()
      const now = new Date()
      const movementIds: string[] = []

      for (let i = 0; i < plannedMovements.length; i++) {
        const pm = plannedMovements[i]
        if (!pm) continue

        const [inserted] = await tx
          .insert(nurseryStockMovements)
          .values({
            tenantId: ctx.tenantId,
            groupId,
            batchId: line.batchId,
            locationId: pm.locationId,
            type: pm.type,
            qty: pm.qty,
            reason: pm.reason,
            idempotencyKey: i === 0 ? idempotencyKey : null,
            postedAt: now,
            createdBy: ctx.userId,
          })
          .returning({ id: nurseryStockMovements.id })

        if (!inserted) {
          throw new Error("Failed to insert nursery stock movement")
        }
        movementIds.push(inserted.id)
      }

      await writeAudit(tx, ctx, {
        action: "nursery_stock.post",
        entityType: "nursery_stock_movements",
        entityId: groupId,
        after: auditSnapshot({
          groupId,
          kind: request.kind,
          batchId: line.batchId,
          movements: plannedMovements,
        }),
      })

      return {
        groupId,
        movementIds,
        replayed: false,
      }
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      const existingRows = await withTx(db, ctx, "batch.approve", async (tx) => {
        const [ex] = await tx
          .select({ groupId: nurseryStockMovements.groupId })
          .from(nurseryStockMovements)
          .where(
            and(
              eq(nurseryStockMovements.tenantId, ctx.tenantId),
              eq(nurseryStockMovements.idempotencyKey, idempotencyKey)
            )
          )
          .limit(1)

        if (!ex) return null

        return tx
          .select()
          .from(nurseryStockMovements)
          .where(eq(nurseryStockMovements.groupId, ex.groupId))
          .orderBy(asc(nurseryStockMovements.postedAt), asc(nurseryStockMovements.id))
      })

      if (existingRows && existingRows.length > 0) {
        if (!verifyNurseryPayload(existingRows, request.kind, line)) {
          throw new NurseryStockIdempotencyConflictError()
        }
        const firstRow = existingRows[0]
        if (firstRow) {
          return {
            groupId: firstRow.groupId,
            movementIds: existingRows.map((r) => r.id),
            replayed: true,
          }
        }
      }
    }
    throw error
  }
}

export async function reverseNurseryMovement(
  db: Db | Tx,
  ctx: TenantContext,
  id: string,
  reason: string
): Promise<{ groupId: string }> {
  if (reason === undefined || reason === null || (typeof reason === "string" && reason.trim() === "")) {
    throw new ValidationError({ reason: "errors.field.required" })
  }
  if (typeof reason !== "string" || reason.trim().length > 200) {
    throw new ValidationError({ reason: "errors.field.range" })
  }
  const cleanReason = reason.trim()

  if (!UUID_REGEX.test(id.trim())) {
    throw new NurseryStockNotFoundError()
  }

  try {
    return await withTx(db, ctx, "batch.approve", async (tx) => {
      // 1. Find target movement
      const [target] = await tx
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, ctx.tenantId),
            eq(nurseryStockMovements.id, id.trim())
          )
        )

      if (!target) {
        throw new NurseryStockNotFoundError()
      }

      // 2. Find whole group
      const group = await tx
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, ctx.tenantId),
            eq(nurseryStockMovements.groupId, target.groupId)
          )
        )
        .orderBy(asc(nurseryStockMovements.postedAt), asc(nurseryStockMovements.id))

      // I2 Refuse closing write-off (ref_type === "batch") and sales movements (ref_type === "delivery" | "sales_return")
      if (
        group.some(
          (m) =>
            m.refType === "batch" ||
            m.refType === "delivery" ||
            m.refType === "sales_return"
        )
      ) {
        throw new NurseryStockNotReversibleError()
      }

      if (group.some((m) => m.type === "reversal")) {
        throw new NurseryStockAlreadyReversedError()
      }

      const groupIds = group.map((m) => m.id)
      const existingReversals = await tx
        .select({ reversesId: nurseryStockMovements.reversesId })
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, ctx.tenantId),
            inArray(nurseryStockMovements.reversesId, groupIds)
          )
        )

      if (existingReversals.length > 0) {
        throw new NurseryStockAlreadyReversedError()
      }

      // 3. Lock batch row FOR UPDATE FIRST (I1)
      const [batch] = await tx
        .select({ id: productionBatches.id, status: productionBatches.status })
        .from(productionBatches)
        .where(
          and(
            eq(productionBatches.tenantId, ctx.tenantId),
            eq(productionBatches.id, target.batchId)
          )
        )
        .for("update")

      if (!batch) {
        throw new NotFoundError("errors.production.notFound")
      }

      if (batch.status !== "ready") {
        throw new NurseryStockBatchNotReadyError()
      }

      // 4. Lock involved nursery_stock rows sorted by location_id
      const locationIds = [...new Set(group.map((m) => m.locationId))].sort()
      const batchId = target.batchId

      const lockedBalances = await tx
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, ctx.tenantId),
            eq(nurseryStock.batchId, batchId),
            inArray(nurseryStock.locationId, locationIds)
          )
        )
        .orderBy(asc(nurseryStock.locationId))
        .for("update")

      const balanceMap = new Map(
        lockedBalances.map((b) => [b.locationId, { onHand: b.onHand, reserved: b.reserved }])
      )

      // 5. Check balances for reversal (M2 available = on_hand - reserved)
      for (const m of group) {
        const reversalQty = -m.qty
        const b = balanceMap.get(m.locationId)
        const currentOnHand = b?.onHand ?? 0
        const currentReserved = b?.reserved ?? 0
        const available = currentOnHand - currentReserved
        const nextOnHand = currentOnHand + reversalQty

        if (reversalQty < 0) {
          const deduction = -reversalQty
          if (available < deduction) {
            checkNurseryStock(available, deduction)
          }
        }
        balanceMap.set(m.locationId, { onHand: nextOnHand, reserved: currentReserved })
      }

      // 6. Update balances
      for (const [locId, b] of balanceMap.entries()) {
        await tx
          .update(nurseryStock)
          .set({ onHand: b.onHand })
          .where(
            and(
              eq(nurseryStock.tenantId, ctx.tenantId),
              eq(nurseryStock.batchId, batchId),
              eq(nurseryStock.locationId, locId)
            )
          )
      }

      // 7. Insert reversal movements in ONE new group
      const reversalGroupId = crypto.randomUUID()
      const now = new Date()

      for (const m of group) {
        await tx.insert(nurseryStockMovements).values({
          tenantId: ctx.tenantId,
          groupId: reversalGroupId,
          batchId: m.batchId,
          locationId: m.locationId,
          type: "reversal",
          qty: -m.qty,
          reason: cleanReason,
          refType: m.refType,
          refId: m.refId,
          reversesId: m.id,
          postedAt: now,
          createdBy: ctx.userId,
        })
      }

      await writeAudit(tx, ctx, {
        action: "nursery_stock.reverse",
        entityType: "nursery_stock_movements",
        entityId: reversalGroupId,
        after: auditSnapshot({
          reversalGroupId,
          originalGroupId: target.groupId,
          reason: cleanReason,
        }),
      })

      return { groupId: reversalGroupId }
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new NurseryStockAlreadyReversedError()
    }
    throw error
  }
}
