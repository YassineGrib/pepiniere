import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"

import {
  ageInMonths,
  batchAvailable,
  can,
  checkLinePrice,
  creditLimitCheck,
  lookupListPrice,
  normalizeOrder,
  normalizeReason,
  orderTotal,
  PricingPermissionError,
  suggestFromOldest,
  todayInAlgeria,
  ValidationError,
  type CustomerSegment,
  type DeliveryStatus,
  type OrderStatus,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import { nextDocumentNumber } from "../purchasing/numbering.ts"
import {
  batchOperations,
  customers,
  deliveries,
  deliveryItems,
  nurseryStock,
  nurseryStockMovements,
  priceLists,
  productionBatches,
  salesItems,
  salesOrders,
  salesReservations,
  stockLocations,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { readPolicies } from "../settings/policies.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { releaseItems, reserveItems } from "./reservations.ts"
import {
  isUuid,
  assertCanReadSales,
  assertCanSell,
  CustomerInactiveError,
  CustomerNotFoundError,
  isoDateToDocDate,
  loadCustomerBalances,
  readRequestId,
  SalesBadTransitionError,
  SalesBatchNotReadyError,
  SalesHasDeliveriesError,
  SalesNotDraftError,
  SalesNotFoundError,
  type StockCell,
} from "./shared.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isTx(db: Db | Tx): db is Tx {
  return typeof (db as unknown as { rollback?: unknown }).rollback === "function"
}

export type OrderLine = {
  id: string
  position: number
  batchId: string
  batchNumber: string
  speciesId: string
  speciesNameAr: string
  speciesNameFr: string
  qty: number
  listPrice: bigint | null
  unitPrice: bigint
  priceNote: string | null
  amount: bigint
  reservedQty: number
  dispatchedQty: number
  returnedQty: number
  remaining: number
  available: number
  reservations: Array<{ locationId: string; locationName: string; qty: number }>
}

export type OrderDetail = {
  id: string
  number: string
  status: OrderStatus
  orderDate: string
  closedShort: boolean
  closeReason: string | null
  customer: {
    id: string
    name: string
    segment: CustomerSegment
    creditLimit: bigint | null
    balance: bigint
  }
  lines: OrderLine[]
  total: bigint
  reserveOn: "confirmation" | "manual"
  deliveries: Array<{
    id: string
    number: string
    status: DeliveryStatus
    deliveryDate: string
    qty: number
  }>
  confirmedAt: Date | null
  cancelledAt: Date | null
  cancelReason: string | null
  notes: string | null
}

async function getOrderHelper(
  tx: Tx,
  ctx: TenantContext,
  id: string
): Promise<OrderDetail> {
  if (!UUID_REGEX.test(id)) {
    throw new SalesNotFoundError()
  }

  const [order] = await tx
    .select()
    .from(salesOrders)
    .where(
      and(
        eq(salesOrders.tenantId, ctx.tenantId),
        eq(salesOrders.id, id)
      )
    )

  if (!order) {
    throw new SalesNotFoundError()
  }

  const [customer] = await tx
    .select({
      id: customers.id,
      name: customers.name,
      segment: customers.segment,
      creditLimit: customers.creditLimit,
    })
    .from(customers)
    .where(
      and(
        eq(customers.tenantId, ctx.tenantId),
        eq(customers.id, order.customerId)
      )
    )

  if (!customer) {
    throw new CustomerNotFoundError()
  }

  const balances = await loadCustomerBalances(tx, ctx, [order.customerId])
  const balance = balances.get(order.customerId)?.balance ?? 0n

  const policies = await readPolicies(tx)
  const reserveOn = policies["sales.reserve_on"] as "confirmation" | "manual"

  const itemRows = await tx
    .select({
      id: salesItems.id,
      position: salesItems.position,
      batchId: salesItems.batchId,
      batchNumber: productionBatches.number,
      speciesId: productionBatches.speciesId,
      speciesNameAr: treeSpecies.nameAr,
      speciesNameFr: treeSpecies.nameFr,
      qty: salesItems.qty,
      listPrice: salesItems.listPrice,
      unitPrice: salesItems.unitPrice,
      priceNote: salesItems.priceNote,
      reservedQty: salesItems.reservedQty,
      dispatchedQty: salesItems.dispatchedQty,
      returnedQty: salesItems.returnedQty,
    })
    .from(salesItems)
    .innerJoin(productionBatches, eq(salesItems.batchId, productionBatches.id))
    .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
    .where(
      and(
        eq(salesItems.tenantId, ctx.tenantId),
        eq(salesItems.orderId, id)
      )
    )
    .orderBy(asc(salesItems.position))

  const itemIds = itemRows.map((it) => it.id)
  const resRows =
    itemIds.length > 0
      ? await tx
          .select({
            itemId: salesReservations.itemId,
            locationId: salesReservations.locationId,
            locationName: stockLocations.name,
            qty: salesReservations.qty,
          })
          .from(salesReservations)
          .innerJoin(stockLocations, eq(salesReservations.locationId, stockLocations.id))
          .where(
            and(
              eq(salesReservations.tenantId, ctx.tenantId),
              inArray(salesReservations.itemId, itemIds)
            )
          )
          .orderBy(asc(stockLocations.name), asc(stockLocations.id))
      : []

  const resByItem = new Map<string, Array<{ locationId: string; locationName: string; qty: number }>>()
  for (const r of resRows) {
    let list = resByItem.get(r.itemId)
    if (!list) {
      list = []
      resByItem.set(r.itemId, list)
    }
    list.push({ locationId: r.locationId, locationName: r.locationName, qty: r.qty })
  }

  const pendingDeliveryItems =
    itemIds.length > 0
      ? await tx
          .select({
            itemId: deliveryItems.itemId,
            qty: sql<number>`coalesce(sum(${deliveryItems.qty}), 0)::int`,
          })
          .from(deliveryItems)
          .innerJoin(deliveries, eq(deliveryItems.deliveryId, deliveries.id))
          .where(
            and(
              eq(deliveryItems.tenantId, ctx.tenantId),
              eq(deliveries.orderId, id),
              inArray(deliveries.status, ["draft", "prepared"])
            )
          )
          .groupBy(deliveryItems.itemId)
      : []

  const pendingMap = new Map(pendingDeliveryItems.map((p) => [p.itemId, p.qty]))

  const batchIds = [...new Set(itemRows.map((it) => it.batchId))]
  const stockRows =
    batchIds.length > 0
      ? await tx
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
              inArray(nurseryStock.batchId, batchIds)
            )
          )
      : []

  const cellsByBatch = new Map<string, StockCell[]>()
  for (const bId of batchIds) {
    cellsByBatch.set(bId, [])
  }
  for (const s of stockRows) {
    cellsByBatch.get(s.batchId)?.push({
      locationId: s.locationId,
      locationName: s.locationName,
      locationType: s.locationType,
      active: s.active,
      onHand: s.onHand,
      reserved: s.reserved,
    })
  }

  const orderDeliveries = await tx
    .select({
      id: deliveries.id,
      number: deliveries.number,
      status: deliveries.status,
      deliveryDate: deliveries.deliveryDate,
      qty: sql<number>`coalesce(sum(${deliveryItems.qty}), 0)::int`,
    })
    .from(deliveries)
    .leftJoin(deliveryItems, eq(deliveries.id, deliveryItems.deliveryId))
    .where(
      and(
        eq(deliveries.tenantId, ctx.tenantId),
        eq(deliveries.orderId, id)
      )
    )
    .groupBy(deliveries.id, deliveries.number, deliveries.status, deliveries.deliveryDate)
    .orderBy(desc(deliveries.deliveryDate), desc(deliveries.number))

  const lines: OrderLine[] = itemRows.map((it) => {
    const batchCells = cellsByBatch.get(it.batchId) ?? []
    const avail = batchAvailable(batchCells)
    const pendingOther = pendingMap.get(it.id) ?? 0
    const remaining = Math.max(0, it.qty - it.dispatchedQty - pendingOther)
    const reservations = resByItem.get(it.id) ?? []

    return {
      id: it.id,
      position: it.position,
      batchId: it.batchId,
      batchNumber: it.batchNumber,
      speciesId: it.speciesId,
      speciesNameAr: it.speciesNameAr,
      speciesNameFr: it.speciesNameFr,
      qty: it.qty,
      listPrice: it.listPrice,
      unitPrice: it.unitPrice,
      priceNote: it.priceNote,
      amount: BigInt(it.qty) * it.unitPrice,
      reservedQty: it.reservedQty,
      dispatchedQty: it.dispatchedQty,
      returnedQty: it.returnedQty,
      remaining,
      available: avail,
      reservations,
    }
  })

  const total = orderTotal(lines.map((l) => ({ qty: l.qty, unitPrice: l.unitPrice })))

  return {
    id: order.id,
    number: order.number,
    status: order.status as OrderStatus,
    orderDate: order.orderDate,
    closedShort: order.closedShort,
    closeReason: order.closeReason,
    customer: {
      id: customer.id,
      name: customer.name,
      segment: customer.segment as CustomerSegment,
      creditLimit: customer.creditLimit,
      balance,
    },
    lines,
    total,
    reserveOn,
    deliveries: orderDeliveries.map((d) => ({
      id: d.id,
      number: d.number,
      status: d.status as DeliveryStatus,
      deliveryDate: d.deliveryDate,
      qty: d.qty,
    })),
    confirmedAt: order.confirmedAt,
    cancelledAt: order.cancelledAt,
    cancelReason: order.cancelReason,
    notes: order.notes,
  }
}

async function findOrderByRequestId(
  tx: Tx,
  ctx: TenantContext,
  requestId: string
): Promise<OrderDetail | null> {
  const [row] = await tx
    .select({ id: salesOrders.id })
    .from(salesOrders)
    .where(
      and(
        eq(salesOrders.tenantId, ctx.tenantId),
        eq(salesOrders.requestId, requestId)
      )
    )
    .limit(1)

  if (!row) return null
  return getOrderHelper(tx, ctx, row.id)
}

async function resolveLinePrices(
  tx: Tx,
  ctx: TenantContext,
  customerSegment: string,
  orderDate: string,
  lines: ReadonlyArray<{
    batchId: string
    qty: number
    unitPrice: bigint | null
    priceNote: string | null
  }>,
  batchMap: Map<string, { id: string; status: string; speciesId: string }>
): Promise<Array<{ listPrice: bigint | null; unitPrice: bigint; priceNote: string | null }>> {
  const batchIds = lines.map((l) => l.batchId)
  const speciesIds = [...new Set([...batchMap.values()].map((b) => b.speciesId))]

  const sowingOps = await tx
    .select({
      batchId: batchOperations.batchId,
      firstSowingDate: sql<string>`min(${batchOperations.opDate})`,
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
    .groupBy(batchOperations.batchId)

  const sowingMap = new Map(sowingOps.map((s) => [s.batchId, s.firstSowingDate]))

  const priceListRows =
    speciesIds.length > 0
      ? await tx
          .select({
            segment: priceLists.segment,
            speciesId: priceLists.speciesId,
            ageMonths: priceLists.ageMonths,
            unitPrice: priceLists.unitPrice,
          })
          .from(priceLists)
          .where(
            and(
              eq(priceLists.tenantId, ctx.tenantId),
              eq(priceLists.segment, customerSegment),
              inArray(priceLists.speciesId, speciesIds),
              eq(priceLists.active, true)
            )
          )
      : []

  const canManagePricing = can(ctx.permissions, "pricing.manage")
  const results: Array<{ listPrice: bigint | null; unitPrice: bigint; priceNote: string | null }> = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line) continue

    const batch = batchMap.get(line.batchId)
    if (!batch) {
      throw new SalesNotFoundError()
    }

    const firstSowingDate = sowingMap.get(line.batchId) ?? orderDate
    const age = ageInMonths(firstSowingDate, orderDate)
    const listPrice = lookupListPrice(priceListRows, {
      segment: customerSegment,
      speciesId: batch.speciesId,
      ageMonths: age,
    })

    try {
      const checked = checkLinePrice(
        {
          listPrice,
          unitPrice: line.unitPrice,
          priceNote: line.priceNote,
          canManagePricing,
        },
        i
      )
      results.push({
        listPrice,
        unitPrice: checked.unitPrice,
        priceNote: checked.priceNote,
      })
    } catch (err) {
      if (err instanceof PricingPermissionError) {
        throw new PermissionDeniedError("pricing.manage")
      }
      throw err
    }
  }

  return results
}

export async function createOrder(
  db: Db | Tx,
  ctx: TenantContext,
  input: unknown
): Promise<OrderDetail> {
  assertCanSell(ctx)

  const requestId = readRequestId(input)

  const today = todayInAlgeria()
  const normalized = normalizeOrder(input, today)

  const execute = async (tx: Tx): Promise<OrderDetail> => {
    if (requestId) {
      const existing = await findOrderByRequestId(tx, ctx, requestId)
      if (existing) return existing
    }

    const [customer] = await tx
      .select({
        id: customers.id,
        active: customers.active,
        segment: customers.segment,
      })
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          eq(customers.id, normalized.customerId)
        )
      )

    if (!customer) {
      throw new CustomerNotFoundError()
    }
    if (!customer.active) {
      throw new CustomerInactiveError()
    }

    const batchIds = normalized.lines.map((l) => l.batchId)
    const batchRows = await tx
      .select({
        id: productionBatches.id,
        status: productionBatches.status,
        speciesId: productionBatches.speciesId,
      })
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          inArray(productionBatches.id, batchIds)
        )
      )

    const batchMap = new Map(batchRows.map((b) => [b.id, b]))
    for (const bId of batchIds) {
      const b = batchMap.get(bId)
      if (!b) {
        throw new SalesNotFoundError()
      }
      if (b.status !== "ready") {
        throw new SalesBatchNotReadyError()
      }
    }

    const resolvedPrices = await resolveLinePrices(
      tx,
      ctx,
      customer.segment,
      normalized.orderDate,
      normalized.lines,
      batchMap
    )

    // Insert the header first under a placeholder number; the counter is
    // taken last (lock order: ... → tenant_counters). The header insert runs
    // in a savepoint so a concurrent retry with the same request id (unique
    // violation) can roll back just that statement and read the winner's
    // committed order, instead of querying an aborted transaction.
    const orderValues = {
      tenantId: ctx.tenantId,
      number: `pending:${crypto.randomUUID()}`,
      customerId: normalized.customerId,
      orderDate: normalized.orderDate,
      status: "draft",
      notes: normalized.notes,
      requestId: requestId ?? null,
      createdBy: ctx.userId,
    }
    let insertedOrder: { id: string } | undefined
    try {
      insertedOrder = await tx.transaction(async (sp) => {
        const [row] = await sp
          .insert(salesOrders)
          .values(orderValues)
          .returning({ id: salesOrders.id })
        return row
      })
    } catch (err) {
      if (requestId && isUniqueViolation(err)) {
        const existing = await findOrderByRequestId(tx, ctx, requestId)
        if (existing) return existing
      }
      throw err
    }

    if (!insertedOrder) {
      throw new Error("Failed to insert sales order")
    }

    for (let pos = 0; pos < normalized.lines.length; pos++) {
      const line = normalized.lines[pos]
      const price = resolvedPrices[pos]
      if (!line || !price) continue

      await tx.insert(salesItems).values({
        tenantId: ctx.tenantId,
        orderId: insertedOrder.id,
        position: pos,
        batchId: line.batchId,
        qty: line.qty,
        listPrice: price.listPrice,
        unitPrice: price.unitPrice,
        priceNote: price.priceNote,
        reservedQty: 0,
        dispatchedQty: 0,
        returnedQty: 0,
        createdBy: ctx.userId,
      })
    }

    const policies = await readPolicies(tx)
    const pattern = policies["numbering.order_format"]
    const docDate = isoDateToDocDate(normalized.orderDate)
    const number = await nextDocumentNumber(tx, ctx, "order", pattern, docDate)
    await tx
      .update(salesOrders)
      .set({ number })
      .where(
        and(
          eq(salesOrders.tenantId, ctx.tenantId),
          eq(salesOrders.id, insertedOrder.id)
        )
      )

    const orderDetail = await getOrderHelper(tx, ctx, insertedOrder.id)

    await writeAudit(tx, ctx, {
      action: "sales_order.create",
      entityType: "sales_orders",
      entityId: insertedOrder.id,
      after: auditSnapshot(orderDetail),
    })

    return orderDetail
  }

  if (isTx(db)) {
    return execute(db)
  }
  return runAsTenant(db, ctx, "sales.create", execute)
}

export async function updateOrder(
  db: Db | Tx,
  ctx: TenantContext,
  id: string,
  input: unknown
): Promise<OrderDetail> {
  assertCanSell(ctx)
  if (!isUuid(id)) {
    throw new SalesNotFoundError()
  }
  if (!UUID_REGEX.test(id)) {
    throw new SalesNotFoundError()
  }

  const today = todayInAlgeria()
  const normalized = normalizeOrder(input, today)

  const execute = async (tx: Tx): Promise<OrderDetail> => {
    const [beforeOrder] = await tx
      .select()
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.tenantId, ctx.tenantId),
          eq(salesOrders.id, id)
        )
      )
      .for("update")

    if (!beforeOrder) {
      throw new SalesNotFoundError()
    }
    if (beforeOrder.status !== "draft") {
      throw new SalesNotDraftError()
    }

    await tx
      .select()
      .from(salesItems)
      .where(
        and(
          eq(salesItems.tenantId, ctx.tenantId),
          eq(salesItems.orderId, id)
        )
      )
      .orderBy(asc(salesItems.position))
      .for("update")

    const [customer] = await tx
      .select({
        id: customers.id,
        active: customers.active,
        segment: customers.segment,
      })
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          eq(customers.id, normalized.customerId)
        )
      )

    if (!customer) {
      throw new CustomerNotFoundError()
    }
    if (!customer.active) {
      throw new CustomerInactiveError()
    }

    const batchIds = normalized.lines.map((l) => l.batchId)
    const batchRows = await tx
      .select({
        id: productionBatches.id,
        status: productionBatches.status,
        speciesId: productionBatches.speciesId,
      })
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          inArray(productionBatches.id, batchIds)
        )
      )

    const batchMap = new Map(batchRows.map((b) => [b.id, b]))
    for (const bId of batchIds) {
      const b = batchMap.get(bId)
      if (!b) {
        throw new SalesNotFoundError()
      }
      if (b.status !== "ready") {
        throw new SalesBatchNotReadyError()
      }
    }

    const resolvedPrices = await resolveLinePrices(
      tx,
      ctx,
      customer.segment,
      normalized.orderDate,
      normalized.lines,
      batchMap
    )

    await tx
      .delete(salesItems)
      .where(
        and(
          eq(salesItems.tenantId, ctx.tenantId),
          eq(salesItems.orderId, id)
        )
      )

    for (let pos = 0; pos < normalized.lines.length; pos++) {
      const line = normalized.lines[pos]
      const price = resolvedPrices[pos]
      if (!line || !price) continue

      await tx.insert(salesItems).values({
        tenantId: ctx.tenantId,
        orderId: id,
        position: pos,
        batchId: line.batchId,
        qty: line.qty,
        listPrice: price.listPrice,
        unitPrice: price.unitPrice,
        priceNote: price.priceNote,
        reservedQty: 0,
        dispatchedQty: 0,
        returnedQty: 0,
        createdBy: ctx.userId,
      })
    }

    await tx
      .update(salesOrders)
      .set({
        customerId: normalized.customerId,
        orderDate: normalized.orderDate,
        notes: normalized.notes,
        updatedAt: new Date(),
      })
      .where(eq(salesOrders.id, id))

    const orderDetail = await getOrderHelper(tx, ctx, id)

    await writeAudit(tx, ctx, {
      action: "sales_order.update",
      entityType: "sales_orders",
      entityId: id,
      after: auditSnapshot(orderDetail),
    })

    return orderDetail
  }

  if (isTx(db)) {
    return execute(db)
  }
  return runAsTenant(db, ctx, "sales.create", execute)
}

export async function confirmOrder(
  db: Db | Tx,
  ctx: TenantContext,
  id: string,
  input: { acknowledgeCreditLimit?: boolean }
): Promise<OrderDetail> {
  assertCanSell(ctx)
  if (!isUuid(id)) {
    throw new SalesNotFoundError()
  }
  if (!UUID_REGEX.test(id)) {
    throw new SalesNotFoundError()
  }

  const execute = async (tx: Tx): Promise<OrderDetail> => {
    const [order] = await tx
      .select()
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.tenantId, ctx.tenantId),
          eq(salesOrders.id, id)
        )
      )
      .for("update")

    if (!order) {
      throw new SalesNotFoundError()
    }
    if (order.status !== "draft") {
      throw new SalesBadTransitionError()
    }

    const items = await tx
      .select()
      .from(salesItems)
      .where(
        and(
          eq(salesItems.tenantId, ctx.tenantId),
          eq(salesItems.orderId, id)
        )
      )
      .orderBy(asc(salesItems.position))
      .for("update")

    const batchIds = [...new Set(items.map((it) => it.batchId))]
    const batchRows = await tx
      .select({ id: productionBatches.id, status: productionBatches.status })
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          inArray(productionBatches.id, batchIds)
        )
      )

    const batchMap = new Map(batchRows.map((b) => [b.id, b]))
    for (const bId of batchIds) {
      const b = batchMap.get(bId)
      if (!b) {
        throw new SalesNotFoundError()
      }
      if (b.status !== "ready") {
        throw new SalesBatchNotReadyError()
      }
    }

    const [customer] = await tx
      .select({ id: customers.id, creditLimit: customers.creditLimit })
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          eq(customers.id, order.customerId)
        )
      )

    if (!customer) {
      throw new CustomerNotFoundError()
    }

    const total = orderTotal(items.map((it) => ({ qty: it.qty, unitPrice: it.unitPrice })))
    const balances = await loadCustomerBalances(tx, ctx, [order.customerId])
    const customerBalance = balances.get(order.customerId)?.balance ?? 0n

    const creditCheck = creditLimitCheck(customerBalance, total, customer.creditLimit)
    if (creditCheck.exceeded && !input?.acknowledgeCreditLimit) {
      throw new ValidationError(
        { acknowledgeCreditLimit: "errors.sales.creditLimitExceeded" },
        {
          balance: customerBalance.toString(),
          limit: customer.creditLimit !== null ? customer.creditLimit.toString() : "0",
          projected: creditCheck.projected.toString(),
        }
      )
    }

    const policies = await readPolicies(tx)
    const reserveOn = policies["sales.reserve_on"] as "confirmation" | "manual"

    if (reserveOn === "confirmation") {
      const itemsToReserve = items.map((it) => ({
        itemId: it.id,
        batchId: it.batchId,
        qty: it.qty,
      }))
      await reserveItems(tx, ctx, itemsToReserve)
    }

    const now = new Date()
    await tx
      .update(salesOrders)
      .set({
        status: "confirmed",
        confirmedAt: now,
        confirmedBy: ctx.userId,
        updatedAt: now,
      })
      .where(eq(salesOrders.id, id))

    const orderDetail = await getOrderHelper(tx, ctx, id)

    await writeAudit(tx, ctx, {
      action: "sales_order.confirm",
      entityType: "sales_orders",
      entityId: id,
      after: auditSnapshot(orderDetail),
    })

    return orderDetail
  }

  if (isTx(db)) {
    return execute(db)
  }
  return runAsTenant(db, ctx, "sales.create", execute)
}

export async function reserveOrder(
  db: Db | Tx,
  ctx: TenantContext,
  id: string
): Promise<OrderDetail> {
  assertCanSell(ctx)
  if (!isUuid(id)) {
    throw new SalesNotFoundError()
  }
  if (!UUID_REGEX.test(id)) {
    throw new SalesNotFoundError()
  }

  const execute = async (tx: Tx): Promise<OrderDetail> => {
    const [order] = await tx
      .select()
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.tenantId, ctx.tenantId),
          eq(salesOrders.id, id)
        )
      )
      .for("update")

    if (!order) {
      throw new SalesNotFoundError()
    }
    if (order.status !== "confirmed" && order.status !== "partially_delivered") {
      throw new SalesBadTransitionError()
    }

    const items = await tx
      .select()
      .from(salesItems)
      .where(
        and(
          eq(salesItems.tenantId, ctx.tenantId),
          eq(salesItems.orderId, id)
        )
      )
      .orderBy(asc(salesItems.position))
      .for("update")

    const itemsToReserve: Array<{ itemId: string; batchId: string; qty: number }> = []
    for (const line of items) {
      const shortfall = line.qty - line.dispatchedQty - line.reservedQty
      if (shortfall > 0) {
        itemsToReserve.push({ itemId: line.id, batchId: line.batchId, qty: shortfall })
      }
    }

    if (itemsToReserve.length === 0) {
      return getOrderHelper(tx, ctx, id)
    }

    await reserveItems(tx, ctx, itemsToReserve)

    const orderDetail = await getOrderHelper(tx, ctx, id)

    await writeAudit(tx, ctx, {
      action: "sales_order.reserve",
      entityType: "sales_orders",
      entityId: id,
      after: auditSnapshot(orderDetail),
    })

    return orderDetail
  }

  if (isTx(db)) {
    return execute(db)
  }
  return runAsTenant(db, ctx, "sales.create", execute)
}

export async function cancelOrder(
  db: Db | Tx,
  ctx: TenantContext,
  id: string,
  input: { reason: string }
): Promise<OrderDetail> {
  assertCanSell(ctx)
  if (!isUuid(id)) {
    throw new SalesNotFoundError()
  }
  if (!UUID_REGEX.test(id)) {
    throw new SalesNotFoundError()
  }
  const cleanReason = normalizeReason(input.reason)

  const execute = async (tx: Tx): Promise<OrderDetail> => {
    const [order] = await tx
      .select()
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.tenantId, ctx.tenantId),
          eq(salesOrders.id, id)
        )
      )
      .for("update")

    if (!order) {
      throw new SalesNotFoundError()
    }
    if (order.status !== "draft" && order.status !== "confirmed") {
      throw new SalesBadTransitionError()
    }

    const openDeliveries = await tx
      .select({ id: deliveries.id })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.orderId, id),
          inArray(deliveries.status, ["draft", "prepared"])
        )
      )

    if (openDeliveries.length > 0) {
      throw new SalesHasDeliveriesError()
    }

    const items = await tx
      .select()
      .from(salesItems)
      .where(
        and(
          eq(salesItems.tenantId, ctx.tenantId),
          eq(salesItems.orderId, id)
        )
      )
      .orderBy(asc(salesItems.position))
      .for("update")

    if (items.some((it) => it.dispatchedQty > 0)) {
      throw new SalesBadTransitionError()
    }

    const itemIds = items.map((it) => it.id)
    await releaseItems(tx, ctx, itemIds)

    const now = new Date()
    await tx
      .update(salesOrders)
      .set({
        status: "cancelled",
        cancelledAt: now,
        cancelReason: cleanReason,
        updatedAt: now,
      })
      .where(eq(salesOrders.id, id))

    const orderDetail = await getOrderHelper(tx, ctx, id)

    await writeAudit(tx, ctx, {
      action: "sales_order.cancel",
      entityType: "sales_orders",
      entityId: id,
      after: { cancelReason: cleanReason },
    })

    return orderDetail
  }

  if (isTx(db)) {
    return execute(db)
  }
  return runAsTenant(db, ctx, "sales.create", execute)
}

export async function closeOrderShort(
  db: Db | Tx,
  ctx: TenantContext,
  id: string,
  input: { reason: string }
): Promise<OrderDetail> {
  assertCanSell(ctx)
  if (!isUuid(id)) {
    throw new SalesNotFoundError()
  }
  if (!UUID_REGEX.test(id)) {
    throw new SalesNotFoundError()
  }
  const cleanReason = normalizeReason(input.reason)

  const execute = async (tx: Tx): Promise<OrderDetail> => {
    const [order] = await tx
      .select()
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.tenantId, ctx.tenantId),
          eq(salesOrders.id, id)
        )
      )
      .for("update")

    if (!order) {
      throw new SalesNotFoundError()
    }
    if (order.status !== "partially_delivered") {
      throw new SalesBadTransitionError()
    }

    const openDeliveries = await tx
      .select({ id: deliveries.id })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.orderId, id),
          inArray(deliveries.status, ["draft", "prepared"])
        )
      )

    if (openDeliveries.length > 0) {
      throw new SalesHasDeliveriesError()
    }

    const items = await tx
      .select()
      .from(salesItems)
      .where(
        and(
          eq(salesItems.tenantId, ctx.tenantId),
          eq(salesItems.orderId, id)
        )
      )
      .orderBy(asc(salesItems.position))
      .for("update")

    const itemIds = items.map((it) => it.id)
    await releaseItems(tx, ctx, itemIds)

    const now = new Date()
    await tx
      .update(salesOrders)
      .set({
        status: "delivered",
        closedShort: true,
        closeReason: cleanReason,
        updatedAt: now,
      })
      .where(eq(salesOrders.id, id))

    const orderDetail = await getOrderHelper(tx, ctx, id)

    await writeAudit(tx, ctx, {
      action: "sales_order.close_short",
      entityType: "sales_orders",
      entityId: id,
      after: { closeReason: cleanReason },
    })

    return orderDetail
  }

  if (isTx(db)) {
    return execute(db)
  }
  return runAsTenant(db, ctx, "sales.create", execute)
}

export async function getOrder(
  db: Db | Tx,
  ctx: TenantContext,
  id: string
): Promise<OrderDetail> {
  assertCanReadSales(ctx)
  if (!isUuid(id)) {
    throw new SalesNotFoundError()
  }

  if (isTx(db)) {
    return getOrderHelper(db, ctx, id)
  }
  return runAsTenant(db, ctx, null, async (tx) => getOrderHelper(tx, ctx, id))
}

export async function listOrders(
  db: Db | Tx,
  ctx: TenantContext,
  filter: { status?: OrderStatus; customerId?: string; from?: string; to?: string }
): Promise<
  Array<{
    id: string
    number: string
    status: OrderStatus
    orderDate: string
    customerName: string
    total: bigint
    qty: number
    dispatched: number
  }>
> {
  assertCanReadSales(ctx)
  if (filter.customerId && !isUuid(filter.customerId)) {
    return []
  }

  const execute = async (tx: Tx) => {
    const conditions = [eq(salesOrders.tenantId, ctx.tenantId)]

    if (filter.status) {
      conditions.push(eq(salesOrders.status, filter.status))
    }
    if (filter.customerId) {
      conditions.push(eq(salesOrders.customerId, filter.customerId))
    }
    if (filter.from) {
      conditions.push(sql`${salesOrders.orderDate} >= ${filter.from}`)
    }
    if (filter.to) {
      conditions.push(sql`${salesOrders.orderDate} <= ${filter.to}`)
    }

    const orderRows = await tx
      .select({
        id: salesOrders.id,
        number: salesOrders.number,
        status: salesOrders.status,
        orderDate: salesOrders.orderDate,
        customerName: customers.name,
      })
      .from(salesOrders)
      .innerJoin(customers, eq(salesOrders.customerId, customers.id))
      .where(and(...conditions))
      .orderBy(desc(salesOrders.orderDate), desc(salesOrders.number))

    const orderIds = orderRows.map((o) => o.id)
    const itemAggregates =
      orderIds.length > 0
        ? await tx
            .select({
              orderId: salesItems.orderId,
              qty: sql<number>`coalesce(sum(${salesItems.qty}), 0)::int`,
              dispatched: sql<number>`coalesce(sum(${salesItems.dispatchedQty}), 0)::int`,
              total: sql<bigint>`coalesce(sum(${salesItems.qty} * ${salesItems.unitPrice}), 0)::bigint`,
            })
            .from(salesItems)
            .where(
              and(
                eq(salesItems.tenantId, ctx.tenantId),
                inArray(salesItems.orderId, orderIds)
              )
            )
            .groupBy(salesItems.orderId)
        : []

    const aggMap = new Map(itemAggregates.map((a) => [a.orderId, a]))

    return orderRows.map((o) => {
      const agg = aggMap.get(o.id)
      return {
        id: o.id,
        number: o.number,
        status: o.status as OrderStatus,
        orderDate: o.orderDate,
        customerName: o.customerName,
        total: agg ? BigInt(agg.total) : 0n,
        qty: agg?.qty ?? 0,
        dispatched: agg?.dispatched ?? 0,
      }
    })
  }

  if (isTx(db)) {
    return execute(db)
  }
  return runAsTenant(db, ctx, null, execute)
}

export async function suggestLinesFromOldest(
  db: Db | Tx,
  ctx: TenantContext,
  input: { speciesId: string; qty: number }
): Promise<{ lines: Array<{ batchId: string; batchNumber: string; qty: number }>; shortfall: number }> {
  assertCanSell(ctx)

  const execute = async (tx: Tx) => {
    const readyBatches = await tx
      .select({
        id: productionBatches.id,
        number: productionBatches.number,
        createdAt: productionBatches.createdAt,
      })
      .from(productionBatches)
      .where(
        and(
          eq(productionBatches.tenantId, ctx.tenantId),
          eq(productionBatches.speciesId, input.speciesId),
          eq(productionBatches.status, "ready")
        )
      )

    if (readyBatches.length === 0) {
      return { lines: [], shortfall: input.qty }
    }

    const batchIds = readyBatches.map((b) => b.id)

    const readyMovements = await tx
      .select({
        batchId: nurseryStockMovements.batchId,
        postedAt: sql<string>`min(to_char(${nurseryStockMovements.postedAt} at time zone 'UTC', 'YYYY-MM-DD'))`,
      })
      .from(nurseryStockMovements)
      .where(
        and(
          eq(nurseryStockMovements.tenantId, ctx.tenantId),
          inArray(nurseryStockMovements.batchId, batchIds),
          eq(nurseryStockMovements.type, "ready_in")
        )
      )
      .groupBy(nurseryStockMovements.batchId)

    const readyDateMap = new Map(readyMovements.map((m) => [m.batchId, m.postedAt]))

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
          inArray(nurseryStock.batchId, batchIds)
        )
      )

    const cellsMap = new Map<string, StockCell[]>()
    for (const bId of batchIds) {
      cellsMap.set(bId, [])
    }
    for (const s of stockRows) {
      cellsMap.get(s.batchId)?.push({
        locationId: s.locationId,
        locationName: s.locationName,
        locationType: s.locationType,
        active: s.active,
        onHand: s.onHand,
        reserved: s.reserved,
      })
    }

    const batchAvails = readyBatches.map((b) => ({
      batchId: b.id,
      number: b.number,
      firstReadyDate: readyDateMap.get(b.id) ?? b.createdAt.toISOString().slice(0, 10),
      available: batchAvailable(cellsMap.get(b.id) ?? []),
    }))

    const suggestion = suggestFromOldest(batchAvails, input.qty)
    const batchMap = new Map(readyBatches.map((b) => [b.id, b.number]))

    return {
      lines: suggestion.lines.map((l) => ({
        batchId: l.batchId,
        batchNumber: batchMap.get(l.batchId) ?? "",
        qty: l.qty,
      })),
      shortfall: suggestion.shortfall,
    }
  }

  if (isTx(db)) {
    return execute(db)
  }
  return runAsTenant(db, ctx, "sales.create", execute)
}

export async function getBatchAvailability(
  db: Db | Tx,
  ctx: TenantContext,
  input: { speciesId?: string }
): Promise<
  Array<{
    batchId: string
    batchNumber: string
    speciesId: string
    firstReadyDate: string
    onHand: number
    reserved: number
    available: number
  }>
> {
  assertCanReadSales(ctx)

  const execute = async (tx: Tx) => {
    const conditions = [
      eq(productionBatches.tenantId, ctx.tenantId),
      eq(productionBatches.status, "ready"),
    ]
    if (input.speciesId) {
      conditions.push(eq(productionBatches.speciesId, input.speciesId))
    }

    const batchRows = await tx
      .select({
        id: productionBatches.id,
        number: productionBatches.number,
        speciesId: productionBatches.speciesId,
        createdAt: productionBatches.createdAt,
      })
      .from(productionBatches)
      .where(and(...conditions))
      .orderBy(asc(productionBatches.number))

    if (batchRows.length === 0) return []

    const batchIds = batchRows.map((b) => b.id)

    const readyMovements = await tx
      .select({
        batchId: nurseryStockMovements.batchId,
        postedAt: sql<string>`min(to_char(${nurseryStockMovements.postedAt} at time zone 'UTC', 'YYYY-MM-DD'))`,
      })
      .from(nurseryStockMovements)
      .where(
        and(
          eq(nurseryStockMovements.tenantId, ctx.tenantId),
          inArray(nurseryStockMovements.batchId, batchIds),
          eq(nurseryStockMovements.type, "ready_in")
        )
      )
      .groupBy(nurseryStockMovements.batchId)

    const readyDateMap = new Map(readyMovements.map((m) => [m.batchId, m.postedAt]))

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
          inArray(nurseryStock.batchId, batchIds)
        )
      )

    const cellsMap = new Map<string, StockCell[]>()
    for (const bId of batchIds) {
      cellsMap.set(bId, [])
    }
    for (const s of stockRows) {
      cellsMap.get(s.batchId)?.push({
        locationId: s.locationId,
        locationName: s.locationName,
        locationType: s.locationType,
        active: s.active,
        onHand: s.onHand,
        reserved: s.reserved,
      })
    }

    const result = batchRows.map((b) => {
      const cells = cellsMap.get(b.id) ?? []
      const onHand = cells.reduce((sum, c) => sum + c.onHand, 0)
      const reserved = cells.reduce((sum, c) => sum + c.reserved, 0)
      const available = batchAvailable(cells)
      const firstReadyDate = readyDateMap.get(b.id) ?? b.createdAt.toISOString().slice(0, 10)

      return {
        batchId: b.id,
        batchNumber: b.number,
        speciesId: b.speciesId,
        firstReadyDate,
        onHand,
        reserved,
        available,
      }
    })

    result.sort((a, b) => {
      const cmp = a.firstReadyDate.localeCompare(b.firstReadyDate)
      if (cmp !== 0) return cmp
      return a.batchNumber.localeCompare(b.batchNumber)
    })

    return result
  }

  if (isTx(db)) {
    return execute(db)
  }
  return runAsTenant(db, ctx, null, execute)
}

export async function getQuotePrint(
  db: Db | Tx,
  ctx: TenantContext,
  id: string
): Promise<OrderDetail & { tenantName: string; headerText: string; tvaRateBp: number }> {
  assertCanReadSales(ctx)
  if (!isUuid(id)) {
    throw new SalesNotFoundError()
  }

  const execute = async (tx: Tx) => {
    const orderDetail = await getOrderHelper(tx, ctx, id)

    if (orderDetail.status !== "draft") {
      throw new SalesBadTransitionError()
    }

    const [tenant] = await tx
      .select({ name: tenants.name })
      .from(tenants)
      .where(eq(tenants.id, ctx.tenantId))

    const tenantName = tenant?.name ?? ""

    const policies = await readPolicies(tx)
    const headerText = policies["sales.invoice_header"]
    const tvaRateBp = policies["sales.tva_rate_bp"]

    return {
      ...orderDetail,
      tenantName,
      headerText,
      tvaRateBp,
    }
  }

  if (isTx(db)) {
    return execute(db)
  }
  return runAsTenant(db, ctx, null, execute)
}
