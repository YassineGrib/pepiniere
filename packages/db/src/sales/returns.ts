import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"

import {
  can,
  checkReturnQty,
  normalizeReturn,
  releaseSplit,
  returnCredit,
  returnRouting,
  todayInAlgeria,
  ValidationError,
  type ReturnRouting,
} from "@workspace/domain"

import { writeAudit } from "../audit.ts"
import type { Db, Tx } from "../client.ts"
import {
  customers,
  deliveries,
  deliveryItems,
  nurseryStock,
  nurseryStockMovements,
  productionBatches,
  salesItems,
  salesOrders,
  salesReturnItems,
  salesReturns,
  stockLocations,
} from "../schema.ts"
import { auditSnapshot } from "../settings/audit-snapshot.ts"
import { readPolicies } from "../settings/policies.ts"
import {
  PermissionDeniedError,
  type TenantContext,
} from "../tenant.ts"
import {
  assertCanDispatch,
  assertCanReadReturns,
  canViewCosts,
  DeliveryAlreadyReleasedError,
  DeliveryNotDispatchedError,
  DeliveryNotFoundError,
  DeliveryQuarantineLocationError,
  DeliveryQuarantineRequiredError,
  isoDateToDocDate,
  isUuid,
  lockBatchCells,
  readRequestId,
  SalesBatchNotReadyError,
  SalesNotFoundError,
} from "./shared.ts"
import { withTx } from "./payments.ts"

export type ReturnView = {
  id: string
  delivery: { id: string; number: string }
  customer: { id: string; name: string }
  returnDate: string
  reason: string
  routing: ReturnRouting
  creditAmount: bigint
  items: Array<{
    id: string
    deliveryItemId: string
    batchNumber: string
    qty: number
    locationId: string | null
    locationName: string | null
    unitPrice: bigint
    releasedQty: number
    unitCostSnapshot?: bigint | null
  }>
  createdAt: Date
}

async function findReturnByRequestId(
  tx: Tx,
  ctx: TenantContext,
  requestId: string
): Promise<ReturnView | null> {
  const [ret] = await tx
    .select({ id: salesReturns.id })
    .from(salesReturns)
    .where(
      and(
        eq(salesReturns.tenantId, ctx.tenantId),
        eq(salesReturns.requestId, requestId)
      )
    )

  if (!ret) return null
  return loadReturnView(tx, ctx, ret.id)
}

export async function createReturn(
  db: Db | Tx,
  ctx: TenantContext,
  input: unknown
): Promise<ReturnView> {
  assertCanDispatch(ctx)

  const today = todayInAlgeria()
  const normalized = normalizeReturn(input, today)

  const requestId = readRequestId(input)

  return withTx(db, ctx, null, async (tx) => {
    // 1. Plain select delivery
    const [deliv] = await tx
      .select({
        id: deliveries.id,
        orderId: deliveries.orderId,
        deliveryDate: deliveries.deliveryDate,
      })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.id, normalized.deliveryId)
        )
      )

    if (!deliv) {
      throw new DeliveryNotFoundError()
    }

    if (normalized.returnDate < deliv.deliveryDate) {
      throw new ValidationError({ returnDate: "errors.field.range" })
    }

    // 2. Lock sales order FOR UPDATE
    const [order] = await tx
      .select({
        id: salesOrders.id,
        customerId: salesOrders.customerId,
      })
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.tenantId, ctx.tenantId),
          eq(salesOrders.id, deliv.orderId)
        )
      )
      .for("update")

    if (!order) {
      throw new SalesNotFoundError()
    }

    // Idempotency: looked up under the order lock, so a concurrent retry with
    // the same key waits for the first one and then sees its committed return.
    if (requestId) {
      const existing = await findReturnByRequestId(tx, ctx, requestId)
      if (existing) return existing
    }

    // 3. Lock delivery FOR UPDATE and verify status
    const [lockedDelivery] = await tx
      .select({
        id: deliveries.id,
        status: deliveries.status,
      })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.id, deliv.id)
        )
      )
      .for("update")

    if (!lockedDelivery) {
      throw new DeliveryNotFoundError()
    }

    if (
      lockedDelivery.status !== "dispatched" &&
      lockedDelivery.status !== "delivered"
    ) {
      throw new DeliveryNotDispatchedError()
    }

    // 4. Lock delivery items by ID
    const requestedDelItemIds = [
      ...new Set(normalized.items.map((i) => i.deliveryItemId)),
    ].sort()

    const lockedDelItems = await tx
      .select({
        id: deliveryItems.id,
        deliveryId: deliveryItems.deliveryId,
        itemId: deliveryItems.itemId,
        batchId: deliveryItems.batchId,
        qty: deliveryItems.qty,
        returnedQty: deliveryItems.returnedQty,
        unitCostSnapshot: deliveryItems.unitCostSnapshot,
      })
      .from(deliveryItems)
      .where(
        and(
          eq(deliveryItems.tenantId, ctx.tenantId),
          eq(deliveryItems.deliveryId, lockedDelivery.id),
          inArray(deliveryItems.id, requestedDelItemIds)
        )
      )
      .orderBy(asc(deliveryItems.id))
      .for("update")

    const delItemMap = new Map(lockedDelItems.map((d) => [d.id, d]))
    for (let i = 0; i < normalized.items.length; i++) {
      const item = normalized.items[i]
      if (!item || !delItemMap.has(item.deliveryItemId)) {
        throw new ValidationError({
          [`items.${i}.deliveryItemId`]: "errors.field.reference",
        })
      }
    }

    // 5. Lock corresponding sales items by position
    const salesItemIds = [
      ...new Set(lockedDelItems.map((di) => di.itemId)),
    ].sort()

    const lockedSalesItems = await tx
      .select({
        id: salesItems.id,
        unitPrice: salesItems.unitPrice,
        returnedQty: salesItems.returnedQty,
        position: salesItems.position,
      })
      .from(salesItems)
      .where(
        and(
          eq(salesItems.tenantId, ctx.tenantId),
          inArray(salesItems.id, salesItemIds)
        )
      )
      .orderBy(asc(salesItems.position))
      .for("update")

    const salesItemMap = new Map(lockedSalesItems.map((s) => [s.id, s]))

    // 6. Check return quantities per item
    for (let i = 0; i < normalized.items.length; i++) {
      const item = normalized.items[i]
      if (!item) continue
      const delItem = delItemMap.get(item.deliveryItemId)
      if (!delItem) continue
      checkReturnQty(item.qty, delItem.qty, delItem.returnedQty, i)
    }

    // 7. Lock batch cells FOR UPDATE
    const batchIds = [...new Set(lockedDelItems.map((di) => di.batchId))]
    const { batches } = await lockBatchCells(tx, ctx, batchIds)

    // 8. Routing determination per policy and batch status
    const policies = await readPolicies(tx)
    const returnsPolicy = policies["sales.returns_go_to"]

    // Routing follows each batch's status; a return mixing closed and open
    // batches is refused so nursery stock is never posted into a closed batch.
    const routings = new Set(
      batchIds.map((bId) =>
        returnRouting(returnsPolicy, batches.get(bId)?.status ?? "closed")
      )
    )
    if (routings.size !== 1) {
      throw new SalesBatchNotReadyError()
    }
    const [routing] = [...routings] as [ReturnRouting]

    // 9. Location checks per routing
    const requestedLocIds = [
      ...new Set(normalized.items.map((i) => i.locationId).filter(Boolean)),
    ] as string[]

    const locRows =
      requestedLocIds.length > 0
        ? await tx
            .select({
              id: stockLocations.id,
              type: stockLocations.type,
              active: stockLocations.active,
            })
            .from(stockLocations)
            .where(
              and(
                eq(stockLocations.tenantId, ctx.tenantId),
                inArray(stockLocations.id, requestedLocIds)
              )
            )
        : []

    const locMap = new Map(locRows.map((l) => [l.id, l]))

    for (let i = 0; i < normalized.items.length; i++) {
      const item = normalized.items[i]
      if (!item) continue

      if (routing === "discard") {
        // Discard routing ignores locations
      } else {
        if (!item.locationId) {
          throw new ValidationError({
            [`items.${i}.locationId`]: "errors.field.required",
          })
        }
        const loc = locMap.get(item.locationId)
        if (!loc || !loc.active) {
          throw new ValidationError({
            [`items.${i}.locationId`]: "errors.field.reference",
          })
        }
        if (routing === "stock" && loc.type === "quarantine") {
          throw new DeliveryQuarantineLocationError()
        }
        if (routing === "quality_review" && loc.type !== "quarantine") {
          throw new DeliveryQuarantineRequiredError()
        }
      }
    }

    // 10. Compute credit
    const itemsWithPrices = normalized.items.map((item) => {
      const delItem = delItemMap.get(item.deliveryItemId)
      const sItem = delItem ? salesItemMap.get(delItem.itemId) : undefined
      const unitPrice = sItem ? sItem.unitPrice : 0n
      return { qty: item.qty, unitPrice }
    })
    const creditAmount = returnCredit(itemsWithPrices, normalized.creditAmount)

    // 11. Insert sales_returns
    const [salesReturn] = await tx
      .insert(salesReturns)
      .values({
        tenantId: ctx.tenantId,
        deliveryId: lockedDelivery.id,
        customerId: order.customerId,
        returnDate: normalized.returnDate,
        reason: normalized.reason,
        routing,
        creditAmount,
        requestId: requestId ?? null,
        createdBy: ctx.userId,
      })
      .returning()

    if (!salesReturn) {
      throw new Error("Failed to insert sales return")
    }

    const movementGroupId = crypto.randomUUID()
    const returnDateObj = isoDateToDocDate(normalized.returnDate)

    for (const item of normalized.items) {
      const delItem = delItemMap.get(item.deliveryItemId)
      if (!delItem) continue
      const sItem = salesItemMap.get(delItem.itemId)
      const unitPrice = sItem ? sItem.unitPrice : 0n
      const locId = routing === "discard" ? null : item.locationId

      const [returnItem] = await tx
        .insert(salesReturnItems)
        .values({
          tenantId: ctx.tenantId,
          returnId: salesReturn.id,
          deliveryItemId: delItem.id,
          batchId: delItem.batchId,
          locationId: locId,
          qty: item.qty,
          unitPrice,
          unitCostSnapshot: delItem.unitCostSnapshot,
          releasedQty: 0,
          createdBy: ctx.userId,
        })
        .returning()

      if (!returnItem) {
        throw new Error("Failed to insert sales return item")
      }

      // Incremental updates: several delivery lines (beds) can share one
      // order line, so never write back an in-memory total.
      await tx
        .update(deliveryItems)
        .set({
          returnedQty: sql`${deliveryItems.returnedQty} + ${item.qty}`,
        })
        .where(eq(deliveryItems.id, delItem.id))

      if (sItem) {
        await tx
          .update(salesItems)
          .set({
            returnedQty: sql`${salesItems.returnedQty} + ${item.qty}`,
          })
          .where(eq(salesItems.id, sItem.id))
      }

      // If routing !== discard, post return movement & update nursery stock
      if (routing !== "discard" && locId) {
        await tx.insert(nurseryStockMovements).values({
          tenantId: ctx.tenantId,
          groupId: movementGroupId,
          batchId: delItem.batchId,
          locationId: locId,
          type: "return",
          qty: item.qty,
          refType: "sales_return",
          refId: salesReturn.id,
          idempotencyKey: `return:${returnItem.id}`,
          postedAt: returnDateObj,
          createdBy: ctx.userId,
        })

        await tx
          .insert(nurseryStock)
          .values({
            tenantId: ctx.tenantId,
            batchId: delItem.batchId,
            locationId: locId,
            onHand: item.qty,
            reserved: 0,
          })
          .onConflictDoUpdate({
            target: [
              nurseryStock.tenantId,
              nurseryStock.batchId,
              nurseryStock.locationId,
            ],
            set: {
              onHand: sql`${nurseryStock.onHand} + ${item.qty}`,
            },
          })
      }
    }

    await writeAudit(tx, ctx, {
      action: "sales_return.create",
      entityType: "sales_returns",
      entityId: salesReturn.id,
      after: auditSnapshot(salesReturn),
    })

    return loadReturnView(tx, ctx, salesReturn.id)
  })
}

export async function releaseReturnItem(
  db: Db | Tx,
  ctx: TenantContext,
  input: {
    returnItemId: string
    healthyQty: number
    toLocationId: string
    lossCause?: string
    requestId?: string
  }
): Promise<ReturnView> {
  if (!can(ctx.permissions, "quality.approve")) {
    throw new PermissionDeniedError("quality.approve")
  }
  if (!isUuid(input.returnItemId)) {
    throw new DeliveryNotFoundError()
  }

  return withTx(db, ctx, null, async (tx) => {
    // 1. Plain select return item + return
    const [row] = await tx
      .select({
        returnItemId: salesReturnItems.id,
        returnId: salesReturnItems.returnId,
        batchId: salesReturnItems.batchId,
        locationId: salesReturnItems.locationId,
        qty: salesReturnItems.qty,
        releasedQty: salesReturnItems.releasedQty,
        routing: salesReturns.routing,
      })
      .from(salesReturnItems)
      .innerJoin(salesReturns, eq(salesReturnItems.returnId, salesReturns.id))
      .where(
        and(
          eq(salesReturnItems.tenantId, ctx.tenantId),
          eq(salesReturnItems.id, input.returnItemId)
        )
      )

    if (!row) {
      throw new DeliveryNotFoundError()
    }

    if (row.routing !== "quality_review") {
      throw new DeliveryNotFoundError()
    }

    if (row.releasedQty >= row.qty) {
      throw new DeliveryAlreadyReleasedError()
    }

    if (!row.locationId) {
      throw new DeliveryNotFoundError()
    }

    // 2. Validate healthyQty and loss
    const { healthy, loss } = releaseSplit(row.qty, input.healthyQty)

    if (loss > 0) {
      const allowedCauses = ["disease", "drought", "pests", "damage", "other"]
      if (!input.lossCause || !allowedCauses.includes(input.lossCause)) {
        throw new ValidationError({ lossCause: "errors.field.choice" })
      }
    }

    // 3. Target location validation
    if (healthy > 0) {
      if (!isUuid(input.toLocationId)) {
        throw new ValidationError({ toLocationId: "errors.field.reference" })
      }
      const [toLoc] = await tx
        .select({
          id: stockLocations.id,
          type: stockLocations.type,
          active: stockLocations.active,
        })
        .from(stockLocations)
        .where(
          and(
            eq(stockLocations.tenantId, ctx.tenantId),
            eq(stockLocations.id, input.toLocationId)
          )
        )

      if (!toLoc || !toLoc.active) {
        throw new ValidationError({ toLocationId: "errors.field.reference" })
      }
      if (toLoc.type === "quarantine") {
        throw new DeliveryQuarantineLocationError()
      }
    }

    // 4. Lock batch cells FOR UPDATE and check batch ready & quarantine on-hand
    const { batches, cells } = await lockBatchCells(tx, ctx, [row.batchId])
    const batch = batches.get(row.batchId)
    if (!batch || batch.status !== "ready") {
      throw new SalesBatchNotReadyError()
    }

    // Re-read the return item under lock: a concurrent release of the same
    // line may have committed between the plain read and the batch lock.
    const [lockedItem] = await tx
      .select({ releasedQty: salesReturnItems.releasedQty })
      .from(salesReturnItems)
      .where(
        and(
          eq(salesReturnItems.tenantId, ctx.tenantId),
          eq(salesReturnItems.id, row.returnItemId)
        )
      )
      .for("update")
    if (!lockedItem) {
      throw new DeliveryNotFoundError()
    }
    if (lockedItem.releasedQty >= row.qty) {
      throw new DeliveryAlreadyReleasedError()
    }

    const batchCells = cells.get(row.batchId) ?? []
    const quarantineCell = batchCells.find(
      (c) => c.locationId === row.locationId
    )
    const availableOnHand = quarantineCell ? quarantineCell.onHand : 0

    if (availableOnHand < row.qty) {
      throw new ValidationError(
        { qty: "errors.nurseryStock.insufficient" },
        { available: availableOnHand }
      )
    }

    // 5. Post stock movements
    const movementGroupId = crypto.randomUUID()
    const now = new Date()

    if (healthy > 0) {
      // transfer_out from quarantine
      await tx.insert(nurseryStockMovements).values({
        tenantId: ctx.tenantId,
        groupId: movementGroupId,
        batchId: row.batchId,
        locationId: row.locationId,
        type: "transfer_out",
        qty: -healthy,
        refType: "sales_return",
        refId: row.returnId,
        idempotencyKey: `release-out:${row.returnItemId}`,
        postedAt: now,
        createdBy: ctx.userId,
      })

      // transfer_in to target location
      await tx.insert(nurseryStockMovements).values({
        tenantId: ctx.tenantId,
        groupId: movementGroupId,
        batchId: row.batchId,
        locationId: input.toLocationId,
        type: "transfer_in",
        qty: healthy,
        refType: "sales_return",
        refId: row.returnId,
        idempotencyKey: `release-in:${row.returnItemId}`,
        postedAt: now,
        createdBy: ctx.userId,
      })

      // Update nursery stock for quarantine
      await tx
        .update(nurseryStock)
        .set({
          onHand: sql`${nurseryStock.onHand} - ${healthy}`,
        })
        .where(
          and(
            eq(nurseryStock.tenantId, ctx.tenantId),
            eq(nurseryStock.batchId, row.batchId),
            eq(nurseryStock.locationId, row.locationId)
          )
        )

      // Update nursery stock for destination
      await tx
        .insert(nurseryStock)
        .values({
          tenantId: ctx.tenantId,
          batchId: row.batchId,
          locationId: input.toLocationId,
          onHand: healthy,
          reserved: 0,
        })
        .onConflictDoUpdate({
          target: [
            nurseryStock.tenantId,
            nurseryStock.batchId,
            nurseryStock.locationId,
          ],
          set: {
            onHand: sql`${nurseryStock.onHand} + ${healthy}`,
          },
        })
    }

    if (loss > 0) {
      await tx.insert(nurseryStockMovements).values({
        tenantId: ctx.tenantId,
        groupId: movementGroupId,
        batchId: row.batchId,
        locationId: row.locationId,
        type: "loss",
        qty: -loss,
        reason: `return:${input.lossCause}`,
        refType: "sales_return",
        refId: row.returnId,
        idempotencyKey: `release-loss:${row.returnItemId}`,
        postedAt: now,
        createdBy: ctx.userId,
      })

      await tx
        .update(nurseryStock)
        .set({
          onHand: sql`${nurseryStock.onHand} - ${loss}`,
        })
        .where(
          and(
            eq(nurseryStock.tenantId, ctx.tenantId),
            eq(nurseryStock.batchId, row.batchId),
            eq(nurseryStock.locationId, row.locationId)
          )
        )
    }

    // 6. Update releasedQty on sales_return_items
    await tx
      .update(salesReturnItems)
      .set({
        releasedQty: row.qty,
      })
      .where(eq(salesReturnItems.id, row.returnItemId))

    // 7. Write audit
    await writeAudit(tx, ctx, {
      action: "sales_return.release",
      entityType: "sales_returns",
      entityId: row.returnId,
      after: auditSnapshot({
        returnItemId: row.returnItemId,
        healthy,
        loss,
        lossCause: input.lossCause ?? null,
      }),
    })

    return loadReturnView(tx, ctx, row.returnId)
  })
}

export async function getReturn(
  db: Db | Tx,
  ctx: TenantContext,
  id: string
): Promise<ReturnView> {
  assertCanReadReturns(ctx)
  if (!isUuid(id)) {
    throw new DeliveryNotFoundError()
  }

  return withTx(db, ctx, null, (tx) => loadReturnView(tx, ctx, id))
}

/**
 * Loads a return view inside the caller's transaction, without a read check:
 * the write that just ran (create needs delivery.approve, release needs
 * quality.approve) already authorised the caller.
 */
async function loadReturnView(
  tx: Tx,
  ctx: TenantContext,
  id: string
): Promise<ReturnView> {
  const [row] = await tx
    .select({
      id: salesReturns.id,
      deliveryId: salesReturns.deliveryId,
      deliveryNumber: deliveries.number,
      customerId: salesReturns.customerId,
      customerName: customers.name,
      returnDate: salesReturns.returnDate,
      reason: salesReturns.reason,
      routing: salesReturns.routing,
      creditAmount: salesReturns.creditAmount,
      createdAt: salesReturns.createdAt,
    })
    .from(salesReturns)
    .innerJoin(deliveries, eq(salesReturns.deliveryId, deliveries.id))
    .innerJoin(customers, eq(salesReturns.customerId, customers.id))
    .where(
      and(
        eq(salesReturns.tenantId, ctx.tenantId),
        eq(salesReturns.id, id)
      )
    )

  if (!row) {
    throw new DeliveryNotFoundError()
  }

  const itemRows = await tx
    .select({
      id: salesReturnItems.id,
      deliveryItemId: salesReturnItems.deliveryItemId,
      batchNumber: productionBatches.number,
      qty: salesReturnItems.qty,
      locationId: salesReturnItems.locationId,
      locationName: stockLocations.name,
      unitPrice: salesReturnItems.unitPrice,
      releasedQty: salesReturnItems.releasedQty,
      unitCostSnapshot: salesReturnItems.unitCostSnapshot,
    })
    .from(salesReturnItems)
    .innerJoin(
      productionBatches,
      eq(salesReturnItems.batchId, productionBatches.id)
    )
    .leftJoin(
      stockLocations,
      eq(salesReturnItems.locationId, stockLocations.id)
    )
    .where(
      and(
        eq(salesReturnItems.tenantId, ctx.tenantId),
        eq(salesReturnItems.returnId, row.id)
      )
    )
    .orderBy(asc(salesReturnItems.id))

  const showCosts = canViewCosts(ctx)

  const items = itemRows.map((it) => {
    const base: {
      id: string
      deliveryItemId: string
      batchNumber: string
      qty: number
      locationId: string | null
      locationName: string | null
      unitPrice: bigint
      releasedQty: number
      unitCostSnapshot?: bigint | null
    } = {
      id: it.id,
      deliveryItemId: it.deliveryItemId,
      batchNumber: it.batchNumber,
      qty: it.qty,
      locationId: it.locationId,
      locationName: it.locationName ?? null,
      unitPrice: it.unitPrice,
      releasedQty: it.releasedQty,
    }
    if (showCosts) {
      base.unitCostSnapshot = it.unitCostSnapshot
    }
    return base
  })

  return {
    id: row.id,
    delivery: { id: row.deliveryId, number: row.deliveryNumber },
    customer: { id: row.customerId, name: row.customerName },
    returnDate: row.returnDate,
    reason: row.reason,
    routing: row.routing as ReturnRouting,
    creditAmount: row.creditAmount,
    items,
    createdAt: row.createdAt,
  }
}

export async function listReturns(
  db: Db | Tx,
  ctx: TenantContext,
  filter?: { customerId?: string; pendingRelease?: boolean }
): Promise<ReturnView[]> {
  assertCanReadReturns(ctx)
  if (filter?.customerId && !isUuid(filter.customerId)) {
    return []
  }

  return withTx(db, ctx, null, async (tx) => {
    const conditions = [eq(salesReturns.tenantId, ctx.tenantId)]

    if (filter?.customerId) {
      conditions.push(eq(salesReturns.customerId, filter.customerId))
    }

    if (filter?.pendingRelease) {
      conditions.push(eq(salesReturns.routing, "quality_review"))
      conditions.push(
        sql`exists (
          select 1 from ${salesReturnItems}
          where ${salesReturnItems.tenantId} = ${ctx.tenantId}
            and ${salesReturnItems.returnId} = ${salesReturns.id}
            and ${salesReturnItems.releasedQty} < ${salesReturnItems.qty}
        )`
      )
    }

    const returnRows = await tx
      .select({
        id: salesReturns.id,
        deliveryId: salesReturns.deliveryId,
        deliveryNumber: deliveries.number,
        customerId: salesReturns.customerId,
        customerName: customers.name,
        returnDate: salesReturns.returnDate,
        reason: salesReturns.reason,
        routing: salesReturns.routing,
        creditAmount: salesReturns.creditAmount,
        createdAt: salesReturns.createdAt,
      })
      .from(salesReturns)
      .innerJoin(deliveries, eq(salesReturns.deliveryId, deliveries.id))
      .innerJoin(customers, eq(salesReturns.customerId, customers.id))
      .where(and(...conditions))
      .orderBy(desc(salesReturns.returnDate), desc(salesReturns.createdAt))

    if (returnRows.length === 0) {
      return []
    }

    const returnIds = returnRows.map((r) => r.id)

    const itemRows = await tx
      .select({
        id: salesReturnItems.id,
        returnId: salesReturnItems.returnId,
        deliveryItemId: salesReturnItems.deliveryItemId,
        batchNumber: productionBatches.number,
        qty: salesReturnItems.qty,
        locationId: salesReturnItems.locationId,
        locationName: stockLocations.name,
        unitPrice: salesReturnItems.unitPrice,
        releasedQty: salesReturnItems.releasedQty,
        unitCostSnapshot: salesReturnItems.unitCostSnapshot,
      })
      .from(salesReturnItems)
      .innerJoin(
        productionBatches,
        eq(salesReturnItems.batchId, productionBatches.id)
      )
      .leftJoin(
        stockLocations,
        eq(salesReturnItems.locationId, stockLocations.id)
      )
      .where(
        and(
          eq(salesReturnItems.tenantId, ctx.tenantId),
          inArray(salesReturnItems.returnId, returnIds)
        )
      )
      .orderBy(asc(salesReturnItems.id))

    const showCosts = canViewCosts(ctx)

    const itemsByReturnId = new Map<
      string,
      Array<{
        id: string
        deliveryItemId: string
        batchNumber: string
        qty: number
        locationId: string | null
        locationName: string | null
        unitPrice: bigint
        releasedQty: number
        unitCostSnapshot?: bigint | null
      }>
    >()

    for (const it of itemRows) {
      const list = itemsByReturnId.get(it.returnId) ?? []
      const base: {
        id: string
        deliveryItemId: string
        batchNumber: string
        qty: number
        locationId: string | null
        locationName: string | null
        unitPrice: bigint
        releasedQty: number
        unitCostSnapshot?: bigint | null
      } = {
        id: it.id,
        deliveryItemId: it.deliveryItemId,
        batchNumber: it.batchNumber,
        qty: it.qty,
        locationId: it.locationId,
        locationName: it.locationName ?? null,
        unitPrice: it.unitPrice,
        releasedQty: it.releasedQty,
      }
      if (showCosts) {
        base.unitCostSnapshot = it.unitCostSnapshot
      }
      list.push(base)
      itemsByReturnId.set(it.returnId, list)
    }

    return returnRows.map((r) => ({
      id: r.id,
      delivery: { id: r.deliveryId, number: r.deliveryNumber },
      customer: { id: r.customerId, name: r.customerName },
      returnDate: r.returnDate,
      reason: r.reason,
      routing: r.routing as ReturnRouting,
      creditAmount: r.creditAmount,
      items: itemsByReturnId.get(r.id) ?? [],
      createdAt: r.createdAt,
    }))
  })
}
