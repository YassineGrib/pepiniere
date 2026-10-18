import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm"

import {
  can,
  periodPreset,
  todayInAlgeria,
  weightedUnitCost,
} from "@workspace/domain"

import type { Db } from "../client.ts"
import { computeBatchCost } from "../costing/batch-cost.ts"
import {
  batchOperations,
  customerPayments,
  customers,
  deliveries,
  deliveryItems,
  invoices,
  productionBatches,
  qualityChecks,
  salesItems,
  salesOrders,
  salesReturnItems,
  salesReturns,
  treeSpecies,
} from "../schema.ts"
import { loadInvoiceAllocated } from "../sales/shared.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import type { SpeciesRef } from "./shared.ts"

export type DashboardData = {
  today: string
  productionToday?: {
    filledGood: number
    filledDamaged: number
    sown: number
    batches: number
  }
  batchesByStatus?: {
    in_production: number
    growing: number
    quality_review: number
    ready: number
  }
  ordersToDeliver?: {
    count: number
    remainingQty: number
    oldest: Array<{
      orderId: string
      number: string
      customerName: string
      orderDate: string
      remaining: number
    }>
  }
  salesMonth?: {
    month: string
    dispatchedQty: number
    returnedQty: number
    revenue: bigint
    previousRevenue: bigint
    lastSixMonths: Array<{ month: string; revenue: bigint }>
  }
  receivables?: {
    balance: bigint
    openInvoices: number
    overdueCount: number
    overdueAmount: bigint
  }
  costMargin?: {
    species: Array<
      SpeciesRef & {
        perHealthy: bigint | null
        revenue: bigint
        margin: bigint
      }
    >
    truncated?: boolean
  }
}

function getLastSixMonths(currentMonth: string): string[] {
  const parts = currentMonth.split("-")
  const y = Number(parts[0])
  const m = Number(parts[1])
  const months: string[] = []
  for (let i = 5; i >= 0; i--) {
    let year = y
    let month = m - i
    while (month < 1) {
      month += 12
      year -= 1
    }
    months.push(`${year}-${String(month).padStart(2, "0")}`)
  }
  return months
}

export async function getDashboard(
  db: Db,
  ctx: TenantContext
): Promise<DashboardData> {
  const today = todayInAlgeria()

  return runAsTenant(db, ctx, null, async (tx) => {
    const data: DashboardData = { today }

    // 1. Production today (reports.view.production or batch.create)
    if (
      can(ctx.permissions, "reports.view.production") ||
      can(ctx.permissions, "batch.create")
    ) {
      const [prod] = await tx
        .select({
          filledGood: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'filling' then ${batchOperations.goodSachets} else 0 end), 0)::int`,
          filledDamaged: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'filling' then ${batchOperations.damagedSachets} else 0 end), 0)::int`,
          sown: sql<number>`coalesce(sum(case when ${batchOperations.type} = 'sowing' then ${batchOperations.sachetsSown} else 0 end), 0)::int`,
          batches: sql<number>`count(distinct ${batchOperations.batchId})::int`,
        })
        .from(batchOperations)
        .where(
          and(
            eq(batchOperations.tenantId, ctx.tenantId),
            eq(batchOperations.status, "posted"),
            eq(batchOperations.opDate, today)
          )
        )

      data.productionToday = {
        filledGood: Number(prod?.filledGood ?? 0),
        filledDamaged: Number(prod?.filledDamaged ?? 0),
        sown: Number(prod?.sown ?? 0),
        batches: Number(prod?.batches ?? 0),
      }
    }

    // 2. Batches by status (reports.view.production)
    if (can(ctx.permissions, "reports.view.production")) {
      const statusRows = await tx
        .select({
          status: productionBatches.status,
          count: sql<number>`count(*)::int`,
        })
        .from(productionBatches)
        .where(
          and(
            eq(productionBatches.tenantId, ctx.tenantId),
            inArray(productionBatches.status, [
              "in_production",
              "growing",
              "quality_review",
              "ready",
            ])
          )
        )
        .groupBy(productionBatches.status)

      const batchesByStatus = {
        in_production: 0,
        growing: 0,
        quality_review: 0,
        ready: 0,
      }

      for (const row of statusRows) {
        if (row.status === "in_production") batchesByStatus.in_production = Number(row.count)
        else if (row.status === "growing") batchesByStatus.growing = Number(row.count)
        else if (row.status === "quality_review") batchesByStatus.quality_review = Number(row.count)
        else if (row.status === "ready") batchesByStatus.ready = Number(row.count)
      }

      data.batchesByStatus = batchesByStatus
    }

    // 3. Orders to deliver (sales.create or reports.view.sales)
    if (
      can(ctx.permissions, "sales.create") ||
      can(ctx.permissions, "reports.view.sales")
    ) {
      const openOrdersSubquery = tx
        .select({
          orderId: salesOrders.id,
          remaining: sql<number>`coalesce(sum(${salesItems.qty} - ${salesItems.dispatchedQty}), 0)::int`.as("remaining"),
        })
        .from(salesOrders)
        .innerJoin(
          salesItems,
          and(
            eq(salesOrders.id, salesItems.orderId),
            eq(salesItems.tenantId, ctx.tenantId)
          )
        )
        .where(
          and(
            eq(salesOrders.tenantId, ctx.tenantId),
            inArray(salesOrders.status, ["confirmed", "partially_delivered"])
          )
        )
        .groupBy(salesOrders.id)
        .having(sql`coalesce(sum(${salesItems.qty} - ${salesItems.dispatchedQty}), 0) > 0`)
        .as("open_orders")

      const totals = await tx
        .select({
          count: sql<number>`count(*)::int`,
          remainingQty: sql<number>`coalesce(sum(${openOrdersSubquery.remaining}), 0)::int`,
        })
        .from(openOrdersSubquery)

      const oldestRows = await tx
        .select({
          orderId: salesOrders.id,
          number: salesOrders.number,
          customerName: customers.name,
          orderDate: salesOrders.orderDate,
          remaining: sql<number>`coalesce(sum(${salesItems.qty} - ${salesItems.dispatchedQty}), 0)::int`,
        })
        .from(salesOrders)
        .innerJoin(
          customers,
          and(
            eq(salesOrders.customerId, customers.id),
            eq(customers.tenantId, ctx.tenantId)
          )
        )
        .innerJoin(
          salesItems,
          and(
            eq(salesOrders.id, salesItems.orderId),
            eq(salesItems.tenantId, ctx.tenantId)
          )
        )
        .where(
          and(
            eq(salesOrders.tenantId, ctx.tenantId),
            inArray(salesOrders.status, ["confirmed", "partially_delivered"])
          )
        )
        .groupBy(
          salesOrders.id,
          salesOrders.number,
          customers.name,
          salesOrders.orderDate,
          salesOrders.createdAt
        )
        .having(sql`coalesce(sum(${salesItems.qty} - ${salesItems.dispatchedQty}), 0) > 0`)
        .orderBy(
          asc(salesOrders.orderDate),
          asc(salesOrders.createdAt),
          asc(salesOrders.id)
        )
        .limit(5)

      const count = Number(totals[0]?.count ?? 0)
      const remainingQty = Number(totals[0]?.remainingQty ?? 0)
      const oldest = oldestRows.map((row) => ({
        orderId: row.orderId,
        number: row.number,
        customerName: row.customerName,
        orderDate: row.orderDate,
        remaining: Math.max(0, Number(row.remaining)),
      }))

      data.ordersToDeliver = {
        count,
        remainingQty,
        oldest,
      }
    }

    // 4. Sales month (reports.view.sales)
    if (can(ctx.permissions, "reports.view.sales")) {
      const currentMonth = today.slice(0, 7)
      const months = getLastSixMonths(currentMonth)
      const earliestDate = `${months[0]}-01`
      const parts = currentMonth.split("-").map(Number)
      const curY = parts[0] ?? 2026
      const curM = parts[1] ?? 1
      const daysInCurMonth = new Date(Date.UTC(curY, curM, 0)).getUTCDate()
      const monthEnd = `${currentMonth}-${String(daysInCurMonth).padStart(2, "0")}`

      const deliveryRows = await tx
        .select({
          month: sql<string>`to_char(${deliveries.deliveryDate}, 'YYYY-MM')`,
          dispatchedQty: sql<number>`coalesce(sum(${deliveryItems.qty}), 0)::int`,
          revenue: sql<bigint>`coalesce(sum(${deliveryItems.qty} * ${salesItems.unitPrice}), 0)::bigint`,
        })
        .from(deliveries)
        .innerJoin(
          deliveryItems,
          and(
            eq(deliveries.id, deliveryItems.deliveryId),
            eq(deliveryItems.tenantId, ctx.tenantId)
          )
        )
        .innerJoin(
          salesItems,
          and(
            eq(deliveryItems.itemId, salesItems.id),
            eq(salesItems.tenantId, ctx.tenantId)
          )
        )
        .where(
          and(
            eq(deliveries.tenantId, ctx.tenantId),
            inArray(deliveries.status, ["dispatched", "delivered"]),
            gte(deliveries.deliveryDate, earliestDate),
            lte(deliveries.deliveryDate, monthEnd)
          )
        )
        .groupBy(sql`to_char(${deliveries.deliveryDate}, 'YYYY-MM')`)

      const returnRows = await tx
        .select({
          month: sql<string>`to_char(${salesReturns.returnDate}, 'YYYY-MM')`,
          returnedQty: sql<number>`coalesce(sum(${salesReturnItems.qty}), 0)::int`,
          revenue: sql<bigint>`coalesce(sum(${salesReturnItems.qty} * ${salesReturnItems.unitPrice}), 0)::bigint`,
        })
        .from(salesReturns)
        .innerJoin(
          salesReturnItems,
          and(
            eq(salesReturns.id, salesReturnItems.returnId),
            eq(salesReturnItems.tenantId, ctx.tenantId)
          )
        )
        .where(
          and(
            eq(salesReturns.tenantId, ctx.tenantId),
            gte(salesReturns.returnDate, earliestDate),
            lte(salesReturns.returnDate, monthEnd)
          )
        )
        .groupBy(sql`to_char(${salesReturns.returnDate}, 'YYYY-MM')`)

      const deliveryByMonth = new Map<string, { qty: number; revenue: bigint }>()
      for (const r of deliveryRows) {
        deliveryByMonth.set(r.month, {
          qty: Number(r.dispatchedQty),
          revenue: BigInt(r.revenue),
        })
      }

      const returnByMonth = new Map<string, { qty: number; revenue: bigint }>()
      for (const r of returnRows) {
        returnByMonth.set(r.month, {
          qty: Number(r.returnedQty),
          revenue: BigInt(r.revenue),
        })
      }

      const lastSixMonths = months.map((m) => {
        const dRev = deliveryByMonth.get(m)?.revenue ?? 0n
        const rRev = returnByMonth.get(m)?.revenue ?? 0n
        return {
          month: m,
          revenue: dRev - rRev,
        }
      })

      const curDel = deliveryByMonth.get(currentMonth)
      const curRet = returnByMonth.get(currentMonth)
      const dispatchedQty = curDel?.qty ?? 0
      const returnedQty = curRet?.qty ?? 0
      const revenue = (curDel?.revenue ?? 0n) - (curRet?.revenue ?? 0n)
      const previousRevenue = lastSixMonths[4]?.revenue ?? 0n

      data.salesMonth = {
        month: currentMonth,
        dispatchedQty,
        returnedQty,
        revenue,
        previousRevenue,
        lastSixMonths,
      }
    }

    // 5. Receivables (reports.view.finance)
    if (can(ctx.permissions, "reports.view.finance")) {
      const issuedInvoices = await tx
        .select({
          id: invoices.id,
          total: invoices.total,
          dueDate: invoices.dueDate,
        })
        .from(invoices)
        .where(
          and(
            eq(invoices.tenantId, ctx.tenantId),
            eq(invoices.status, "issued")
          )
        )

      const invoiceIds = issuedInvoices.map((i) => i.id)
      const allocatedMap = await loadInvoiceAllocated(tx, ctx, invoiceIds)

      let openInvoices = 0
      let overdueCount = 0
      let overdueAmount = 0n

      for (const inv of issuedInvoices) {
        const allocated = allocatedMap.get(inv.id) ?? 0n
        const open = inv.total - allocated
        if (open > 0n) {
          openInvoices += 1
          if (inv.dueDate < today) {
            overdueCount += 1
            overdueAmount += open
          }
        }
      }

      const [invoicedRow] = await tx
        .select({
          total: sql<bigint>`coalesce(sum(${invoices.total}), 0)::bigint`,
        })
        .from(invoices)
        .where(
          and(
            eq(invoices.tenantId, ctx.tenantId),
            eq(invoices.status, "issued")
          )
        )

      const [paidRow] = await tx
        .select({
          total: sql<bigint>`coalesce(sum(${customerPayments.amount}), 0)::bigint`,
        })
        .from(customerPayments)
        .where(
          and(
            eq(customerPayments.tenantId, ctx.tenantId),
            sql`${customerPayments.reversesId} is null`,
            sql`${customerPayments.id} not in (
              select ${customerPayments.reversesId}
              from ${customerPayments}
              where ${customerPayments.tenantId} = ${ctx.tenantId}
                and ${customerPayments.reversesId} is not null
            )`
          )
        )

      const [creditsRow] = await tx
        .select({
          total: sql<bigint>`coalesce(sum(${salesReturns.creditAmount}), 0)::bigint`,
        })
        .from(salesReturns)
        .where(eq(salesReturns.tenantId, ctx.tenantId))

      const totalInvoiced = BigInt(invoicedRow?.total ?? 0n)
      const totalNetPaid = BigInt(paidRow?.total ?? 0n)
      const totalCredits = BigInt(creditsRow?.total ?? 0n)
      const balance = totalInvoiced - totalNetPaid - totalCredits

      data.receivables = {
        balance,
        openInvoices,
        overdueCount,
        overdueAmount,
      }
    }

    // 6. Cost & Margin (reports.view.finance)
    if (can(ctx.permissions, "reports.view.finance")) {
      const { from: from12m } = periodPreset("last_12_months", today)

      const checkedBatches = await tx
        .select({
          batchId: qualityChecks.batchId,
          batchNumber: productionBatches.number,
          speciesId: productionBatches.speciesId,
          speciesNameAr: treeSpecies.nameAr,
          speciesNameFr: treeSpecies.nameFr,
        })
        .from(qualityChecks)
        .innerJoin(
          productionBatches,
          and(
            eq(qualityChecks.batchId, productionBatches.id),
            eq(productionBatches.tenantId, ctx.tenantId)
          )
        )
        .innerJoin(
          treeSpecies,
          and(
            eq(productionBatches.speciesId, treeSpecies.id),
            eq(treeSpecies.tenantId, ctx.tenantId)
          )
        )
        .where(
          and(
            eq(qualityChecks.tenantId, ctx.tenantId),
            eq(qualityChecks.status, "approved"),
            gte(qualityChecks.checkDate, from12m),
            lte(qualityChecks.checkDate, today),
            sql`${productionBatches.status} <> 'cancelled'`
          )
        )
        .orderBy(
          desc(qualityChecks.checkDate),
          desc(qualityChecks.approvedAt),
          desc(qualityChecks.createdAt)
        )

      const uniqueBatches = new Map<
        string,
        {
          batchId: string
          batchNumber: string
          speciesId: string
          speciesNameAr: string
          speciesNameFr: string
        }
      >()

      const speciesMap = new Map<string, SpeciesRef>()

      for (const b of checkedBatches) {
        if (!uniqueBatches.has(b.batchId)) {
          uniqueBatches.set(b.batchId, b)
        }
        if (!speciesMap.has(b.speciesId)) {
          speciesMap.set(b.speciesId, {
            speciesId: b.speciesId,
            speciesNameAr: b.speciesNameAr,
            speciesNameFr: b.speciesNameFr,
          })
        }
      }

      const isTruncated = uniqueBatches.size > 50
      const batchList = [...uniqueBatches.values()].slice(0, 50)

      const batchCostMap = new Map<string, { total: bigint; healthy: number }>()
      for (const b of batchList) {
        const cost = await computeBatchCost(tx, ctx, b.batchId)
        batchCostMap.set(b.batchId, {
          total: cost.total,
          healthy: cost.healthy,
        })
      }

      const dispatchRows = await tx
        .select({
          speciesId: productionBatches.speciesId,
          revenue: sql<bigint>`coalesce(sum(${deliveryItems.qty} * ${salesItems.unitPrice}), 0)::bigint`,
          cost: sql<bigint>`coalesce(sum(${deliveryItems.qty} * coalesce(${deliveryItems.unitCostSnapshot}, 0)), 0)::bigint`,
        })
        .from(deliveries)
        .innerJoin(
          deliveryItems,
          and(
            eq(deliveries.id, deliveryItems.deliveryId),
            eq(deliveryItems.tenantId, ctx.tenantId)
          )
        )
        .innerJoin(
          salesItems,
          and(
            eq(deliveryItems.itemId, salesItems.id),
            eq(salesItems.tenantId, ctx.tenantId)
          )
        )
        .innerJoin(
          productionBatches,
          and(
            eq(deliveryItems.batchId, productionBatches.id),
            eq(productionBatches.tenantId, ctx.tenantId)
          )
        )
        .where(
          and(
            eq(deliveries.tenantId, ctx.tenantId),
            inArray(deliveries.status, ["dispatched", "delivered"]),
            gte(deliveries.deliveryDate, from12m),
            lte(deliveries.deliveryDate, today)
          )
        )
        .groupBy(productionBatches.speciesId)

      const returnRows = await tx
        .select({
          speciesId: productionBatches.speciesId,
          revenue: sql<bigint>`coalesce(sum(${salesReturnItems.qty} * ${salesReturnItems.unitPrice}), 0)::bigint`,
          cost: sql<bigint>`coalesce(sum(${salesReturnItems.qty} * coalesce(${salesReturnItems.unitCostSnapshot}, 0)), 0)::bigint`,
        })
        .from(salesReturns)
        .innerJoin(
          salesReturnItems,
          and(
            eq(salesReturns.id, salesReturnItems.returnId),
            eq(salesReturnItems.tenantId, ctx.tenantId)
          )
        )
        .innerJoin(
          productionBatches,
          and(
            eq(salesReturnItems.batchId, productionBatches.id),
            eq(productionBatches.tenantId, ctx.tenantId)
          )
        )
        .where(
          and(
            eq(salesReturns.tenantId, ctx.tenantId),
            gte(salesReturns.returnDate, from12m),
            lte(salesReturns.returnDate, today)
          )
        )
        .groupBy(productionBatches.speciesId)

      const dispatchBySpecies = new Map<
        string,
        { revenue: bigint; cost: bigint }
      >()
      for (const d of dispatchRows) {
        dispatchBySpecies.set(d.speciesId, {
          revenue: BigInt(d.revenue),
          cost: BigInt(d.cost),
        })
      }

      const returnBySpecies = new Map<string, { revenue: bigint; cost: bigint }>()
      for (const r of returnRows) {
        returnBySpecies.set(r.speciesId, {
          revenue: BigInt(r.revenue),
          cost: BigInt(r.cost),
        })
      }

      const speciesList: Array<
        SpeciesRef & {
          perHealthy: bigint | null
          revenue: bigint
          margin: bigint
        }
      > = []

      for (const species of speciesMap.values()) {
        const speciesBatches = batchList
          .filter((b) => b.speciesId === species.speciesId)
          .map((b) => batchCostMap.get(b.batchId))
          .filter(
            (c): c is { total: bigint; healthy: number } => c !== undefined
          )

        const perHealthy = weightedUnitCost(speciesBatches)

        const dInfo = dispatchBySpecies.get(species.speciesId)
        const rInfo = returnBySpecies.get(species.speciesId)
        const dRev = dInfo?.revenue ?? 0n
        const dCost = dInfo?.cost ?? 0n
        const rRev = rInfo?.revenue ?? 0n
        const rCost = rInfo?.cost ?? 0n

        const revenue = dRev - rRev
        const costOfSales = dCost - rCost
        const margin = revenue - costOfSales

        speciesList.push({
          ...species,
          perHealthy,
          revenue,
          margin,
        })
      }

      speciesList.sort((a, b) => a.speciesNameFr.localeCompare(b.speciesNameFr))

      data.costMargin = {
        species: speciesList,
        ...(isTruncated ? { truncated: true } : {}),
      }
    }

    return data
  })
}
