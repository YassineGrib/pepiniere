import { and, asc, eq, inArray, sql } from "drizzle-orm"

import { can, salesMargin } from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import {
  deliveries,
  deliveryItems,
  productionBatches,
  salesItems,
  salesOrders,
  salesReturnItems,
  salesReturns,
} from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import { SalesNotFoundError } from "./shared.ts"
import { withTx } from "./payments.ts"

export type OrderMarginLine = {
  batchNumber: string
  soldQty: number
  revenue: bigint
  costOfSales: bigint
}

export type OrderMarginResult = {
  revenue: bigint
  costOfSales: bigint
  margin: bigint
  lines: OrderMarginLine[]
}

export async function getOrderMargin(
  db: Db | Tx,
  ctx: TenantContext,
  orderId: string
): Promise<OrderMarginResult> {
  if (!can(ctx.permissions, "reports.view.finance")) {
    throw new PermissionDeniedError("reports.view.finance")
  }

  return withTx(db, ctx, null, async (tx) => {
    // 1. Verify order exists
    const [order] = await tx
      .select({ id: salesOrders.id })
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.tenantId, ctx.tenantId),
          eq(salesOrders.id, orderId)
        )
      )

    if (!order) {
      throw new SalesNotFoundError()
    }

    // 2. Query dispatched or delivered deliveries for this order
    const delivs = await tx
      .select({ id: deliveries.id })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.orderId, orderId),
          inArray(deliveries.status, ["dispatched", "delivered"])
        )
      )

    if (delivs.length === 0) {
      return {
        revenue: 0n,
        costOfSales: 0n,
        margin: 0n,
        lines: [],
      }
    }

    const deliveryIds = delivs.map((d) => d.id)

    // 3. Query all delivery items for these deliveries
    const delItems = await tx
      .select({
        id: deliveryItems.id,
        batchNumber: productionBatches.number,
        qty: deliveryItems.qty,
        unitCostSnapshot: deliveryItems.unitCostSnapshot,
        unitPrice: salesItems.unitPrice,
      })
      .from(deliveryItems)
      .innerJoin(
        productionBatches,
        eq(deliveryItems.batchId, productionBatches.id)
      )
      .innerJoin(salesItems, eq(deliveryItems.itemId, salesItems.id))
      .where(
        and(
          eq(deliveryItems.tenantId, ctx.tenantId),
          inArray(deliveryItems.deliveryId, deliveryIds)
        )
      )
      .orderBy(asc(productionBatches.number), asc(deliveryItems.id))

    // 4. Query all return items for these deliveries
    const retItems = await tx
      .select({
        id: salesReturnItems.id,
        deliveryItemId: salesReturnItems.deliveryItemId,
        qty: salesReturnItems.qty,
        unitPrice: salesReturnItems.unitPrice,
        unitCostSnapshot: salesReturnItems.unitCostSnapshot,
      })
      .from(salesReturnItems)
      .innerJoin(salesReturns, eq(salesReturnItems.returnId, salesReturns.id))
      .where(
        and(
          eq(salesReturnItems.tenantId, ctx.tenantId),
          inArray(salesReturns.deliveryId, deliveryIds)
        )
      )

    // Map deliveryItemId -> batchNumber to attribute returns to lines
    const delItemBatchMap = new Map(delItems.map((d) => [d.id, d.batchNumber]))

    // Group by batchNumber
    const linesMap = new Map<string, OrderMarginLine>()

    for (const di of delItems) {
      let line = linesMap.get(di.batchNumber)
      if (!line) {
        line = {
          batchNumber: di.batchNumber,
          soldQty: 0,
          revenue: 0n,
          costOfSales: 0n,
        }
        linesMap.set(di.batchNumber, line)
      }
      const q = di.qty
      const cost = di.unitCostSnapshot ?? 0n
      line.soldQty += q
      line.revenue += BigInt(q) * di.unitPrice
      line.costOfSales += BigInt(q) * cost
    }

    for (const ri of retItems) {
      const batchNum = delItemBatchMap.get(ri.deliveryItemId)
      if (!batchNum) continue
      const line = linesMap.get(batchNum)
      if (!line) continue
      const q = ri.qty
      const cost = ri.unitCostSnapshot ?? 0n
      line.soldQty -= q
      line.revenue -= BigInt(q) * ri.unitPrice
      line.costOfSales -= BigInt(q) * cost
    }

    const lines = Array.from(linesMap.values())
    let totalRevenue = 0n
    let totalCostOfSales = 0n
    for (const l of lines) {
      totalRevenue += l.revenue
      totalCostOfSales += l.costOfSales
    }
    const totalMargin = totalRevenue - totalCostOfSales

    return {
      revenue: totalRevenue,
      costOfSales: totalCostOfSales,
      margin: totalMargin,
      lines,
    }
  })
}

export async function computeMargin(
  tx: Tx,
  ctx: TenantContext,
  filter: {
    orderId?: string
    batchId?: string
    customerId?: string
    from?: string
    to?: string
  }
): Promise<{ revenue: bigint; costOfSales: bigint; margin: bigint }> {
  const deliveryConditions = [
    eq(deliveryItems.tenantId, ctx.tenantId),
    inArray(deliveries.status, ["dispatched", "delivered"]),
  ]

  if (filter.orderId) {
    deliveryConditions.push(eq(deliveries.orderId, filter.orderId))
  }
  if (filter.batchId) {
    deliveryConditions.push(eq(deliveryItems.batchId, filter.batchId))
  }
  if (filter.customerId) {
    deliveryConditions.push(eq(salesOrders.customerId, filter.customerId))
  }
  if (filter.from) {
    deliveryConditions.push(sql`${deliveries.deliveryDate} >= ${filter.from}`)
  }
  if (filter.to) {
    deliveryConditions.push(sql`${deliveries.deliveryDate} <= ${filter.to}`)
  }

  const dispatchedRows = await tx
    .select({
      qty: deliveryItems.qty,
      unitPrice: salesItems.unitPrice,
      unitCostSnapshot: deliveryItems.unitCostSnapshot,
    })
    .from(deliveryItems)
    .innerJoin(deliveries, eq(deliveryItems.deliveryId, deliveries.id))
    .innerJoin(salesOrders, eq(deliveries.orderId, salesOrders.id))
    .innerJoin(salesItems, eq(deliveryItems.itemId, salesItems.id))
    .where(and(...deliveryConditions))

  const returnConditions = [
    eq(salesReturnItems.tenantId, ctx.tenantId),
    inArray(deliveries.status, ["dispatched", "delivered"]),
  ]

  if (filter.orderId) {
    returnConditions.push(eq(deliveries.orderId, filter.orderId))
  }
  if (filter.batchId) {
    returnConditions.push(eq(salesReturnItems.batchId, filter.batchId))
  }
  if (filter.customerId) {
    returnConditions.push(eq(salesOrders.customerId, filter.customerId))
  }
  if (filter.from) {
    returnConditions.push(sql`${salesReturns.returnDate} >= ${filter.from}`)
  }
  if (filter.to) {
    returnConditions.push(sql`${salesReturns.returnDate} <= ${filter.to}`)
  }

  const returnedRows = await tx
    .select({
      qty: salesReturnItems.qty,
      unitPrice: salesReturnItems.unitPrice,
      unitCostSnapshot: salesReturnItems.unitCostSnapshot,
    })
    .from(salesReturnItems)
    .innerJoin(salesReturns, eq(salesReturnItems.returnId, salesReturns.id))
    .innerJoin(deliveries, eq(salesReturns.deliveryId, deliveries.id))
    .innerJoin(salesOrders, eq(deliveries.orderId, salesOrders.id))
    .where(and(...returnConditions))

  return salesMargin({
    dispatched: dispatchedRows.map((d) => ({
      qty: d.qty,
      unitPrice: d.unitPrice,
      unitCost: d.unitCostSnapshot ?? 0n,
    })),
    returned: returnedRows.map((r) => ({
      qty: r.qty,
      unitPrice: r.unitPrice,
      unitCost: r.unitCostSnapshot ?? 0n,
    })),
  })
}
