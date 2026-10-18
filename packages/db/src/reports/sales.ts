import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm"

import {
  rateBp,
  REPORT_ROW_LIMIT,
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
  dispatchedRevenue: bigint
  dispatchedCost: bigint
  returnedRevenue: bigint
  returnedCost: bigint
}

function createEmptyAgg(): MutableAgg {
  return {
    ordered: 0,
    dispatched: 0,
    returned: 0,
    dispatchedRevenue: 0n,
    dispatchedCost: 0n,
    returnedRevenue: 0n,
    returnedCost: 0n,
  }
}

function finalizeAgg(agg: MutableAgg, marginVisible: boolean): SalesAggRow {
  const netQty = agg.dispatched - agg.returned
  const revenue = agg.dispatchedRevenue - agg.returnedRevenue

  if (!marginVisible) {
    return {
      ordered: agg.ordered,
      dispatched: agg.dispatched,
      returned: agg.returned,
      netQty,
      revenue,
    }
  }

  const costOfSales = agg.dispatchedCost - agg.returnedCost
  const margin = revenue - costOfSales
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

    // 1. Dispatched items in period: grouped by (customer, species, batch) in SQL
    const deliveryConditions = [
      eq(deliveryItems.tenantId, ctx.tenantId),
      eq(deliveries.tenantId, ctx.tenantId),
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
        customerId: salesOrders.customerId,
        customerName: customers.name,
        customerSegment: customers.segment,
        batchId: deliveryItems.batchId,
        batchNumber: productionBatches.number,
        speciesId: productionBatches.speciesId,
        speciesNameAr: treeSpecies.nameAr,
        speciesNameFr: treeSpecies.nameFr,
        qty: sql<number>`coalesce(sum(${deliveryItems.qty}), 0)::int`,
        revenue: sql<bigint>`coalesce(sum((${deliveryItems.qty})::bigint * (${salesItems.unitPrice})::bigint), 0)::bigint`.mapWith(BigInt),
        cost: sql<bigint>`coalesce(sum((${deliveryItems.qty})::bigint * coalesce((${deliveryItems.unitCostSnapshot})::bigint, 0::bigint)), 0)::bigint`.mapWith(BigInt),
      })
      .from(deliveryItems)
      .innerJoin(deliveries, eq(deliveryItems.deliveryId, deliveries.id))
      .innerJoin(salesOrders, eq(deliveries.orderId, salesOrders.id))
      .innerJoin(customers, eq(salesOrders.customerId, customers.id))
      .innerJoin(salesItems, eq(deliveryItems.itemId, salesItems.id))
      .innerJoin(productionBatches, eq(deliveryItems.batchId, productionBatches.id))
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .where(and(...deliveryConditions))
      .groupBy(
        salesOrders.customerId,
        customers.name,
        customers.segment,
        deliveryItems.batchId,
        productionBatches.number,
        productionBatches.speciesId,
        treeSpecies.nameAr,
        treeSpecies.nameFr
      )
      .limit(REPORT_ROW_LIMIT + 1)

    // 2. Returned items in period: grouped by (customer, species, batch) in SQL
    const returnConditions = [
      eq(salesReturnItems.tenantId, ctx.tenantId),
      eq(salesReturns.tenantId, ctx.tenantId),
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
        customerId: salesReturns.customerId,
        customerName: customers.name,
        customerSegment: customers.segment,
        batchId: salesReturnItems.batchId,
        batchNumber: productionBatches.number,
        speciesId: productionBatches.speciesId,
        speciesNameAr: treeSpecies.nameAr,
        speciesNameFr: treeSpecies.nameFr,
        qty: sql<number>`coalesce(sum(${salesReturnItems.qty}), 0)::int`,
        revenue: sql<bigint>`coalesce(sum((${salesReturnItems.qty})::bigint * (${salesReturnItems.unitPrice})::bigint), 0)::bigint`.mapWith(BigInt),
        cost: sql<bigint>`coalesce(sum((${salesReturnItems.qty})::bigint * coalesce((${salesReturnItems.unitCostSnapshot})::bigint, 0::bigint)), 0)::bigint`.mapWith(BigInt),
      })
      .from(salesReturnItems)
      .innerJoin(salesReturns, eq(salesReturnItems.returnId, salesReturns.id))
      .innerJoin(customers, eq(salesReturns.customerId, customers.id))
      .innerJoin(productionBatches, eq(salesReturnItems.batchId, productionBatches.id))
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .where(and(...returnConditions))
      .groupBy(
        salesReturns.customerId,
        customers.name,
        customers.segment,
        salesReturnItems.batchId,
        productionBatches.number,
        productionBatches.speciesId,
        treeSpecies.nameAr,
        treeSpecies.nameFr
      )
      .limit(REPORT_ROW_LIMIT + 1)

    // 3. Ordered items in period: grouped by (customer, species, batch) in SQL
    const orderConditions = [
      eq(salesItems.tenantId, ctx.tenantId),
      eq(salesOrders.tenantId, ctx.tenantId),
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
        customerId: salesOrders.customerId,
        customerName: customers.name,
        customerSegment: customers.segment,
        batchId: salesItems.batchId,
        batchNumber: productionBatches.number,
        speciesId: productionBatches.speciesId,
        speciesNameAr: treeSpecies.nameAr,
        speciesNameFr: treeSpecies.nameFr,
        qty: sql<number>`coalesce(sum(${salesItems.qty}), 0)::int`,
      })
      .from(salesItems)
      .innerJoin(salesOrders, eq(salesItems.orderId, salesOrders.id))
      .innerJoin(customers, eq(salesOrders.customerId, customers.id))
      .innerJoin(productionBatches, eq(salesItems.batchId, productionBatches.id))
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .where(and(...orderConditions))
      .groupBy(
        salesOrders.customerId,
        customers.name,
        customers.segment,
        salesItems.batchId,
        productionBatches.number,
        productionBatches.speciesId,
        treeSpecies.nameAr,
        treeSpecies.nameFr
      )
      .limit(REPORT_ROW_LIMIT + 1)

    const isTruncated =
      dispatchedRows.length > REPORT_ROW_LIMIT ||
      returnedRows.length > REPORT_ROW_LIMIT ||
      orderedRows.length > REPORT_ROW_LIMIT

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
      const q = Number(o.qty)
      totalsAgg.ordered += q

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
      c.agg.ordered += q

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
      sp.agg.ordered += q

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
      b.agg.ordered += q
    }

    // Accumulate dispatched
    for (const d of dispatchedRows) {
      const q = Number(d.qty)
      const rev = BigInt(d.revenue)
      const cost = BigInt(d.cost)

      totalsAgg.dispatched += q
      totalsAgg.dispatchedRevenue += rev
      totalsAgg.dispatchedCost += cost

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
      c.agg.dispatched += q
      c.agg.dispatchedRevenue += rev
      c.agg.dispatchedCost += cost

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
      sp.agg.dispatched += q
      sp.agg.dispatchedRevenue += rev
      sp.agg.dispatchedCost += cost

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
      b.agg.dispatched += q
      b.agg.dispatchedRevenue += rev
      b.agg.dispatchedCost += cost
    }

    // Accumulate returned
    for (const r of returnedRows) {
      const q = Number(r.qty)
      const rev = BigInt(r.revenue)
      const cost = BigInt(r.cost)

      totalsAgg.returned += q
      totalsAgg.returnedRevenue += rev
      totalsAgg.returnedCost += cost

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
      c.agg.returned += q
      c.agg.returnedRevenue += rev
      c.agg.returnedCost += cost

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
      sp.agg.returned += q
      sp.agg.returnedRevenue += rev
      sp.agg.returnedCost += cost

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
      b.agg.returned += q
      b.agg.returnedRevenue += rev
      b.agg.returnedCost += cost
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
      .limit(REPORT_ROW_LIMIT + 1)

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

    const byBatchTable = toReportTable(byBatchRows)
    if (isTruncated) {
      byBatchTable.truncated = true
    }

    return {
      filter,
      marginVisible,
      byCustomer: toReportTable(byCustomerRows),
      bySpecies: toReportTable(bySpeciesRows),
      byBatch: byBatchTable,
      orders: toReportTable(orderTableRows),
      totals,
    }
  })
}
