import { and, asc, eq, inArray } from "drizzle-orm"

import {
  checkNurseryStock,
  normalizeNurseryLine,
  type NurseryLineKind,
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
import { auditSnapshot } from "../settings/audit-snapshot.ts"
import { type TenantContext } from "../tenant.ts"
import { withTx } from "../care/schedules.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export class NurseryStockNotFoundError extends NotFoundError {
  constructor() {
    super("errors.nurseryStock.notFound")
  }
}

export class NurseryStockAlreadyReversedError extends ValidationError {
  constructor() {
    super({ movementId: "errors.nurseryStock.alreadyReversed" })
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

export async function postNurseryStock(
  db: Db | Tx,
  ctx: TenantContext,
  request: PostNurseryStockRequest
): Promise<PostNurseryStockResult> {
  const idempotencyKey = validateIdempotencyKey(request.idempotencyKey)
  const line = normalizeNurseryLine(request.kind, request)

  return withTx(db, ctx, "batch.approve", async (tx) => {
    // 1. Idempotency check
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
        .select({ id: nurseryStockMovements.id })
        .from(nurseryStockMovements)
        .where(eq(nurseryStockMovements.groupId, existing.groupId))
        .orderBy(asc(nurseryStockMovements.postedAt), asc(nurseryStockMovements.id))
      return {
        groupId: existing.groupId,
        movementIds: rows.map((r) => r.id),
        replayed: true,
      }
    }

    // 2. Reference checks: batch
    const [batch] = await tx
      .select({ id: productionBatches.id, status: productionBatches.status })
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          eq(productionBatches.id, line.batchId)
        )
      )

    if (!batch) {
      throw new ValidationError({ batchId: "errors.field.reference" })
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

    // 4. Plan movements and check balances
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
      checkNurseryStock(srcOnHand, line.qty)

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
      checkNurseryStock(curOnHand, line.qty)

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

      if (line.qty < 0) {
        const absQty = -line.qty
        checkNurseryStock(curOnHand, absQty)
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

  return withTx(db, ctx, "batch.approve", async (tx) => {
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

    // 3. Lock involved nursery_stock rows sorted by location_id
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

    const balanceMap = new Map(lockedBalances.map((b) => [b.locationId, b.onHand]))

    // Check balances for reversal
    for (const m of group) {
      const reversalQty = -m.qty
      const currentOnHand = balanceMap.get(m.locationId) ?? 0
      const nextOnHand = currentOnHand + reversalQty
      if (nextOnHand < 0) {
        checkNurseryStock(currentOnHand, -reversalQty)
      }
      balanceMap.set(m.locationId, nextOnHand)
    }

    // 4. Update balances
    for (const [locId, finalOnHand] of balanceMap.entries()) {
      await tx
        .update(nurseryStock)
        .set({ onHand: finalOnHand })
        .where(
          and(
            eq(nurseryStock.tenantId, ctx.tenantId),
            eq(nurseryStock.batchId, batchId),
            eq(nurseryStock.locationId, locId)
          )
        )
    }

    // 5. Insert reversal movements in ONE new group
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
}
