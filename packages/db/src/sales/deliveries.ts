import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"

import {
  canDeliveryTransition,
  checkDeliveryRemaining,
  consumeOnDispatch,
  deriveOrderStatus,
  normalizeDelivery,
  pickable,
  todayInAlgeria,
  isValidIsoDate,
  ValidationError,
  type DeliveryStatus,
  type OrderStatus,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  customers,
  deliveries,
  deliveryItems,
  invoices,
  nurseryStock,
  nurseryStockMovements,
  productionBatches,
  salesItems,
  salesOrders,
  salesReservations,
  stockLocations,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { auditSnapshot } from "../settings/audit-snapshot.ts"
import { readPolicies } from "../settings/policies.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { loadUserNames } from "../users/names.ts"
import { nextDocumentNumber } from "../purchasing/numbering.ts"
import { getBatchUnitCost } from "../costing/batch-cost.ts"
import {
  isUuid,
  readRequestId,
  assertCanDispatch,
  assertCanPrepareDelivery,
  assertCanReadSales,
  canViewCosts,
  DeliveryAlreadyDispatchedError,
  DeliveryBadTransitionError,
  DeliveryNotEditableError,
  DeliveryNotFoundError,
  DeliveryQuarantineLocationError,
  isoDateToDocDate,
  lockBatchCells,
  SalesBatchNotReadyError,
  SalesNotFoundError,
} from "./shared.ts"

export type DeliveryItemView = {
  id: string
  itemId: string
  batchId: string
  batchNumber: string
  speciesNameAr: string
  speciesNameFr: string
  locationId: string
  locationName: string
  qty: number
  unitPrice: bigint
  returnedQty: number
  unitCostSnapshot?: bigint | null
}

export type DeliveryDetail = {
  id: string
  number: string
  status: DeliveryStatus
  deliveryDate: string
  recipient: string | null
  vehicle: string | null
  driver: string | null
  notes: string | null
  order: { id: string; number: string; status: OrderStatus }
  customer: { id: string; name: string }
  items: DeliveryItemView[]
  preparedAt: Date | null
  preparedBy: string | null
  preparedByName: string | null
  dispatchedAt: Date | null
  dispatchedBy: string | null
  dispatchedByName: string | null
  receivedAt: Date | null
  receivedByName: string | null
  cancelledAt: Date | null
  cancelReason: string | null
  invoice: { id: string; number: string } | null
  pickOptions: Array<{
    itemId: string
    locationId: string
    locationName: string
    pickable: number
  }>
}

/**
 * Loads the complete delivery detail view within a transaction.
 */
async function loadDeliveryDetail(
  tx: Tx,
  ctx: TenantContext,
  deliveryId: string
): Promise<DeliveryDetail> {
  const [row] = await tx
    .select({
      id: deliveries.id,
      number: deliveries.number,
      status: deliveries.status,
      deliveryDate: deliveries.deliveryDate,
      recipient: deliveries.recipient,
      vehicle: deliveries.vehicle,
      driver: deliveries.driver,
      notes: deliveries.notes,
      preparedAt: deliveries.preparedAt,
      preparedBy: deliveries.preparedBy,
      dispatchedAt: deliveries.dispatchedAt,
      dispatchedBy: deliveries.dispatchedBy,
      receivedAt: deliveries.receivedAt,
      receivedBy: deliveries.receivedBy,
      receivedByName: deliveries.receivedByName,
      cancelledAt: deliveries.cancelledAt,
      cancelReason: deliveries.cancelReason,
      orderId: deliveries.orderId,
      orderNumber: salesOrders.number,
      orderStatus: salesOrders.status,
      customerId: salesOrders.customerId,
      customerName: customers.name,
    })
    .from(deliveries)
    .innerJoin(salesOrders, eq(deliveries.orderId, salesOrders.id))
    .innerJoin(customers, eq(salesOrders.customerId, customers.id))
    .where(
      and(
        eq(deliveries.tenantId, ctx.tenantId),
        eq(deliveries.id, deliveryId)
      )
    )

  if (!row) {
    throw new DeliveryNotFoundError()
  }

  // Load delivery items
  const itemRows = await tx
    .select({
      id: deliveryItems.id,
      itemId: deliveryItems.itemId,
      batchId: deliveryItems.batchId,
      batchNumber: productionBatches.number,
      speciesNameAr: treeSpecies.nameAr,
      speciesNameFr: treeSpecies.nameFr,
      locationId: deliveryItems.locationId,
      locationName: stockLocations.name,
      qty: deliveryItems.qty,
      unitPrice: salesItems.unitPrice,
      returnedQty: deliveryItems.returnedQty,
      unitCostSnapshot: deliveryItems.unitCostSnapshot,
    })
    .from(deliveryItems)
    .innerJoin(salesItems, eq(deliveryItems.itemId, salesItems.id))
    .innerJoin(productionBatches, eq(deliveryItems.batchId, productionBatches.id))
    .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
    .innerJoin(stockLocations, eq(deliveryItems.locationId, stockLocations.id))
    .where(
      and(
        eq(deliveryItems.tenantId, ctx.tenantId),
        eq(deliveryItems.deliveryId, deliveryId)
      )
    )
    .orderBy(asc(deliveryItems.createdAt), asc(deliveryItems.id))

  const showCosts = canViewCosts(ctx)
  const items: DeliveryItemView[] = itemRows.map((it) => {
    const itemView: DeliveryItemView = {
      id: it.id,
      itemId: it.itemId,
      batchId: it.batchId,
      batchNumber: it.batchNumber,
      speciesNameAr: it.speciesNameAr,
      speciesNameFr: it.speciesNameFr,
      locationId: it.locationId,
      locationName: it.locationName,
      qty: it.qty,
      unitPrice: BigInt(it.unitPrice),
      returnedQty: it.returnedQty,
    }
    if (showCosts) {
      itemView.unitCostSnapshot =
        it.unitCostSnapshot !== null && it.unitCostSnapshot !== undefined
          ? BigInt(it.unitCostSnapshot)
          : null
    }
    return itemView
  })

  // Load issued invoice if any
  const [inv] = await tx
    .select({
      id: invoices.id,
      number: invoices.number,
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.tenantId, ctx.tenantId),
        eq(invoices.deliveryId, deliveryId),
        eq(invoices.status, "issued")
      )
    )
    .limit(1)

  // Pick options for draft / prepared deliveries
  const pickOptions: DeliveryDetail["pickOptions"] = []
  if (row.status === "draft" || row.status === "prepared") {
    const orderLines = await tx
      .select({
        id: salesItems.id,
        batchId: salesItems.batchId,
      })
      .from(salesItems)
      .where(
        and(
          eq(salesItems.tenantId, ctx.tenantId),
          eq(salesItems.orderId, row.orderId)
        )
      )

    if (orderLines.length > 0) {
      const orderBatchIds = [...new Set(orderLines.map((l) => l.batchId))]
      const stockRows = await tx
        .select({
          batchId: nurseryStock.batchId,
          locationId: nurseryStock.locationId,
          locationName: stockLocations.name,
          locationType: stockLocations.type,
          active: stockLocations.active,
          onHand: nurseryStock.onHand,
          reserved: nurseryStock.reserved,
        })
        .from(nurseryStock)
        .innerJoin(stockLocations, eq(nurseryStock.locationId, stockLocations.id))
        .where(
          and(
            eq(nurseryStock.tenantId, ctx.tenantId),
            inArray(nurseryStock.batchId, orderBatchIds),
            eq(stockLocations.active, true),
            sql`${stockLocations.type} <> 'quarantine'`
          )
        )

      const lineItemIds = orderLines.map((l) => l.id)
      const resRows = await tx
        .select({
          itemId: salesReservations.itemId,
          locationId: salesReservations.locationId,
          qty: salesReservations.qty,
        })
        .from(salesReservations)
        .where(
          and(
            eq(salesReservations.tenantId, ctx.tenantId),
            inArray(salesReservations.itemId, lineItemIds)
          )
        )

      for (const line of orderLines) {
        const batchStocks = stockRows.filter((s) => s.batchId === line.batchId)
        for (const stock of batchStocks) {
          const own =
            resRows.find(
              (r) => r.itemId === line.id && r.locationId === stock.locationId
            )?.qty ?? 0
          const pickableQty = pickable(stock, own)
          if (pickableQty > 0) {
            pickOptions.push({
              itemId: line.id,
              locationId: stock.locationId,
              locationName: stock.locationName,
              pickable: pickableQty,
            })
          }
        }
      }
    }
  }

  const userNames = await loadUserNames(tx, [row.dispatchedBy, row.preparedBy])

  return {
    id: row.id,
    number: row.number,
    status: row.status as DeliveryStatus,
    deliveryDate: row.deliveryDate,
    recipient: row.recipient,
    vehicle: row.vehicle,
    driver: row.driver,
    notes: row.notes,
    order: {
      id: row.orderId,
      number: row.orderNumber,
      status: row.orderStatus as OrderStatus,
    },
    customer: {
      id: row.customerId,
      name: row.customerName,
    },
    items,
    preparedAt: row.preparedAt,
    preparedBy: row.preparedBy,
    preparedByName: row.preparedBy ? (userNames.get(row.preparedBy) ?? null) : null,
    dispatchedAt: row.dispatchedAt,
    dispatchedBy: row.dispatchedBy,
    dispatchedByName: row.dispatchedBy ? (userNames.get(row.dispatchedBy) ?? null) : null,
    receivedAt: row.receivedAt,
    receivedByName: row.receivedByName,
    cancelledAt: row.cancelledAt,
    cancelReason: row.cancelReason,
    invoice: inv ? { id: inv.id, number: inv.number } : null,
    pickOptions,
  }
}

/**
 * Locks a delivery's order and then the delivery itself, in the global lock
 * order (sales_orders → deliveries). The order id comes from a plain read and
 * is re-checked once the delivery is locked.
 */
async function lockOrderThenDelivery(
  tx: Tx,
  ctx: TenantContext,
  id: string
): Promise<{ id: string; orderId: string; status: string }> {
  const [plain] = await tx
    .select({ orderId: deliveries.orderId })
    .from(deliveries)
    .where(and(eq(deliveries.tenantId, ctx.tenantId), eq(deliveries.id, id)))

  if (!plain) {
    throw new DeliveryNotFoundError()
  }

  const [order] = await tx
    .select({ id: salesOrders.id })
    .from(salesOrders)
    .where(
      and(
        eq(salesOrders.tenantId, ctx.tenantId),
        eq(salesOrders.id, plain.orderId)
      )
    )
    .for("update")

  if (!order) {
    throw new SalesNotFoundError()
  }

  const [del] = await tx
    .select({
      id: deliveries.id,
      orderId: deliveries.orderId,
      status: deliveries.status,
    })
    .from(deliveries)
    .where(and(eq(deliveries.tenantId, ctx.tenantId), eq(deliveries.id, id)))
    .for("update")

  if (!del || del.orderId !== order.id) {
    throw new DeliveryNotFoundError()
  }

  return del
}

/**
 * Creates a new delivery note in draft status.
 */
export async function createDelivery(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<DeliveryDetail> {
  assertCanPrepareDelivery(ctx)

  const requestId = readRequestId(input) ?? null
  const norm = normalizeDelivery(input, todayInAlgeria())

  return runAsTenant(db, ctx, null, async (tx) => {
    // 1. Lock sales order FOR UPDATE
    const [order] = await tx
      .select({
        id: salesOrders.id,
        status: salesOrders.status,
      })
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.tenantId, ctx.tenantId),
          eq(salesOrders.id, norm.orderId)
        )
      )
      .for("update")

    if (!order) {
      throw new SalesNotFoundError()
    }

    // Idempotency under the order lock: a concurrent retry with the same key
    // waits here and then sees the committed delivery.
    if (requestId) {
      const [found] = await tx
        .select({ id: deliveries.id })
        .from(deliveries)
        .where(
          and(
            eq(deliveries.tenantId, ctx.tenantId),
            eq(deliveries.requestId, requestId)
          )
        )
      if (found) {
        return loadDeliveryDetail(tx, ctx, found.id)
      }
    }

    if (order.status !== "confirmed" && order.status !== "partially_delivered") {
      throw new DeliveryBadTransitionError()
    }

    // 2. Lock sales items by position FOR UPDATE
    const orderItems = await tx
      .select({
        id: salesItems.id,
        batchId: salesItems.batchId,
        qty: salesItems.qty,
        dispatchedQty: salesItems.dispatchedQty,
      })
      .from(salesItems)
      .where(
        and(
          eq(salesItems.tenantId, ctx.tenantId),
          eq(salesItems.orderId, norm.orderId)
        )
      )
      .orderBy(asc(salesItems.position))
      .for("update")

    const itemMap = new Map(orderItems.map((i) => [i.id, i]))

    for (let i = 0; i < norm.items.length; i++) {
      const it = norm.items[i]
      if (!it || !itemMap.has(it.itemId)) {
        throw new ValidationError({ [`items.${i}.itemId`]: "errors.field.reference" })
      }
    }

    // 3. Batched reference checks for locations
    const targetLocIds = [...new Set(norm.items.map((i) => i.locationId))].sort()
    const locRows = await tx
      .select({
        id: stockLocations.id,
        active: stockLocations.active,
        type: stockLocations.type,
      })
      .from(stockLocations)
      .where(
        and(
          eq(stockLocations.tenantId, ctx.tenantId),
          inArray(stockLocations.id, targetLocIds)
        )
      )

    const locMap = new Map(locRows.map((l) => [l.id, l]))
    for (let i = 0; i < norm.items.length; i++) {
      const it = norm.items[i]
      if (!it) continue
      const l = locMap.get(it.locationId)
      if (!l || !l.active) {
        throw new ValidationError({ [`items.${i}.locationId`]: "errors.field.reference" })
      }
      if (l.type === "quarantine") {
        throw new DeliveryQuarantineLocationError()
      }
    }

    // 4. VR-SAL-02 Check delivery remaining
    const pendingRows = await tx
      .select({
        itemId: deliveryItems.itemId,
        qty: sql<number>`coalesce(sum(${deliveryItems.qty}), 0)::int`,
      })
      .from(deliveryItems)
      .innerJoin(deliveries, eq(deliveryItems.deliveryId, deliveries.id))
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.orderId, norm.orderId),
          inArray(deliveries.status, ["draft", "prepared"])
        )
      )
      .groupBy(deliveryItems.itemId)

    const pendingMap = new Map(pendingRows.map((p) => [p.itemId, Number(p.qty)]))

    const linesMap = new Map<string, { qty: number; dispatched: number; pendingOther: number }>()
    for (const oi of orderItems) {
      linesMap.set(oi.id, {
        qty: oi.qty,
        dispatched: oi.dispatchedQty,
        pendingOther: pendingMap.get(oi.id) ?? 0,
      })
    }

    checkDeliveryRemaining(norm.items, linesMap)

    // 5. Generate document number (counter last)
    const policies = await readPolicies(tx)
    const pattern = policies["numbering.delivery_format"]
    const deliveryNumber = await nextDocumentNumber(
      tx,
      ctx,
      "delivery",
      pattern,
      isoDateToDocDate(norm.deliveryDate)
    )

    // 6. Insert delivery
    const [del] = await tx
      .insert(deliveries)
      .values({
        tenantId: ctx.tenantId,
        number: deliveryNumber,
        orderId: norm.orderId,
        status: "draft",
        deliveryDate: norm.deliveryDate,
        recipient: norm.recipient,
        vehicle: norm.vehicle,
        driver: norm.driver,
        notes: norm.notes,
        requestId,
      })
      .returning({ id: deliveries.id })

    if (!del) {
      throw new Error("Failed to insert delivery")
    }

    // 7. Insert delivery items
    for (const item of norm.items) {
      const orderItem = itemMap.get(item.itemId)
      if (!orderItem) continue
      await tx.insert(deliveryItems).values({
        tenantId: ctx.tenantId,
        deliveryId: del.id,
        itemId: item.itemId,
        batchId: orderItem.batchId,
        locationId: item.locationId,
        qty: item.qty,
        returnedQty: 0,
      })
    }

    await writeAudit(tx, ctx, {
      action: "delivery.create",
      entityType: "deliveries",
      entityId: del.id,
      after: auditSnapshot({
        id: del.id,
        number: deliveryNumber,
        orderId: norm.orderId,
        deliveryDate: norm.deliveryDate,
        itemsCount: norm.items.length,
      }),
    })

    return loadDeliveryDetail(tx, ctx, del.id)
  })
}

/**
 * Updates an existing draft or prepared delivery.
 */
export async function updateDelivery(
  db: Db,
  ctx: TenantContext,
  id: string,
  input: unknown
): Promise<DeliveryDetail> {
  assertCanPrepareDelivery(ctx)
  if (!isUuid(id)) {
    throw new DeliveryNotFoundError()
  }
  const norm = normalizeDelivery(input, todayInAlgeria())

  return runAsTenant(db, ctx, null, async (tx) => {
    // 1. Lock order then delivery (global lock order: sales_orders → deliveries)
    const del = await lockOrderThenDelivery(tx, ctx, id)

    if (del.status !== "draft" && del.status !== "prepared") {
      throw new DeliveryNotEditableError()
    }

    // 3. Lock sales items FOR UPDATE
    const orderItems = await tx
      .select({
        id: salesItems.id,
        batchId: salesItems.batchId,
        qty: salesItems.qty,
        dispatchedQty: salesItems.dispatchedQty,
      })
      .from(salesItems)
      .where(
        and(
          eq(salesItems.tenantId, ctx.tenantId),
          eq(salesItems.orderId, del.orderId)
        )
      )
      .orderBy(asc(salesItems.position))
      .for("update")

    const itemMap = new Map(orderItems.map((i) => [i.id, i]))
    for (let i = 0; i < norm.items.length; i++) {
      const it = norm.items[i]
      if (!it || !itemMap.has(it.itemId)) {
        throw new ValidationError({ [`items.${i}.itemId`]: "errors.field.reference" })
      }
    }

    // 4. Batched reference checks for locations
    const targetLocIds = [...new Set(norm.items.map((i) => i.locationId))].sort()
    const locRows = await tx
      .select({
        id: stockLocations.id,
        active: stockLocations.active,
        type: stockLocations.type,
      })
      .from(stockLocations)
      .where(
        and(
          eq(stockLocations.tenantId, ctx.tenantId),
          inArray(stockLocations.id, targetLocIds)
        )
      )

    const locMap = new Map(locRows.map((l) => [l.id, l]))
    for (let i = 0; i < norm.items.length; i++) {
      const it = norm.items[i]
      if (!it) continue
      const l = locMap.get(it.locationId)
      if (!l || !l.active) {
        throw new ValidationError({ [`items.${i}.locationId`]: "errors.field.reference" })
      }
      if (l.type === "quarantine") {
        throw new DeliveryQuarantineLocationError()
      }
    }

    // 5. Check remaining (excluding this delivery)
    const pendingRows = await tx
      .select({
        itemId: deliveryItems.itemId,
        qty: sql<number>`coalesce(sum(${deliveryItems.qty}), 0)::int`,
      })
      .from(deliveryItems)
      .innerJoin(deliveries, eq(deliveryItems.deliveryId, deliveries.id))
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.orderId, del.orderId),
          sql`${deliveries.id} <> ${del.id}`,
          inArray(deliveries.status, ["draft", "prepared"])
        )
      )
      .groupBy(deliveryItems.itemId)

    const pendingMap = new Map(pendingRows.map((p) => [p.itemId, Number(p.qty)]))
    const linesMap = new Map<string, { qty: number; dispatched: number; pendingOther: number }>()
    for (const oi of orderItems) {
      linesMap.set(oi.id, {
        qty: oi.qty,
        dispatched: oi.dispatchedQty,
        pendingOther: pendingMap.get(oi.id) ?? 0,
      })
    }

    checkDeliveryRemaining(norm.items, linesMap)

    // 6. Update delivery fields
    await tx
      .update(deliveries)
      .set({
        deliveryDate: norm.deliveryDate,
        recipient: norm.recipient,
        vehicle: norm.vehicle,
        driver: norm.driver,
        notes: norm.notes,
        updatedAt: new Date(),
      })
      .where(eq(deliveries.id, del.id))

    // 7. Replace delivery items
    await tx.delete(deliveryItems).where(eq(deliveryItems.deliveryId, del.id))

    for (const item of norm.items) {
      const orderItem = itemMap.get(item.itemId)
      if (!orderItem) continue
      await tx.insert(deliveryItems).values({
        tenantId: ctx.tenantId,
        deliveryId: del.id,
        itemId: item.itemId,
        batchId: orderItem.batchId,
        locationId: item.locationId,
        qty: item.qty,
        returnedQty: 0,
      })
    }

    await writeAudit(tx, ctx, {
      action: "delivery.update",
      entityType: "deliveries",
      entityId: del.id,
      after: auditSnapshot({
        id: del.id,
        deliveryDate: norm.deliveryDate,
        itemsCount: norm.items.length,
      }),
    })

    return loadDeliveryDetail(tx, ctx, del.id)
  })
}

/**
 * Prepares a draft delivery for dispatch.
 */
export async function prepareDelivery(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<DeliveryDetail> {
  assertCanPrepareDelivery(ctx)
  if (!isUuid(id)) {
    throw new DeliveryNotFoundError()
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    const [del] = await tx
      .select({
        id: deliveries.id,
        status: deliveries.status,
      })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.id, id)
        )
      )
      .for("update")

    if (!del) {
      throw new DeliveryNotFoundError()
    }

    if (!canDeliveryTransition(del.status as DeliveryStatus, "prepared")) {
      throw new DeliveryBadTransitionError()
    }

    await tx
      .update(deliveries)
      .set({
        status: "prepared",
        preparedAt: new Date(),
        preparedBy: ctx.userId,
        updatedAt: new Date(),
      })
      .where(eq(deliveries.id, del.id))

    await writeAudit(tx, ctx, {
      action: "delivery.prepare",
      entityType: "deliveries",
      entityId: del.id,
    })

    return loadDeliveryDetail(tx, ctx, del.id)
  })
}

/**
 * Dispatches a delivery, freezing live cost snapshots and posting sale movements.
 */
export async function dispatchDelivery(
  db: Db,
  ctx: TenantContext,
  id: string,
  input: { dispatchDate?: string }
): Promise<DeliveryDetail> {
  assertCanDispatch(ctx)
  if (!isUuid(id)) {
    throw new DeliveryNotFoundError()
  }
  // Validate the date before taking any lock.
  const dispatchDateStr = input.dispatchDate ?? todayInAlgeria()
  if (!isValidIsoDate(dispatchDateStr) || dispatchDateStr > todayInAlgeria()) {
    throw new ValidationError({ dispatchDate: "errors.field.range" })
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    // 1. Plain select delivery -> get orderId
    const [target] = await tx
      .select({
        id: deliveries.id,
        orderId: deliveries.orderId,
      })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.id, id)
        )
      )

    if (!target) {
      throw new DeliveryNotFoundError()
    }

    // 2. Lock sales_orders FOR UPDATE
    const [order] = await tx
      .select({
        id: salesOrders.id,
        status: salesOrders.status,
        orderDate: salesOrders.orderDate,
      })
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.tenantId, ctx.tenantId),
          eq(salesOrders.id, target.orderId)
        )
      )
      .for("update")

    if (!order) {
      throw new SalesNotFoundError()
    }

    if (dispatchDateStr < order.orderDate) {
      throw new ValidationError({ dispatchDate: "errors.field.range" })
    }

    // 3. Lock delivery FOR UPDATE
    const [del] = await tx
      .select({
        id: deliveries.id,
        status: deliveries.status,
      })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.id, target.id)
        )
      )
      .for("update")

    if (!del) {
      throw new DeliveryNotFoundError()
    }

    if (del.status === "dispatched" || del.status === "delivered") {
      throw new DeliveryAlreadyDispatchedError()
    }
    if (!canDeliveryTransition(del.status as DeliveryStatus, "dispatched")) {
      throw new DeliveryBadTransitionError()
    }

    // 4. Lock order's sales_items by position FOR UPDATE
    const orderItems = await tx
      .select({
        id: salesItems.id,
        batchId: salesItems.batchId,
        qty: salesItems.qty,
        dispatchedQty: salesItems.dispatchedQty,
        reservedQty: salesItems.reservedQty,
      })
      .from(salesItems)
      .where(
        and(
          eq(salesItems.tenantId, ctx.tenantId),
          eq(salesItems.orderId, target.orderId)
        )
      )
      .orderBy(asc(salesItems.position))
      .for("update")

    // 5. Read delivery items and re-run checkDeliveryRemaining
    const items = await tx
      .select({
        id: deliveryItems.id,
        itemId: deliveryItems.itemId,
        batchId: deliveryItems.batchId,
        locationId: deliveryItems.locationId,
        qty: deliveryItems.qty,
      })
      .from(deliveryItems)
      .where(
        and(
          eq(deliveryItems.tenantId, ctx.tenantId),
          eq(deliveryItems.deliveryId, del.id)
        )
      )
      .orderBy(asc(deliveryItems.id))

    const pendingRows = await tx
      .select({
        itemId: deliveryItems.itemId,
        qty: sql<number>`coalesce(sum(${deliveryItems.qty}), 0)::int`,
      })
      .from(deliveryItems)
      .innerJoin(deliveries, eq(deliveryItems.deliveryId, deliveries.id))
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.orderId, target.orderId),
          sql`${deliveries.id} <> ${del.id}`,
          inArray(deliveries.status, ["draft", "prepared"])
        )
      )
      .groupBy(deliveryItems.itemId)

    const pendingMap = new Map(pendingRows.map((p) => [p.itemId, Number(p.qty)]))
    const linesMap = new Map<string, { qty: number; dispatched: number; pendingOther: number }>()
    for (const oi of orderItems) {
      linesMap.set(oi.id, {
        qty: oi.qty,
        dispatched: oi.dispatchedQty,
        pendingOther: pendingMap.get(oi.id) ?? 0,
      })
    }

    checkDeliveryRemaining(items, linesMap)

    // 6. Lock batch rows and nursery stock cells FOR UPDATE
    const distinctBatchIds = [...new Set(items.map((i) => i.batchId))]
    const { batches, cells } = await lockBatchCells(tx, ctx, distinctBatchIds)

    for (const bId of distinctBatchIds) {
      const b = batches.get(bId)
      if (!b || b.status !== "ready") {
        throw new SalesBatchNotReadyError()
      }
    }

    // 7. Lock involved sales_reservations rows FOR UPDATE
    const distinctItemIds = [...new Set(items.map((i) => i.itemId))]
    const reservations = await tx
      .select({
        id: salesReservations.id,
        itemId: salesReservations.itemId,
        batchId: salesReservations.batchId,
        locationId: salesReservations.locationId,
        qty: salesReservations.qty,
      })
      .from(salesReservations)
      .where(
        and(
          eq(salesReservations.tenantId, ctx.tenantId),
          inArray(salesReservations.itemId, distinctItemIds)
        )
      )
      .orderBy(asc(salesReservations.itemId), asc(salesReservations.locationId))
      .for("update")

    // 8. Check pickable stock per item pick
    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      if (!item) continue
      const batchCells = cells.get(item.batchId) ?? []
      const cell = batchCells.find((c) => c.locationId === item.locationId)

      if (!cell || !cell.active || cell.locationType === "quarantine") {
        throw new DeliveryQuarantineLocationError()
      }

      const own =
        reservations.find(
          (r) => r.itemId === item.itemId && r.locationId === item.locationId
        )?.qty ?? 0
      const pickableStock = pickable(cell, own)

      if (item.qty > pickableStock) {
        throw new ValidationError(
          { [`items.${i}.qty`]: "errors.delivery.insufficient" },
          { available: pickableStock }
        )
      }
    }

    // 9. Compute batch unit cost snapshots
    const costMap = new Map<string, bigint>()
    for (const bId of distinctBatchIds) {
      const unitCost = await getBatchUnitCost(tx, ctx, bId)
      if (unitCost === null) {
        const batchInfo = batches.get(bId)
        throw new ValidationError(
          { form: "errors.delivery.noUnitCost" },
          { batch: batchInfo?.number ?? "" }
        )
      }
      costMap.set(bId, unitCost)
    }

    // 10. Perform writes
    const movementGroupId = crypto.randomUUID()
    const movementPostedAt = isoDateToDocDate(dispatchDateStr)

    // Collect net stock changes per (batchId, locationId) cell
    const cellDeltas = new Map<
      string,
      { batchId: string; locationId: string; picked: number; released: number }
    >()
    const getCellDelta = (batchId: string, locationId: string) => {
      const key = `${batchId}:${locationId}`
      let d = cellDeltas.get(key)
      if (!d) {
        d = { batchId, locationId, picked: 0, released: 0 }
        cellDeltas.set(key, d)
      }
      return d
    }

    // A. Post sale movements and freeze snapshots
    for (const item of items) {
      const snapshot = costMap.get(item.batchId)
      if (snapshot === undefined) {
        throw new Error("Missing unit cost snapshot")
      }

      // Freeze delivery item snapshot
      await tx
        .update(deliveryItems)
        .set({ unitCostSnapshot: snapshot })
        .where(eq(deliveryItems.id, item.id))

      // Post nursery stock movement
      await tx.insert(nurseryStockMovements).values({
        tenantId: ctx.tenantId,
        groupId: movementGroupId,
        batchId: item.batchId,
        locationId: item.locationId,
        type: "sale",
        qty: -item.qty,
        refType: "delivery",
        refId: del.id,
        idempotencyKey: `delivery:${item.id}`,
        postedAt: movementPostedAt,
        createdBy: ctx.userId,
      })

      getCellDelta(item.batchId, item.locationId).picked += item.qty
    }

    // B. Consume reservations and update sales_items
    for (const oi of orderItems) {
      const picks = items
        .filter((it) => it.itemId === oi.id)
        .map((it) => ({ locationId: it.locationId, qty: it.qty }))
      if (picks.length === 0) continue

      const itemRes = reservations.filter((r) => r.itemId === oi.id)
      const resWithNames = itemRes.map((r) => {
        const cl = cells.get(r.batchId)?.find((c) => c.locationId === r.locationId)
        return {
          locationId: r.locationId,
          locationName: cl?.locationName ?? "",
          qty: r.qty,
        }
      })

      const consumed = consumeOnDispatch(resWithNames, picks)
      let remainingItemReserved = 0

      for (const old of itemRes) {
        const matching = consumed.find((c) => c.locationId === old.locationId)
        const newQty = matching ? matching.qty : 0
        const released = old.qty - newQty

        if (newQty > 0) {
          await tx
            .update(salesReservations)
            .set({ qty: newQty })
            .where(eq(salesReservations.id, old.id))
          remainingItemReserved += newQty
        } else {
          await tx.delete(salesReservations).where(eq(salesReservations.id, old.id))
        }

        if (released > 0) {
          getCellDelta(old.batchId, old.locationId).released += released
        }
      }

      const totalPicked = picks.reduce((s, p) => s + p.qty, 0)
      await tx
        .update(salesItems)
        .set({
          dispatchedQty: oi.dispatchedQty + totalPicked,
          reservedQty: remainingItemReserved,
        })
        .where(eq(salesItems.id, oi.id))

      oi.dispatchedQty += totalPicked
      oi.reservedQty = remainingItemReserved
    }

    // C. Apply unified stock updates per cell so on_hand and reserved move together
    for (const delta of cellDeltas.values()) {
      const setClause: Record<string, unknown> = {}
      if (delta.picked > 0) {
        setClause.onHand = sql`${nurseryStock.onHand} - ${delta.picked}`
      }
      if (delta.released > 0) {
        setClause.reserved = sql`${nurseryStock.reserved} - ${delta.released}`
      }
      if (Object.keys(setClause).length > 0) {
        await tx
          .update(nurseryStock)
          .set(setClause)
          .where(
            and(
              eq(nurseryStock.tenantId, ctx.tenantId),
              eq(nurseryStock.batchId, delta.batchId),
              eq(nurseryStock.locationId, delta.locationId)
            )
          )

        const cl = cells.get(delta.batchId)?.find((c) => c.locationId === delta.locationId)
        if (cl) {
          cl.onHand -= delta.picked
          cl.reserved -= delta.released
        }
      }
    }

    // D. Update delivery status & dates (VR-SAL-05)
    await tx
      .update(deliveries)
      .set({
        status: "dispatched",
        deliveryDate: dispatchDateStr,
        dispatchedAt: new Date(),
        dispatchedBy: ctx.userId,
        updatedAt: new Date(),
      })
      .where(eq(deliveries.id, del.id))

    // E. Derive order status
    const nextOrderStatus = deriveOrderStatus(
      orderItems.map((oi) => ({ qty: oi.qty, dispatched: oi.dispatchedQty }))
    )
    await tx
      .update(salesOrders)
      .set({ status: nextOrderStatus, updatedAt: new Date() })
      .where(eq(salesOrders.id, target.orderId))

    // 11. Write audit log
    await writeAudit(tx, ctx, {
      action: "delivery.dispatch",
      entityType: "deliveries",
      entityId: del.id,
      after: auditSnapshot({
        id: del.id,
        dispatchDate: dispatchDateStr,
        orderStatus: nextOrderStatus,
        itemsDispatched: items.length,
      }),
    })

    return loadDeliveryDetail(tx, ctx, del.id)
  })
}

/**
 * Marks a dispatched delivery as delivered.
 */
export async function markDelivered(
  db: Db,
  ctx: TenantContext,
  id: string,
  input: { receivedByName?: string }
): Promise<DeliveryDetail> {
  assertCanDispatch(ctx)
  if (!isUuid(id)) {
    throw new DeliveryNotFoundError()
  }

  const receivedByName =
    typeof input.receivedByName === "string" && input.receivedByName.trim()
      ? input.receivedByName.trim()
      : null

  if (receivedByName && receivedByName.length > 120) {
    throw new ValidationError({ receivedByName: "errors.field.range" })
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    const [del] = await tx
      .select({ id: deliveries.id, status: deliveries.status })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.id, id)
        )
      )
      .for("update")

    if (!del) {
      throw new DeliveryNotFoundError()
    }

    if (del.status !== "dispatched") {
      throw new DeliveryBadTransitionError()
    }

    await tx
      .update(deliveries)
      .set({
        status: "delivered",
        receivedAt: new Date(),
        receivedBy: ctx.userId,
        receivedByName,
        updatedAt: new Date(),
      })
      .where(eq(deliveries.id, del.id))

    await writeAudit(tx, ctx, {
      action: "delivery.deliver",
      entityType: "deliveries",
      entityId: del.id,
      after: auditSnapshot({
        id: del.id,
        receivedByName,
      }),
    })

    return loadDeliveryDetail(tx, ctx, del.id)
  })
}

/**
 * Cancels a draft or prepared delivery.
 */
export async function cancelDelivery(
  db: Db,
  ctx: TenantContext,
  id: string,
  input: { reason: string }
): Promise<DeliveryDetail> {
  assertCanDispatch(ctx)
  if (!isUuid(id)) {
    throw new DeliveryNotFoundError()
  }

  if (!input.reason || typeof input.reason !== "string" || input.reason.trim() === "") {
    throw new ValidationError({ reason: "errors.field.required" })
  }
  const cleanReason = input.reason.trim()
  if (cleanReason.length > 200) {
    throw new ValidationError({ reason: "errors.field.range" })
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    const del = await lockOrderThenDelivery(tx, ctx, id)

    if (del.status !== "draft" && del.status !== "prepared") {
      throw new DeliveryBadTransitionError()
    }

    await tx
      .update(deliveries)
      .set({
        status: "cancelled",
        cancelledAt: new Date(),
        cancelReason: cleanReason,
        updatedAt: new Date(),
      })
      .where(eq(deliveries.id, del.id))

    await writeAudit(tx, ctx, {
      action: "delivery.cancel",
      entityType: "deliveries",
      entityId: del.id,
      after: auditSnapshot({
        id: del.id,
        reason: cleanReason,
      }),
    })

    return loadDeliveryDetail(tx, ctx, del.id)
  })
}

/**
 * Retrieves a delivery by ID.
 */
export async function getDelivery(
  db: Db | Tx,
  ctx: TenantContext,
  id: string
): Promise<DeliveryDetail> {
  assertCanReadSales(ctx)
  if (!isUuid(id)) {
    throw new DeliveryNotFoundError()
  }

  // Support being called inside or outside a tenant transaction
  const isTransaction = typeof (db as unknown as { rollback?: unknown }).rollback === "function"
  if (isTransaction) {
    return loadDeliveryDetail(db as Tx, ctx, id)
  }

  return runAsTenant(db as Db, ctx, null, async (tx) => {
    return loadDeliveryDetail(tx, ctx, id)
  })
}

/**
 * Lists deliveries matching filters.
 */
export async function listDeliveries(
  db: Db,
  ctx: TenantContext,
  filter: {
    status?: DeliveryStatus
    orderId?: string
    customerId?: string
    from?: string
    to?: string
  }
): Promise<
  Array<{
    id: string
    number: string
    status: DeliveryStatus
    deliveryDate: string
    orderNumber: string
    customerName: string
    qty: number
    invoiced: boolean
  }>
> {
  assertCanReadSales(ctx)
  if (
    (filter.orderId && !isUuid(filter.orderId)) ||
    (filter.customerId && !isUuid(filter.customerId))
  ) {
    return []
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    const conditions = [eq(deliveries.tenantId, ctx.tenantId)]

    if (filter.status) {
      conditions.push(eq(deliveries.status, filter.status))
    }
    if (filter.orderId) {
      conditions.push(eq(deliveries.orderId, filter.orderId))
    }
    if (filter.customerId) {
      conditions.push(eq(salesOrders.customerId, filter.customerId))
    }
    if (filter.from) {
      conditions.push(sql`${deliveries.deliveryDate} >= ${filter.from}`)
    }
    if (filter.to) {
      conditions.push(sql`${deliveries.deliveryDate} <= ${filter.to}`)
    }

    const rows = await tx
      .select({
        id: deliveries.id,
        number: deliveries.number,
        status: deliveries.status,
        deliveryDate: deliveries.deliveryDate,
        orderNumber: salesOrders.number,
        customerName: customers.name,
        qty: sql<number>`coalesce(sum(${deliveryItems.qty}), 0)::int`,
        issuedInvoiceId: invoices.id,
      })
      .from(deliveries)
      .innerJoin(salesOrders, eq(deliveries.orderId, salesOrders.id))
      .innerJoin(customers, eq(salesOrders.customerId, customers.id))
      .leftJoin(deliveryItems, eq(deliveries.id, deliveryItems.deliveryId))
      .leftJoin(
        invoices,
        and(
          eq(deliveries.id, invoices.deliveryId),
          eq(invoices.status, "issued")
        )
      )
      .where(and(...conditions))
      .groupBy(
        deliveries.id,
        deliveries.number,
        deliveries.status,
        deliveries.deliveryDate,
        salesOrders.number,
        customers.name,
        invoices.id
      )
      .orderBy(desc(deliveries.deliveryDate), desc(deliveries.createdAt))

    return rows.map((r) => ({
      id: r.id,
      number: r.number,
      status: r.status as DeliveryStatus,
      deliveryDate: r.deliveryDate,
      orderNumber: r.orderNumber,
      customerName: r.customerName,
      qty: Number(r.qty),
      invoiced: r.issuedInvoiceId !== null,
    }))
  })
}

/**
 * Returns delivery note data formatted for printing (no prices, no costs).
 */
export async function getDeliveryPrint(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<DeliveryDetail & { tenantName: string; headerText: string }> {
  assertCanReadSales(ctx)
  if (!isUuid(id)) {
    throw new DeliveryNotFoundError()
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    const detail = await loadDeliveryDetail(tx, ctx, id)

    const [tenant] = await tx
      .select({ name: tenants.name })
      .from(tenants)
      .where(eq(tenants.id, ctx.tenantId))

    const policies = await readPolicies(tx)
    const headerText = policies["sales.invoice_header"]

    // Zero prices and omit cost snapshots on print items
    const printItems = detail.items.map((it) => {
      const printItem: DeliveryItemView = {
        ...it,
        unitPrice: 0n,
      }
      delete printItem.unitCostSnapshot
      return printItem
    })

    return {
      ...detail,
      items: printItems,
      tenantName: tenant?.name ?? "",
      headerText,
    }
  })
}
