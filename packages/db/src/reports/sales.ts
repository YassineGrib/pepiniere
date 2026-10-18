import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm"

import {
  rateBp,
  salesMargin,
  type CustomerSegment,
  type OrderStatus,
  type ReportFilter,
} from "@workspace/domain"

import type { Db } from "../client.ts"
import {
  customers,
  deliveries,
  deliveryItems,
  productionBatches,
  salesItems,
  salesOrders,
  salesReturnItems,
  salesReturns,
  treeSpecies,
} from "../schema.ts"
import type { TenantContext } from "../tenant.ts"
import { canSeeMargin, toReportTable, withReportTx, type ReportTable, type SpeciesRef } from "./shared.ts"

export type SalesAggRow = {
  ordered: number
  dispatched: number
  returned: number
  netQty: number
  revenue: bigint
  costOfSales?: bigint
  margin?: bigint
  marginBp?: number | null
}

export type SalesReport = {
  filter: ReportFilter
  marginVisible: boolean
  byCustomer: ReportTable<SalesAggRow & { customerId: string; customerName: string; segment: CustomerSegment }>
  bySpecies: ReportTable<SalesAggRow & SpeciesRef>
  byBatch: ReportTable<SalesAggRow & SpeciesRef & { batchId: string; batchNumber: string }>
  orders: ReportTable<{
    orderId: string
    number: string
    orderDate: string
    customerName: string
    status: OrderStatus
    qty: number
    dispatched: number
    remaining: number
    total: bigint
  }>
  totals: SalesAggRow
}

type MutableAgg = {
  ordered: number
  dispatched: number
  returned: number
  dispatchedItems: Array<{ qty: number; unitPrice: bigint; unitCost: bigint }>
  returnedItems: Array<{ qty: number; unitPrice: bigint; unitCost: bigint }>
}

function createEmptyAgg(): MutableAgg {
  return {
    ordered: 0,
    dispatched: 0,
    returned: 0,
    dispatchedItems: [],
    returnedItems: [],
  }
}

function finalizeAgg(agg: MutableAgg, marginVisible: boolean): SalesAggRow {
  const netQty = agg.dispatched - agg.returned
  const marginCalc = salesMargin({
    dispatched: agg.dispatchedItems,
    returned: agg.returnedItems,
  })
  const revenue = marginCalc.revenue

  if (!marginVisible) {
    return {
      ordered: agg.ordered,
      dispatched: agg.dispatched,
      returned: agg.returned,
      netQty,
      revenue,
    }
  }

  const costOfSales = marginCalc.costOfSales
  const margin = marginCalc.margin
  const marginBp = rateBp(margin, revenue)

  return {
    ordered: agg.ordered,
    dispatched: agg.dispatched,
    returned: agg.returned,
    netQty,
    revenue,
    costOfSales,
    margin,
    marginBp,
  }
}

export async function getSalesReport(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<SalesReport> {
  return withReportTx(db, ctx, "sales", input, async (tx, filter) => {
    const marginVisible = canSeeMargin(ctx)

    // 1. Dispatched items in period
    const deliveryConditions = [
      eq(deliveryItems.tenantId, ctx.tenantId),
      inArray(deliveries.status, ["dispatched", "delivered"]),
      gte(deliveries.deliveryDate, filter.from),
      lte(deliveries.deliveryDate, filter.to),
    ]
    if (filter.customerId) {
      deliveryConditions.push(eq(salesOrders.customerId, filter.customerId))
    }
    if (filter.speciesId) {
      deliveryConditions.push(eq(productionBatches.speciesId, filter.speciesId))
    }
    if (filter.batchId) {
      deliveryConditions.push(eq(deliveryItems.batchId, filter.batchId))
    }

    const dispatchedRows = await tx
      .select({
        deliveryItemId: deliveryItems.id,
        customerId: salesOrders.customerId,
        customerName: customers.name,
        customerSegment: customers.segment,
        batchId: deliveryItems.batchId,
        batchNumber: productionBatches.number,
        speciesId: productionBatches.speciesId,
        speciesNameAr: treeSpecies.nameAr,
        speciesNameFr: treeSpecies.nameFr,
        qty: deliveryItems.qty,
        unitPrice: salesItems.unitPrice,
        unitCostSnapshot: deliveryItems.unitCostSnapshot,
      })
      .from(deliveryItems)
      .innerJoin(deliveries, eq(deliveryItems.deliveryId, deliveries.id))
      .innerJoin(salesOrders, eq(deliveries.orderId, salesOrders.id))
      .innerJoin(customers, eq(salesOrders.customerId, customers.id))
      .innerJoin(salesItems, eq(deliveryItems.itemId, salesItems.id))
      .innerJoin(productionBatches, eq(deliveryItems.batchId, productionBatches.id))
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .where(and(...deliveryConditions))

    // 2. Returned items in period
    const returnConditions = [
      eq(salesReturnItems.tenantId, ctx.tenantId),
      gte(salesReturns.returnDate, filter.from),
      lte(salesReturns.returnDate, filter.to),
    ]
    if (filter.customerId) {
      returnConditions.push(eq(salesReturns.customerId, filter.customerId))
    }
    if (filter.speciesId) {
      returnConditions.push(eq(productionBatches.speciesId, filter.speciesId))
    }
    if (filter.batchId) {
      returnConditions.push(eq(salesReturnItems.batchId, filter.batchId))
    }

    const returnedRows = await tx
      .select({
        returnItemId: salesReturnItems.id,
        customerId: salesReturns.customerId,
        customerName: customers.name,
        customerSegment: customers.segment,
        batchId: salesReturnItems.batchId,
        batchNumber: productionBatches.number,
        speciesId: productionBatches.speciesId,
        speciesNameAr: treeSpecies.nameAr,
        speciesNameFr: treeSpecies.nameFr,
        qty: salesReturnItems.qty,
        unitPrice: salesReturnItems.unitPrice,
        unitCostSnapshot: salesReturnItems.unitCostSnapshot,
      })
      .from(salesReturnItems)
      .innerJoin(salesReturns, eq(salesReturnItems.returnId, salesReturns.id))
      .innerJoin(customers, eq(salesReturns.customerId, customers.id))
      .innerJoin(productionBatches, eq(salesReturnItems.batchId, productionBatches.id))
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .where(and(...returnConditions))

    // 3. Ordered items in period
    const orderConditions = [
      eq(salesItems.tenantId, ctx.tenantId),
      sql`${salesOrders.status} <> 'cancelled'`,
      gte(salesOrders.orderDate, filter.from),
      lte(salesOrders.orderDate, filter.to),
    ]
    if (filter.customerId) {
      orderConditions.push(eq(salesOrders.customerId, filter.customerId))
    }
    if (filter.speciesId) {
      orderConditions.push(eq(productionBatches.speciesId, filter.speciesId))
    }
    if (filter.batchId) {
      orderConditions.push(eq(salesItems.batchId, filter.batchId))
    }

    const orderedRows = await tx
      .select({
        orderId: salesOrders.id,
        customerId: salesOrders.customerId,
        customerName: customers.name,
        customerSegment: customers.segment,
        batchId: salesItems.batchId,
        batchNumber: productionBatches.number,
        speciesId: productionBatches.speciesId,
        speciesNameAr: treeSpecies.nameAr,
        speciesNameFr: treeSpecies.nameFr,
        qty: salesItems.qty,
        unitPrice: salesItems.unitPrice,
      })
      .from(salesItems)
      .innerJoin(salesOrders, eq(salesItems.orderId, salesOrders.id))
      .innerJoin(customers, eq(salesOrders.customerId, customers.id))
      .innerJoin(productionBatches, eq(salesItems.batchId, productionBatches.id))
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .where(and(...orderConditions))

    // 4. Aggregators setup
    const totalsAgg = createEmptyAgg()

    const customerMap = new Map<
      string,
      {
        customerId: string
        customerName: string
        segment: CustomerSegment
        agg: MutableAgg
      }
    >()

    const speciesMap = new Map<
      string,
      {
        speciesId: string
        speciesNameAr: string
        speciesNameFr: string
        agg: MutableAgg
      }
    >()

    const batchMap = new Map<
      string,
      {
        batchId: string
        batchNumber: string
        speciesId: string
        speciesNameAr: string
        speciesNameFr: string
        agg: MutableAgg
      }
    >()

    // Accumulate ordered
    for (const o of orderedRows) {
      totalsAgg.ordered += o.qty

      let c = customerMap.get(o.customerId)
      if (!c) {
        c = {
          customerId: o.customerId,
          customerName: o.customerName,
          segment: o.customerSegment as CustomerSegment,
          agg: createEmptyAgg(),
        }
        customerMap.set(o.customerId, c)
      }
      c.agg.ordered += o.qty

      let sp = speciesMap.get(o.speciesId)
      if (!sp) {
        sp = {
          speciesId: o.speciesId,
          speciesNameAr: o.speciesNameAr,
          speciesNameFr: o.speciesNameFr,
          agg: createEmptyAgg(),
        }
        speciesMap.set(o.speciesId, sp)
      }
      sp.agg.ordered += o.qty

      let b = batchMap.get(o.batchId)
      if (!b) {
        b = {
          batchId: o.batchId,
          batchNumber: o.batchNumber,
          speciesId: o.speciesId,
          speciesNameAr: o.speciesNameAr,
          speciesNameFr: o.speciesNameFr,
          agg: createEmptyAgg(),
        }
        batchMap.set(o.batchId, b)
      }
      b.agg.ordered += o.qty
    }

    // Accumulate dispatched
    for (const d of dispatchedRows) {
      const item = {
        qty: d.qty,
        unitPrice: d.unitPrice,
        unitCost: d.unitCostSnapshot ?? 0n,
      }
      totalsAgg.dispatched += d.qty
      totalsAgg.dispatchedItems.push(item)

      let c = customerMap.get(d.customerId)
      if (!c) {
        c = {
          customerId: d.customerId,
          customerName: d.customerName,
          segment: d.customerSegment as CustomerSegment,
          agg: createEmptyAgg(),
        }
        customerMap.set(d.customerId, c)
      }
      c.agg.dispatched += d.qty
      c.agg.dispatchedItems.push(item)

      let sp = speciesMap.get(d.speciesId)
      if (!sp) {
        sp = {
          speciesId: d.speciesId,
          speciesNameAr: d.speciesNameAr,
          speciesNameFr: d.speciesNameFr,
          agg: createEmptyAgg(),
        }
        speciesMap.set(d.speciesId, sp)
      }
      sp.agg.dispatched += d.qty
      sp.agg.dispatchedItems.push(item)

      let b = batchMap.get(d.batchId)
      if (!b) {
        b = {
          batchId: d.batchId,
          batchNumber: d.batchNumber,
          speciesId: d.speciesId,
          speciesNameAr: d.speciesNameAr,
          speciesNameFr: d.speciesNameFr,
          agg: createEmptyAgg(),
        }
        batchMap.set(d.batchId, b)
      }
      b.agg.dispatched += d.qty
      b.agg.dispatchedItems.push(item)
    }

    // Accumulate returned
    for (const r of returnedRows) {
      const item = {
        qty: r.qty,
        unitPrice: r.unitPrice,
        unitCost: r.unitCostSnapshot ?? 0n,
      }
      totalsAgg.returned += r.qty
      totalsAgg.returnedItems.push(item)

      let c = customerMap.get(r.customerId)
      if (!c) {
        c = {
          customerId: r.customerId,
          customerName: r.customerName,
          segment: r.customerSegment as CustomerSegment,
          agg: createEmptyAgg(),
        }
        customerMap.set(r.customerId, c)
      }
      c.agg.returned += r.qty
      c.agg.returnedItems.push(item)

      let sp = speciesMap.get(r.speciesId)
      if (!sp) {
        sp = {
          speciesId: r.speciesId,
          speciesNameAr: r.speciesNameAr,
          speciesNameFr: r.speciesNameFr,
          agg: createEmptyAgg(),
        }
        speciesMap.set(r.speciesId, sp)
      }
      sp.agg.returned += r.qty
      sp.agg.returnedItems.push(item)

      let b = batchMap.get(r.batchId)
      if (!b) {
        b = {
          batchId: r.batchId,
          batchNumber: r.batchNumber,
          speciesId: r.speciesId,
          speciesNameAr: r.speciesNameAr,
          speciesNameFr: r.speciesNameFr,
          agg: createEmptyAgg(),
        }
        batchMap.set(r.batchId, b)
      }
      b.agg.returned += r.qty
      b.agg.returnedItems.push(item)
    }

    const byCustomerRows = Array.from(customerMap.values()).map((c) => ({
      customerId: c.customerId,
      customerName: c.customerName,
      segment: c.segment,
      ...finalizeAgg(c.agg, marginVisible),
    }))
    byCustomerRows.sort((a, b) => a.customerName.localeCompare(b.customerName))

    const bySpeciesRows = Array.from(speciesMap.values()).map((sp) => ({
      speciesId: sp.speciesId,
      speciesNameAr: sp.speciesNameAr,
      speciesNameFr: sp.speciesNameFr,
      ...finalizeAgg(sp.agg, marginVisible),
    }))
    bySpeciesRows.sort((a, b) => a.speciesNameFr.localeCompare(b.speciesNameFr))

    const byBatchRows = Array.from(batchMap.values()).map((b) => ({
      batchId: b.batchId,
      batchNumber: b.batchNumber,
      speciesId: b.speciesId,
      speciesNameAr: b.speciesNameAr,
      speciesNameFr: b.speciesNameFr,
      ...finalizeAgg(b.agg, marginVisible),
    }))
    byBatchRows.sort((a, b) => a.batchNumber.localeCompare(b.batchNumber))

    const totals = finalizeAgg(totalsAgg, marginVisible)

    // 5. Orders table in period
    const orderFilters = [
      eq(salesOrders.tenantId, ctx.tenantId),
      gte(salesOrders.orderDate, filter.from),
      lte(salesOrders.orderDate, filter.to),
    ]
    if (filter.customerId) {
      orderFilters.push(eq(salesOrders.customerId, filter.customerId))
    }
    if (filter.batchId) {
      orderFilters.push(
        sql`exists (
          select 1 from ${salesItems}
          where ${salesItems.tenantId} = ${ctx.tenantId}
            and ${salesItems.orderId} = ${salesOrders.id}
            and ${salesItems.batchId} = ${filter.batchId}
        )`
      )
    } else if (filter.speciesId) {
      orderFilters.push(
        sql`exists (
          select 1 from ${salesItems}
          inner join ${productionBatches} on ${salesItems.batchId} = ${productionBatches.id}
          where ${salesItems.tenantId} = ${ctx.tenantId}
            and ${salesItems.orderId} = ${salesOrders.id}
            and ${productionBatches.speciesId} = ${filter.speciesId}
        )`
      )
    }

    const orderHeaders = await tx
      .select({
        orderId: salesOrders.id,
        number: salesOrders.number,
        orderDate: salesOrders.orderDate,
        customerName: customers.name,
        status: salesOrders.status,
        closedShort: salesOrders.closedShort,
      })
      .from(salesOrders)
      .innerJoin(customers, eq(salesOrders.customerId, customers.id))
      .where(and(...orderFilters))
      .orderBy(asc(salesOrders.orderDate), asc(salesOrders.number))
      .limit(2001)

    const orderIds = orderHeaders.map((o) => o.orderId)
    const orderLinesMap = new Map<
      string,
      Array<{ qty: number; dispatchedQty: number; unitPrice: bigint }>
    >()

    if (orderIds.length > 0) {
      const orderLines = await tx
        .select({
          orderId: salesItems.orderId,
          qty: salesItems.qty,
          dispatchedQty: salesItems.dispatchedQty,
          unitPrice: salesItems.unitPrice,
        })
        .from(salesItems)
        .where(
          and(
            eq(salesItems.tenantId, ctx.tenantId),
            inArray(salesItems.orderId, orderIds)
          )
        )

      for (const line of orderLines) {
        let list = orderLinesMap.get(line.orderId)
        if (!list) {
          list = []
          orderLinesMap.set(line.orderId, list)
        }
        list.push(line)
      }
    }

    const orderTableRows = orderHeaders.map((o) => {
      const lines = orderLinesMap.get(o.orderId) ?? []
      let qty = 0
      let dispatched = 0
      let total = 0n
      for (const l of lines) {
        qty += l.qty
        dispatched += l.dispatchedQty
        total += BigInt(l.qty) * l.unitPrice
      }
      const isOpen =
        o.status !== "delivered" && o.status !== "cancelled" && !o.closedShort
      const remaining = isOpen ? Math.max(0, qty - dispatched) : 0
      return {
        orderId: o.orderId,
        number: o.number,
        orderDate: o.orderDate,
        customerName: o.customerName,
        status: o.status as OrderStatus,
        qty,
        dispatched,
        remaining,
        total,
      }
    })

    return {
      filter,
      marginVisible,
      byCustomer: toReportTable(byCustomerRows),
      bySpecies: toReportTable(bySpeciesRows),
      byBatch: toReportTable(byBatchRows),
      orders: toReportTable(orderTableRows),
      totals,
    }
  })
}
