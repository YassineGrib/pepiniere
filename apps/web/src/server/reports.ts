import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

import {
  getAgronomyReport,
  getFinanceReport,
  getProductionReport,
  getSalesReport,
  getStockReport,
  getWorkersReport,
  PermissionDeniedError
  
  
  
  
  
  
  
  
  
  
  
  
  
} from "@workspace/db"
import type {AgronomyReport, FinanceReport, LossCauseRow, ProductionBatchRow, ProductionDayRow, ProductionReport, ProductionSpeciesRow, ReportTable, SalesAggRow, SalesReport, SpeciesRef, StockReport, WorkersReport} from "@workspace/db";
import {
  ValidationError
  
  
  
  
  
  
} from "@workspace/domain"
import type {BatchStatus, CostComponent, CustomerSegment, ExpenseCategory, OrderStatus, ReportFilter} from "@workspace/domain";

import { tenantFn } from "./tenant"

// -----------------------------------------------------------------------------
// DTO Types
// -----------------------------------------------------------------------------

export type ProductionReportDto = ProductionReport
export type { ProductionBatchRow, ProductionDayRow, ProductionSpeciesRow }

export type WorkerLabourRowDto = {
  employeeId: string
  employeeName: string
  task: string
  entries: number
  quantity: string
  amount?: string
  bonus?: string
  total?: string
}

export type WorkersReportDto = {
  filter: ReportFilter
  moneyVisible: boolean
  byWorker: ReportTable<{
    employeeId: string
    employeeName: string
    payType: string
    entries: number
    amount?: string
    bonus?: string
    total?: string
    topUps?: string
  }>
  byTask: ReportTable<{
    task: string
    entries: number
    quantity: string
    total?: string
  }>
  byWorkerTask: ReportTable<WorkerLabourRowDto>
  byBatch: ReportTable<{
    batchId: string
    batchNumber: string
    entries: number
    total?: string
  }>
  payroll: ReportTable<{
    month: string
    employeeId: string
    employeeName: string
    status: string
    gross?: string
    net?: string
  }>
  balances: ReportTable<{
    employeeId: string
    employeeName: string
    balanceDue?: string
  }>
  pendingApproval: {
    entries: number
    total?: string
  }
}

export type StockReportDto = {
  filter: ReportFilter
  valuesVisible: boolean
  balances: ReportTable<{
    materialId: string
    materialName: string
    baseUnit: string
    qty: string
    minStock: string | null
    low: boolean
    value?: string
  }>
  totalValue?: string
  consumption: ReportTable<{
    materialId: string
    materialName: string
    baseUnit: string
    qtyOut: string
    movements: number
    value?: string
  }>
  movements: ReportTable<{
    id: string
    date: string
    materialName: string
    lotCode: string | null
    locationName: string
    type: string
    qty: string
    value?: string
    refType: string | null
  }>
  purchases: ReportTable<{
    supplierId: string
    supplierName: string
    purchases: number
    lastOrderedAt: string
    ordered?: string
    received?: string
  }>
  lowStock: ReportTable<{
    materialId: string
    materialName: string
    qty: string
    minStock: string
  }>
  expiringLots: ReportTable<{
    lotId: string
    lotCode: string
    materialName: string
    expiresOn: string
    daysLeft: number
    qty: string
  }>
}

export type BatchCostRowDto = SpeciesRef & {
  batchId: string
  batchNumber: string
  status: BatchStatus
  components: Record<CostComponent, string>
  total: string
  sown: number
  healthy: number
  perSownSachet: string | null
  perHealthy: string | null
  final: boolean
}

export type FinanceReportDto = {
  filter: ReportFilter
  batchCosts: ReportTable<BatchCostRowDto>
  speciesCosts: ReportTable<
    SpeciesRef & {
      batches: number
      batchesWithHealthy: number
      total: string
      healthy: number
      perHealthy: string | null
    }
  >
  overheadByCategory: ReportTable<{
    month: string
    category: ExpenseCategory
    net: string
  }>
  overheadMonths: ReportTable<{
    month: string
    status: "open" | "allocated"
    pool: string
    allocated: string
    unallocated: string
  }>
  receivables: ReportTable<{
    customerId: string
    customerName: string
    d0_30: string
    d31_60: string
    d61_90: string
    d90_plus: string
    credits: string
    balance: string
    overdueCount: number
  }>
  receivablesTotal: {
    open: string
    credits: string
    balance: string
  }
}

export type SalesAggRowDto = {
  ordered: number
  dispatched: number
  returned: number
  netQty: number
  revenue: string
  costOfSales?: string
  margin?: string
  marginBp?: number | null
}

export type SalesReportDto = {
  filter: ReportFilter
  marginVisible: boolean
  byCustomer: ReportTable<
    SalesAggRowDto & {
      customerId: string
      customerName: string
      segment: CustomerSegment
    }
  >
  bySpecies: ReportTable<SalesAggRowDto & SpeciesRef>
  byBatch: ReportTable<
    SalesAggRowDto & SpeciesRef & { batchId: string; batchNumber: string }
  >
  orders: ReportTable<{
    orderId: string
    number: string
    orderDate: string
    customerName: string
    status: OrderStatus
    qty: number
    dispatched: number
    remaining: number
    total: string
  }>
  totals: SalesAggRowDto
}

export type AgronomyReportDto = AgronomyReport
export type { LossCauseRow }

// -----------------------------------------------------------------------------
// Input Schema
// -----------------------------------------------------------------------------

export const reportFilterInput = z
  .object({
    from: z.string().optional(),
    to: z.string().optional(),
    speciesId: z.string().nullable().optional(),
    batchId: z.string().nullable().optional(),
    customerId: z.string().nullable().optional(),
    employeeId: z.string().nullable().optional(),
    materialId: z.string().nullable().optional(),
    supplierId: z.string().nullable().optional(),
  })
  .partial()

// -----------------------------------------------------------------------------
// Mappers (preserve absent fields when restricted)
// -----------------------------------------------------------------------------

function mapWorkersReport(rep: WorkersReport): WorkersReportDto {
  return {
    filter: rep.filter,
    moneyVisible: rep.moneyVisible,
    byWorker: {
      rows: rep.byWorker.rows.map((r) => {
        const out: WorkersReportDto["byWorker"]["rows"][number] = {
          employeeId: r.employeeId,
          employeeName: r.employeeName,
          payType: r.payType,
          entries: r.entries,
        }
        if ("amount" in r && r.amount !== undefined) out.amount = r.amount.toString()
        if ("bonus" in r && r.bonus !== undefined) out.bonus = r.bonus.toString()
        if ("total" in r && r.total !== undefined) out.total = r.total.toString()
        if ("topUps" in r && r.topUps !== undefined) out.topUps = r.topUps.toString()
        return out
      }),
      truncated: rep.byWorker.truncated,
    },
    byTask: {
      rows: rep.byTask.rows.map((r) => {
        const out: WorkersReportDto["byTask"]["rows"][number] = {
          task: r.task,
          entries: r.entries,
          quantity: r.quantity,
        }
        if ("total" in r && r.total !== undefined) out.total = r.total.toString()
        return out
      }),
      truncated: rep.byTask.truncated,
    },
    byWorkerTask: {
      rows: rep.byWorkerTask.rows.map((r) => {
        const out: WorkerLabourRowDto = {
          employeeId: r.employeeId,
          employeeName: r.employeeName,
          task: r.task,
          entries: r.entries,
          quantity: r.quantity,
        }
        if ("amount" in r && r.amount !== undefined) out.amount = r.amount.toString()
        if ("bonus" in r && r.bonus !== undefined) out.bonus = r.bonus.toString()
        if ("total" in r && r.total !== undefined) out.total = r.total.toString()
        return out
      }),
      truncated: rep.byWorkerTask.truncated,
    },
    byBatch: {
      rows: rep.byBatch.rows.map((r) => {
        const out: WorkersReportDto["byBatch"]["rows"][number] = {
          batchId: r.batchId,
          batchNumber: r.batchNumber,
          entries: r.entries,
        }
        if ("total" in r && r.total !== undefined) out.total = r.total.toString()
        return out
      }),
      truncated: rep.byBatch.truncated,
    },
    payroll: {
      rows: rep.payroll.rows.map((r) => {
        const out: WorkersReportDto["payroll"]["rows"][number] = {
          month: r.month,
          employeeId: r.employeeId,
          employeeName: r.employeeName,
          status: r.status,
        }
        if ("gross" in r && r.gross !== undefined) out.gross = r.gross.toString()
        if ("net" in r && r.net !== undefined) out.net = r.net.toString()
        return out
      }),
      truncated: rep.payroll.truncated,
    },
    balances: {
      rows: rep.balances.rows.map((r) => {
        const out: WorkersReportDto["balances"]["rows"][number] = {
          employeeId: r.employeeId,
          employeeName: r.employeeName,
        }
        if ("balanceDue" in r && r.balanceDue !== undefined) {
          out.balanceDue = r.balanceDue.toString()
        }
        return out
      }),
      truncated: rep.balances.truncated,
    },
    pendingApproval: {
      entries: rep.pendingApproval.entries,
      ...("total" in rep.pendingApproval && rep.pendingApproval.total !== undefined
        ? { total: rep.pendingApproval.total.toString() }
        : {}),
    },
  }
}

function mapStockReport(rep: StockReport): StockReportDto {
  const res: StockReportDto = {
    filter: rep.filter,
    valuesVisible: rep.valuesVisible,
    balances: {
      rows: rep.balances.rows.map((r) => {
        const out: StockReportDto["balances"]["rows"][number] = {
          materialId: r.materialId,
          materialName: r.materialName,
          baseUnit: r.baseUnit,
          qty: r.qty,
          minStock: r.minStock,
          low: r.low,
        }
        if ("value" in r && r.value !== undefined) out.value = r.value.toString()
        return out
      }),
      truncated: rep.balances.truncated,
    },
    consumption: {
      rows: rep.consumption.rows.map((r) => {
        const out: StockReportDto["consumption"]["rows"][number] = {
          materialId: r.materialId,
          materialName: r.materialName,
          baseUnit: r.baseUnit,
          qtyOut: r.qtyOut,
          movements: r.movements,
        }
        if ("value" in r && r.value !== undefined) out.value = r.value.toString()
        return out
      }),
      truncated: rep.consumption.truncated,
    },
    movements: {
      rows: rep.movements.rows.map((r) => {
        const out: StockReportDto["movements"]["rows"][number] = {
          id: r.id,
          date: r.date,
          materialName: r.materialName,
          lotCode: r.lotCode,
          locationName: r.locationName,
          type: r.type,
          qty: r.qty,
          refType: r.refType,
        }
        if ("value" in r && r.value !== undefined) out.value = r.value.toString()
        return out
      }),
      truncated: rep.movements.truncated,
    },
    purchases: {
      rows: rep.purchases.rows.map((r) => {
        const out: StockReportDto["purchases"]["rows"][number] = {
          supplierId: r.supplierId,
          supplierName: r.supplierName,
          purchases: r.purchases,
          lastOrderedAt: r.lastOrderedAt,
        }
        if ("ordered" in r && r.ordered !== undefined) out.ordered = r.ordered.toString()
        if ("received" in r && r.received !== undefined) out.received = r.received.toString()
        return out
      }),
      truncated: rep.purchases.truncated,
    },
    lowStock: rep.lowStock,
    expiringLots: rep.expiringLots,
  }

  if ("totalValue" in rep && rep.totalValue !== undefined) {
    res.totalValue = rep.totalValue.toString()
  }

  return res
}

function mapFinanceReport(rep: FinanceReport): FinanceReportDto {
  return {
    filter: rep.filter,
    batchCosts: {
      rows: rep.batchCosts.rows.map((r) => {
        const components: Record<CostComponent, string> = {
          materials: r.components.materials.toString(),
          care_materials: r.components.care_materials.toString(),
          labour: r.components.labour.toString(),
          care_labour: r.components.care_labour.toString(),
          upstream_labour: r.components.upstream_labour.toString(),
          overhead: r.components.overhead.toString(),
        }
        return {
          speciesId: r.speciesId,
          speciesNameAr: r.speciesNameAr,
          speciesNameFr: r.speciesNameFr,
          batchId: r.batchId,
          batchNumber: r.batchNumber,
          status: r.status,
          components,
          total: r.total.toString(),
          sown: r.sown,
          healthy: r.healthy,
          perSownSachet: r.perSownSachet !== null ? r.perSownSachet.toString() : null,
          perHealthy: r.perHealthy !== null ? r.perHealthy.toString() : null,
          final: r.final,
        }
      }),
      truncated: rep.batchCosts.truncated,
    },
    speciesCosts: {
      rows: rep.speciesCosts.rows.map((r) => ({
        speciesId: r.speciesId,
        speciesNameAr: r.speciesNameAr,
        speciesNameFr: r.speciesNameFr,
        batches: r.batches,
        batchesWithHealthy: r.batchesWithHealthy,
        total: r.total.toString(),
        healthy: r.healthy,
        perHealthy: r.perHealthy !== null ? r.perHealthy.toString() : null,
      })),
      truncated: rep.speciesCosts.truncated,
    },
    overheadByCategory: {
      rows: rep.overheadByCategory.rows.map((r) => ({
        month: r.month,
        category: r.category,
        net: r.net.toString(),
      })),
      truncated: rep.overheadByCategory.truncated,
    },
    overheadMonths: {
      rows: rep.overheadMonths.rows.map((r) => ({
        month: r.month,
        status: r.status,
        pool: r.pool.toString(),
        allocated: r.allocated.toString(),
        unallocated: r.unallocated.toString(),
      })),
      truncated: rep.overheadMonths.truncated,
    },
    receivables: {
      rows: rep.receivables.rows.map((r) => ({
        customerId: r.customerId,
        customerName: r.customerName,
        d0_30: r.d0_30.toString(),
        d31_60: r.d31_60.toString(),
        d61_90: r.d61_90.toString(),
        d90_plus: r.d90_plus.toString(),
        credits: r.credits.toString(),
        balance: r.balance.toString(),
        overdueCount: r.overdueCount,
      })),
      truncated: rep.receivables.truncated,
    },
    receivablesTotal: {
      open: rep.receivablesTotal.open.toString(),
      credits: rep.receivablesTotal.credits.toString(),
      balance: rep.receivablesTotal.balance.toString(),
    },
  }
}

function mapSalesAggRow(r: SalesAggRow): SalesAggRowDto {
  const out: SalesAggRowDto = {
    ordered: r.ordered,
    dispatched: r.dispatched,
    returned: r.returned,
    netQty: r.netQty,
    revenue: r.revenue.toString(),
  }
  if ("costOfSales" in r && r.costOfSales !== undefined) {
    out.costOfSales = r.costOfSales.toString()
  }
  if ("margin" in r && r.margin !== undefined) {
    out.margin = r.margin.toString()
  }
  if ("marginBp" in r) {
    out.marginBp = r.marginBp
  }
  return out
}

function mapSalesReport(rep: SalesReport): SalesReportDto {
  return {
    filter: rep.filter,
    marginVisible: rep.marginVisible,
    byCustomer: {
      rows: rep.byCustomer.rows.map((r) => ({
        customerId: r.customerId,
        customerName: r.customerName,
        segment: r.segment,
        ...mapSalesAggRow(r),
      })),
      truncated: rep.byCustomer.truncated,
    },
    bySpecies: {
      rows: rep.bySpecies.rows.map((r) => ({
        speciesId: r.speciesId,
        speciesNameAr: r.speciesNameAr,
        speciesNameFr: r.speciesNameFr,
        ...mapSalesAggRow(r),
      })),
      truncated: rep.bySpecies.truncated,
    },
    byBatch: {
      rows: rep.byBatch.rows.map((r) => ({
        speciesId: r.speciesId,
        speciesNameAr: r.speciesNameAr,
        speciesNameFr: r.speciesNameFr,
        batchId: r.batchId,
        batchNumber: r.batchNumber,
        ...mapSalesAggRow(r),
      })),
      truncated: rep.byBatch.truncated,
    },
    orders: {
      rows: rep.orders.rows.map((r) => ({
        orderId: r.orderId,
        number: r.number,
        orderDate: r.orderDate,
        customerName: r.customerName,
        status: r.status,
        qty: r.qty,
        dispatched: r.dispatched,
        remaining: r.remaining,
        total: r.total.toString(),
      })),
      truncated: rep.orders.truncated,
    },
    totals: mapSalesAggRow(rep.totals),
  }
}

// -----------------------------------------------------------------------------
// Server Functions
// -----------------------------------------------------------------------------

export const getProductionReportFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => reportFilterInput.parse(input))
  .handler(async ({ context, data }): Promise<ProductionReportDto> => {
    try {
      const rep = await getProductionReport(context.appDb, context.tenant, data)
      return rep
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      if (error instanceof ValidationError) {
        const fieldErrors: Record<string, string | undefined> = error.fieldErrors
        const fieldKey =
          fieldErrors.to ??
          fieldErrors.from ??
          Object.values(fieldErrors)[0] ??
          error.key
        throw new Error(JSON.stringify({ key: fieldKey, params: error.params }))
      }
      throw error
    }
  })

export const getWorkersReportFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => reportFilterInput.parse(input))
  .handler(async ({ context, data }): Promise<WorkersReportDto> => {
    try {
      const rep = await getWorkersReport(context.appDb, context.tenant, data)
      return mapWorkersReport(rep)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      if (error instanceof ValidationError) {
        const fieldErrors: Record<string, string | undefined> = error.fieldErrors
        const fieldKey =
          fieldErrors.to ??
          fieldErrors.from ??
          Object.values(fieldErrors)[0] ??
          error.key
        throw new Error(JSON.stringify({ key: fieldKey, params: error.params }))
      }
      throw error
    }
  })

export const getStockReportFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => reportFilterInput.parse(input))
  .handler(async ({ context, data }): Promise<StockReportDto> => {
    try {
      const rep = await getStockReport(context.appDb, context.tenant, data)
      return mapStockReport(rep)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      if (error instanceof ValidationError) {
        const fieldErrors: Record<string, string | undefined> = error.fieldErrors
        const fieldKey =
          fieldErrors.to ??
          fieldErrors.from ??
          Object.values(fieldErrors)[0] ??
          error.key
        throw new Error(JSON.stringify({ key: fieldKey, params: error.params }))
      }
      throw error
    }
  })

export const getFinanceReportFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => reportFilterInput.parse(input))
  .handler(async ({ context, data }): Promise<FinanceReportDto> => {
    try {
      const rep = await getFinanceReport(context.appDb, context.tenant, data)
      return mapFinanceReport(rep)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      if (error instanceof ValidationError) {
        const fieldErrors: Record<string, string | undefined> = error.fieldErrors
        const fieldKey =
          fieldErrors.to ??
          fieldErrors.from ??
          Object.values(fieldErrors)[0] ??
          error.key
        throw new Error(JSON.stringify({ key: fieldKey, params: error.params }))
      }
      throw error
    }
  })

export const getSalesReportFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => reportFilterInput.parse(input))
  .handler(async ({ context, data }): Promise<SalesReportDto> => {
    try {
      const rep = await getSalesReport(context.appDb, context.tenant, data)
      return mapSalesReport(rep)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      if (error instanceof ValidationError) {
        const fieldErrors: Record<string, string | undefined> = error.fieldErrors
        const fieldKey =
          fieldErrors.to ??
          fieldErrors.from ??
          Object.values(fieldErrors)[0] ??
          error.key
        throw new Error(JSON.stringify({ key: fieldKey, params: error.params }))
      }
      throw error
    }
  })

export const getAgronomyReportFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => reportFilterInput.parse(input))
  .handler(async ({ context, data }): Promise<AgronomyReportDto> => {
    try {
      const rep = await getAgronomyReport(context.appDb, context.tenant, data)
      return rep
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      if (error instanceof ValidationError) {
        const fieldErrors: Record<string, string | undefined> = error.fieldErrors
        const fieldKey =
          fieldErrors.to ??
          fieldErrors.from ??
          Object.values(fieldErrors)[0] ??
          error.key
        throw new Error(JSON.stringify({ key: fieldKey, params: error.params }))
      }
      throw error
    }
  })
