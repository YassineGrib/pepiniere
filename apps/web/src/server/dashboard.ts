import { createServerFn } from "@tanstack/react-start"
import { getDashboard  } from "@workspace/db"
import type {DashboardData} from "@workspace/db";

import { tenantFn } from "./tenant"

export type SpeciesRefDto = {
  speciesId: string
  speciesNameAr: string
  speciesNameFr: string
}

export type DashboardProductionTodayDto = {
  filledGood: number
  filledDamaged: number
  sown: number
  batches: number
}

export type DashboardBatchesByStatusDto = {
  in_production: number
  growing: number
  quality_review: number
  ready: number
}

export type DashboardOrdersToDeliverDto = {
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

export type DashboardSalesMonthDto = {
  month: string
  dispatchedQty: number
  returnedQty: number
  revenue: string
  previousRevenue: string
  lastSixMonths: Array<{ month: string; revenue: string }>
}

export type DashboardReceivablesDto = {
  balance: string
  openInvoices: number
  overdueCount: number
  overdueAmount: string
}

export type DashboardCostMarginSpeciesDto = SpeciesRefDto & {
  perHealthy: string | null
  revenue: string
  margin: string
}

export type DashboardCostMarginDto = {
  species: DashboardCostMarginSpeciesDto[]
}

export type DashboardDataDto = {
  today: string
  productionToday?: DashboardProductionTodayDto
  batchesByStatus?: DashboardBatchesByStatusDto
  ordersToDeliver?: DashboardOrdersToDeliverDto
  salesMonth?: DashboardSalesMonthDto
  receivables?: DashboardReceivablesDto
  costMargin?: DashboardCostMarginDto
}

export const getDashboardFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .handler(async ({ context }): Promise<DashboardDataDto> => {
    const raw: DashboardData = await getDashboard(context.appDb, context.tenant)

    const dto: DashboardDataDto = {
      today: raw.today,
    }

    if (raw.productionToday) {
      dto.productionToday = {
        filledGood: raw.productionToday.filledGood,
        filledDamaged: raw.productionToday.filledDamaged,
        sown: raw.productionToday.sown,
        batches: raw.productionToday.batches,
      }
    }

    if (raw.batchesByStatus) {
      dto.batchesByStatus = {
        in_production: raw.batchesByStatus.in_production,
        growing: raw.batchesByStatus.growing,
        quality_review: raw.batchesByStatus.quality_review,
        ready: raw.batchesByStatus.ready,
      }
    }

    if (raw.ordersToDeliver) {
      dto.ordersToDeliver = {
        count: raw.ordersToDeliver.count,
        remainingQty: raw.ordersToDeliver.remainingQty,
        oldest: raw.ordersToDeliver.oldest.map((o) => ({
          orderId: o.orderId,
          number: o.number,
          customerName: o.customerName,
          orderDate: o.orderDate,
          remaining: o.remaining,
        })),
      }
    }

    if (raw.salesMonth) {
      dto.salesMonth = {
        month: raw.salesMonth.month,
        dispatchedQty: raw.salesMonth.dispatchedQty,
        returnedQty: raw.salesMonth.returnedQty,
        revenue: raw.salesMonth.revenue.toString(),
        previousRevenue: raw.salesMonth.previousRevenue.toString(),
        lastSixMonths: raw.salesMonth.lastSixMonths.map((m) => ({
          month: m.month,
          revenue: m.revenue.toString(),
        })),
      }
    }

    if (raw.receivables) {
      dto.receivables = {
        balance: raw.receivables.balance.toString(),
        openInvoices: raw.receivables.openInvoices,
        overdueCount: raw.receivables.overdueCount,
        overdueAmount: raw.receivables.overdueAmount.toString(),
      }
    }

    if (raw.costMargin) {
      dto.costMargin = {
        species: raw.costMargin.species.map((s) => ({
          speciesId: s.speciesId,
          speciesNameAr: s.speciesNameAr,
          speciesNameFr: s.speciesNameFr,
          perHealthy: s.perHealthy !== null ? s.perHealthy.toString() : null,
          revenue: s.revenue.toString(),
          margin: s.margin.toString(),
        })),
      }
    }

    return dto
  })
