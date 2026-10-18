import { and, asc, eq, inArray, lte, notInArray, sql } from "drizzle-orm"

import {
  ageReceivables,
  EXPENSE_CATEGORIES,
  monthsInPeriod,
  REPORT_ROW_LIMIT,
  todayInAlgeria,
  weightedUnitCost,
  type BatchStatus,
  type CostComponent,
  type ExpenseCategory,
  type ReportFilter,
} from "@workspace/domain"

import type { Db } from "../client.ts"
import { computeBatchCost } from "../costing/batch-cost.ts"
import {
  batchOperations,
  customerPayments,
  customers,
  expenses,
  invoices,
  overheadAllocationLines,
  overheadMonths,
  paymentAllocations,
  productionBatches,
  salesReturns,
  treeSpecies,
} from "../schema.ts"
import type { TenantContext } from "../tenant.ts"
import { loadInvoiceAllocated } from "../sales/shared.ts"
import {
  algeriaDate,
  toReportTable,
  withReportTx,
  type ReportTable,
  type SpeciesRef,
} from "./shared.ts"

export type BatchCostRow = SpeciesRef & {
  batchId: string
  batchNumber: string
  status: BatchStatus
  components: Record<CostComponent, bigint>
  total: bigint
  sown: number
  healthy: number
  perSownSachet: bigint | null
  perHealthy: bigint | null
  final: boolean
}

export type FinanceReport = {
  filter: ReportFilter
  batchCosts: ReportTable<BatchCostRow>
  speciesCosts: ReportTable<
    SpeciesRef & {
      batches: number
      batchesWithHealthy: number
      total: bigint
      healthy: number
      perHealthy: bigint | null
    }
  >
  overheadByCategory: ReportTable<{
    month: string
    category: ExpenseCategory
    net: bigint
  }>
  overheadMonths: ReportTable<{
    month: string
    status: "open" | "allocated"
    pool: bigint
    allocated: bigint
    unallocated: bigint
  }>
  receivables: ReportTable<{
    customerId: string
    customerName: string
    d0_30: bigint
    d31_60: bigint
    d61_90: bigint
    d90_plus: bigint
    credits: bigint
    balance: bigint
    overdueCount: number
  }>
  receivablesTotal: {
    open: bigint
    credits: bigint
    balance: bigint
  }
}

export async function getFinanceReport(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<FinanceReport> {
  return withReportTx(db, ctx, "finance", input, async (tx, filter) => {
    // 1. Batch costs: live, cumulative to today
    // Eligible batches: initial sowing <= filter.to and (closed_at is null or algeriaDate(closed_at) >= filter.from)
    // status not in ('draft', 'planned', 'cancelled'), ordered by number, <= 200
    const initialSowings = tx
      .select({
        batchId: batchOperations.batchId,
      })
      .from(batchOperations)
      .where(
        and(
          eq(batchOperations.tenantId, ctx.tenantId),
          eq(batchOperations.type, "sowing"),
          eq(batchOperations.status, "posted"),
          sql`not ${batchOperations.resowing}`,
          lte(batchOperations.opDate, filter.to)
        )
      )
      .groupBy(batchOperations.batchId)
      .as("initial_sowings")

    const batchConditions = [
      eq(productionBatches.tenantId, ctx.tenantId),
      notInArray(productionBatches.status, ["draft", "planned", "cancelled"]),
      sql`(${productionBatches.closedAt} is null or ${algeriaDate(productionBatches.closedAt)} >= ${filter.from})`,
    ]
    if (filter.speciesId) {
      batchConditions.push(eq(productionBatches.speciesId, filter.speciesId))
    }
    if (filter.batchId) {
      batchConditions.push(eq(productionBatches.id, filter.batchId))
    }

    const eligibleBatches = await tx
      .select({
        id: productionBatches.id,
        number: productionBatches.number,
        speciesId: productionBatches.speciesId,
        speciesNameAr: treeSpecies.nameAr,
        speciesNameFr: treeSpecies.nameFr,
      })
      .from(productionBatches)
      .innerJoin(initialSowings, eq(productionBatches.id, initialSowings.batchId))
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .where(and(...batchConditions))
      .orderBy(asc(productionBatches.number))
      .limit(201)

    const isBatchCostsTruncated = eligibleBatches.length > 200
    const batchesToCompute = isBatchCostsTruncated
      ? eligibleBatches.slice(0, 200)
      : eligibleBatches

    const batchCostRows: BatchCostRow[] = []
    for (const b of batchesToCompute) {
      const cost = await computeBatchCost(tx, ctx, b.id)
      batchCostRows.push({
        batchId: b.id,
        batchNumber: b.number,
        status: cost.status as BatchStatus,
        components: cost.components,
        total: cost.total,
        sown: cost.sownSachets,
        healthy: cost.healthy,
        perSownSachet: cost.perSownSachet,
        perHealthy: cost.perHealthy,
        final: cost.final,
        speciesId: b.speciesId,
        speciesNameAr: b.speciesNameAr,
        speciesNameFr: b.speciesNameFr,
      })
    }

    const batchCosts: ReportTable<BatchCostRow> = {
      rows: batchCostRows,
      truncated: isBatchCostsTruncated,
    }

    // 2. Species costs: grouped by species from eligible batches
    const speciesMap = new Map<
      string,
      {
        speciesId: string
        speciesNameAr: string
        speciesNameFr: string
        batches: number
        batchesWithHealthy: number
        total: bigint
        healthy: number
        batchItems: Array<{ total: bigint; healthy: number }>
      }
    >()

    for (const row of batchCostRows) {
      let entry = speciesMap.get(row.speciesId)
      if (!entry) {
        entry = {
          speciesId: row.speciesId,
          speciesNameAr: row.speciesNameAr,
          speciesNameFr: row.speciesNameFr,
          batches: 0,
          batchesWithHealthy: 0,
          total: 0n,
          healthy: 0,
          batchItems: [],
        }
        speciesMap.set(row.speciesId, entry)
      }
      entry.batches += 1
      entry.total += row.total
      entry.healthy += row.healthy
      if (row.healthy > 0) {
        entry.batchesWithHealthy += 1
      }
      entry.batchItems.push({ total: row.total, healthy: row.healthy })
    }

    const speciesCostRows = Array.from(speciesMap.values()).map((entry) => ({
      speciesId: entry.speciesId,
      speciesNameAr: entry.speciesNameAr,
      speciesNameFr: entry.speciesNameFr,
      batches: entry.batches,
      batchesWithHealthy: entry.batchesWithHealthy,
      total: entry.total,
      healthy: entry.healthy,
      perHealthy: weightedUnitCost(entry.batchItems),
    }))
    speciesCostRows.sort((a, b) => a.speciesNameFr.localeCompare(b.speciesNameFr))
    const speciesCosts = toReportTable(speciesCostRows)

    // 3. Overhead by category and overhead months
    const months = monthsInPeriod(filter.from, filter.to)
    const overheadByCategoryRows: Array<{
      month: string
      category: ExpenseCategory
      net: bigint
    }> = []
    const overheadMonthRows: Array<{
      month: string
      status: "open" | "allocated"
      pool: bigint
      allocated: bigint
      unallocated: bigint
    }> = []

    if (months.length > 0) {
      const expenseRows = await tx
        .select({
          id: expenses.id,
          month: expenses.month,
          category: expenses.category,
          amount: expenses.amount,
          reversesId: expenses.reversesId,
        })
        .from(expenses)
        .where(
          and(
            eq(expenses.tenantId, ctx.tenantId),
            inArray(expenses.month, months)
          )
        )

      const reversedIds = new Set<string>()
      for (const r of expenseRows) {
        if (r.reversesId !== null) {
          reversedIds.add(r.reversesId)
        }
      }

      const monthCategoryMap = new Map<string, bigint>()
      const monthTotalNet = new Map<string, bigint>()

      for (const r of expenseRows) {
        if (r.reversesId === null && !reversedIds.has(r.id)) {
          const cat = r.category as ExpenseCategory
          const key = `${r.month}:${cat}`
          monthCategoryMap.set(key, (monthCategoryMap.get(key) ?? 0n) + r.amount)
          monthTotalNet.set(r.month, (monthTotalNet.get(r.month) ?? 0n) + r.amount)
        }
      }

      for (const month of months) {
        for (const cat of EXPENSE_CATEGORIES) {
          const net = monthCategoryMap.get(`${month}:${cat}`) ?? 0n
          if (net > 0n) {
            overheadByCategoryRows.push({
              month,
              category: cat,
              net,
            })
          }
        }
      }

      const omRows = await tx
        .select({
          id: overheadMonths.id,
          month: overheadMonths.month,
          status: overheadMonths.status,
          pool: overheadMonths.pool,
        })
        .from(overheadMonths)
        .where(
          and(
            eq(overheadMonths.tenantId, ctx.tenantId),
            inArray(overheadMonths.month, months)
          )
        )

      const omMap = new Map(omRows.map((r) => [r.month, r]))
      const allocatedMonthIds = omRows
        .filter((r) => r.status === "allocated")
        .map((r) => r.id)

      const allocLinesMap = new Map<string, bigint>()
      if (allocatedMonthIds.length > 0) {
        const lines = await tx
          .select({
            monthId: overheadAllocationLines.monthId,
            allocated: sql<bigint>`coalesce(sum(${overheadAllocationLines.amount}), 0)::bigint`,
          })
          .from(overheadAllocationLines)
          .where(
            and(
              eq(overheadAllocationLines.tenantId, ctx.tenantId),
              inArray(overheadAllocationLines.monthId, allocatedMonthIds)
            )
          )
          .groupBy(overheadAllocationLines.monthId)

        for (const l of lines) {
          allocLinesMap.set(l.monthId, BigInt(l.allocated))
        }
      }

      for (const month of months) {
        const om = omMap.get(month)
        const net = monthTotalNet.get(month) ?? 0n
        if (om !== undefined || net > 0n) {
          const status: "open" | "allocated" =
            om?.status === "allocated" ? "allocated" : "open"
          const pool =
            om?.pool !== null && om?.pool !== undefined ? BigInt(om.pool) : net
          const allocated =
            status === "allocated" && om ? (allocLinesMap.get(om.id) ?? 0n) : 0n
          const unallocated = net - allocated
          overheadMonthRows.push({
            month,
            status,
            pool,
            allocated,
            unallocated,
          })
        }
      }
    }

    const overheadByCategory = toReportTable(overheadByCategoryRows)
    const overheadMonthsTable = toReportTable(overheadMonthRows)

    // 4. Receivables: as of today, customer filter applies
    const today = todayInAlgeria()

    const customerConditions = [eq(customers.tenantId, ctx.tenantId)]
    if (filter.customerId) {
      customerConditions.push(eq(customers.id, filter.customerId))
    }

    const customerList = await tx
      .select({
        id: customers.id,
        name: customers.name,
      })
      .from(customers)
      .where(and(...customerConditions))
      .orderBy(asc(customers.name))
      .limit(REPORT_ROW_LIMIT + 1)

    const relevantCustomerIds = customerList.map((c) => c.id)

    const receivablesRows: Array<{
      customerId: string
      customerName: string
      d0_30: bigint
      d31_60: bigint
      d61_90: bigint
      d90_plus: bigint
      credits: bigint
      balance: bigint
      overdueCount: number
    }> = []

    let totalOpen = 0n
    let totalCredits = 0n
    let totalBalance = 0n

    if (relevantCustomerIds.length > 0) {
      const issuedInvoices = await tx
        .select({
          id: invoices.id,
          customerId: invoices.customerId,
          dueDate: invoices.dueDate,
          total: invoices.total,
        })
        .from(invoices)
        .where(
          and(
            eq(invoices.tenantId, ctx.tenantId),
            eq(invoices.status, "issued"),
            inArray(invoices.customerId, relevantCustomerIds)
          )
        )

      const invAllocatedMap = await loadInvoiceAllocated(
        tx,
        ctx,
        issuedInvoices.map((i) => i.id)
      )

      const agedMap = ageReceivables(
        issuedInvoices.map((inv) => ({
          customerId: inv.customerId,
          dueDate: inv.dueDate,
          open: inv.total - (invAllocatedMap.get(inv.id) ?? 0n),
        })),
        today
      )

      const paymentRows = await tx
        .select({
          customerId: customerPayments.customerId,
          netPaid: sql<bigint>`coalesce(sum(${customerPayments.amount}), 0)::bigint`,
        })
        .from(customerPayments)
        .where(
          and(
            eq(customerPayments.tenantId, ctx.tenantId),
            inArray(customerPayments.customerId, relevantCustomerIds),
            sql`${customerPayments.reversesId} is null`,
            sql`${customerPayments.id} not in (
              select ${customerPayments.reversesId}
              from ${customerPayments}
              where ${customerPayments.tenantId} = ${ctx.tenantId}
                and ${customerPayments.reversesId} is not null
            )`
          )
        )
        .groupBy(customerPayments.customerId)

      const netPaidMap = new Map<string, bigint>()
      for (const p of paymentRows) {
        netPaidMap.set(p.customerId, BigInt(p.netPaid))
      }

      const allocRows = await tx
        .select({
          customerId: customerPayments.customerId,
          allocated: sql<bigint>`coalesce(sum(${paymentAllocations.amount}), 0)::bigint`,
        })
        .from(paymentAllocations)
        .innerJoin(
          customerPayments,
          and(
            eq(paymentAllocations.paymentId, customerPayments.id),
            eq(paymentAllocations.tenantId, customerPayments.tenantId)
          )
        )
        .where(
          and(
            eq(paymentAllocations.tenantId, ctx.tenantId),
            inArray(customerPayments.customerId, relevantCustomerIds),
            sql`${customerPayments.reversesId} is null`,
            sql`${customerPayments.id} not in (
              select ${customerPayments.reversesId}
              from ${customerPayments}
              where ${customerPayments.tenantId} = ${ctx.tenantId}
                and ${customerPayments.reversesId} is not null
            )`
          )
        )
        .groupBy(customerPayments.customerId)

      const paymentAllocMap = new Map<string, bigint>()
      for (const a of allocRows) {
        paymentAllocMap.set(a.customerId, BigInt(a.allocated))
      }

      const returnRows = await tx
        .select({
          customerId: salesReturns.customerId,
          credits: sql<bigint>`coalesce(sum(${salesReturns.creditAmount}), 0)::bigint`,
        })
        .from(salesReturns)
        .where(
          and(
            eq(salesReturns.tenantId, ctx.tenantId),
            inArray(salesReturns.customerId, relevantCustomerIds)
          )
        )
        .groupBy(salesReturns.customerId)

      const returnCreditsMap = new Map<string, bigint>()
      for (const r of returnRows) {
        returnCreditsMap.set(r.customerId, BigInt(r.credits))
      }

      for (const cust of customerList) {
        const aged = agedMap.get(cust.id) ?? {
          d0_30: 0n,
          d31_60: 0n,
          d61_90: 0n,
          d90_plus: 0n,
          overdueCount: 0,
        }

        const netPaid = netPaidMap.get(cust.id) ?? 0n
        const allocated = paymentAllocMap.get(cust.id) ?? 0n
        const unallocatedPayments =
          netPaid > allocated ? netPaid - allocated : 0n
        const returnCredits = returnCreditsMap.get(cust.id) ?? 0n
        const credits = unallocatedPayments + returnCredits

        const customerOpen =
          aged.d0_30 + aged.d31_60 + aged.d61_90 + aged.d90_plus
        const balance = customerOpen - credits

        if (
          customerOpen > 0n ||
          credits > 0n ||
          balance !== 0n ||
          filter.customerId
        ) {
          receivablesRows.push({
            customerId: cust.id,
            customerName: cust.name,
            d0_30: aged.d0_30,
            d31_60: aged.d31_60,
            d61_90: aged.d61_90,
            d90_plus: aged.d90_plus,
            credits,
            balance,
            overdueCount: aged.overdueCount,
          })
          totalOpen += customerOpen
          totalCredits += credits
          totalBalance += balance
        }
      }
    }

    const receivables = toReportTable(receivablesRows)

    return {
      batchCosts,
      speciesCosts,
      overheadByCategory,
      overheadMonths: overheadMonthsTable,
      receivables,
      receivablesTotal: {
        open: totalOpen,
        credits: totalCredits,
        balance: totalBalance,
      },
    }
  })
}
