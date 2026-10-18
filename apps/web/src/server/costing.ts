import { createServerFn } from "@tanstack/react-start"
import { and, eq, inArray } from "drizzle-orm"
import { z } from "zod"

import {
  allocateOverhead,
  createExpense,
  getBatchCost,
  getOverheadMonth,
  importPayrollExpense,
  listExpenses,
  PermissionDeniedError,
  previewOverheadAllocation,
  productionBatches,
  reopenOverheadMonth,
  reverseExpense,
  runAsTenant,
  treeSpecies,
  type BatchCost,
  type Db,
  type ExpenseRow,
  type OverheadMonthView,
  type TenantContext,
} from "@workspace/db"
import {
  EXPENSE_CATEGORIES,
  type AllocationLine,
  type CostComponent,
  type CostStage,
  type ExpenseCategory,
  type OverheadMethod,
} from "@workspace/domain"

import { action, type ActionResult } from "./action"
import { tenantFn } from "./tenant"

// -----------------------------------------------------------------------------
// DTOs
// -----------------------------------------------------------------------------

export type ExpenseRowDto = {
  id: string
  month: string
  category: ExpenseCategory
  amount: string
  label: string
  notes: string | null
  source: "manual" | "payroll"
  reason: string | null
  reversesId: string | null
  reversedById: string | null
  createdAt: string
  createdBy: string | null
}

export type AllocationLineDto = {
  batchId: string
  batchNumber: string
  speciesName: string
  speciesNameFr: string
  speciesNameAr: string
  weight: string
  shareMicro: string
  amount: string
}

export type OverheadMonthDto = {
  month: string
  status: "open" | "allocated"
  method: OverheadMethod | null
  pool: string
  byCategory: Record<ExpenseCategory, string>
  policy: "per_sachet" | "per_batch_days" | "none"
  lines: AllocationLineDto[]
  allocatedAt: string | null
  reopenReason: string | null
}

export type BatchCostDto = {
  batchId: string
  batchNumber: string
  status: string
  components: Record<CostComponent, string>
  total: string
  stages: Array<{ stage: CostStage; amount: string; cumulative: string }>
  sownSachets: number
  healthy: number
  perSownSachet: string | null
  perHealthy: string | null
  lossEffect: string | null
  pendingLabour: { count: number; amount: string }
  overheadMonths: Array<{ month: string; amount: string }>
  careRecords: Array<{
    id: string
    recordDate: string
    type: string
    shareMicro: string
    materials: string
    labour: string
  }>
  contracts: Array<{ id: string; description: string; amount: string }>
  final: boolean
}

// -----------------------------------------------------------------------------
// Mappers
// -----------------------------------------------------------------------------

function toExpenseRowDto(row: ExpenseRow): ExpenseRowDto {
  return {
    id: row.id,
    month: row.month,
    category: row.category,
    amount: row.amount.toString(),
    label: row.label,
    notes: row.notes,
    source: row.source,
    reason: row.reason,
    reversesId: row.reversesId,
    reversedById: row.reversedById,
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy,
  }
}

function toOverheadMonthDto(view: OverheadMonthView): OverheadMonthDto {
  const byCategory: Record<ExpenseCategory, string> = {
    water: "0",
    energy: "0",
    fuel: "0",
    equipment: "0",
    rent: "0",
    permanent_staff: "0",
    transport: "0",
    other: "0",
  }

  for (const cat of EXPENSE_CATEGORIES) {
    const val = view.byCategory?.[cat]
    if (val !== undefined && val !== null) {
      byCategory[cat] = val.toString()
    }
  }

  return {
    month: view.month,
    status: view.status,
    method: view.method,
    pool: view.pool ? view.pool.toString() : "0",
    byCategory,
    policy: view.policy,
    lines: (view.lines ?? []).map((l) => ({
      batchId: l.batchId,
      batchNumber: l.batchNumber ?? l.batchId,
      speciesName: l.speciesNameFr ?? l.speciesName ?? "—",
      speciesNameFr: l.speciesNameFr ?? l.speciesName ?? "",
      speciesNameAr: l.speciesNameAr ?? "",
      weight: l.weight.toString(),
      shareMicro: l.shareMicro.toString(),
      amount: l.amount.toString(),
    })),
    allocatedAt: view.allocatedAt ? view.allocatedAt.toISOString() : null,
    reopenReason: view.reopenReason,
  }
}

function toBatchCostDto(cost: BatchCost): BatchCostDto {
  const components: Record<CostComponent, string> = {
    materials: "0",
    care_materials: "0",
    labour: "0",
    care_labour: "0",
    upstream_labour: "0",
    overhead: "0",
  }

  for (const [k, v] of Object.entries(cost.components ?? {})) {
    components[k as CostComponent] = v ? v.toString() : "0"
  }

  return {
    batchId: cost.batchId,
    batchNumber: cost.batchNumber,
    status: cost.status,
    components,
    total: cost.total.toString(),
    stages: (cost.stages ?? []).map((s) => ({
      stage: s.stage,
      amount: s.amount.toString(),
      cumulative: s.cumulative.toString(),
    })),
    sownSachets: cost.sownSachets,
    healthy: cost.healthy,
    perSownSachet: cost.perSownSachet !== null ? cost.perSownSachet.toString() : null,
    perHealthy: cost.perHealthy !== null ? cost.perHealthy.toString() : null,
    lossEffect: cost.lossEffect !== null ? cost.lossEffect.toString() : null,
    pendingLabour: {
      count: cost.pendingLabour?.count ?? 0,
      amount: cost.pendingLabour?.amount ? cost.pendingLabour.amount.toString() : "0",
    },
    overheadMonths: (cost.overheadMonths ?? []).map((m) => ({
      month: m.month,
      amount: m.amount.toString(),
    })),
    careRecords: (cost.careRecords ?? []).map((c) => ({
      id: c.id,
      recordDate: c.recordDate,
      type: c.type,
      shareMicro: c.shareMicro.toString(),
      materials: c.materials.toString(),
      labour: c.labour.toString(),
    })),
    contracts: (cost.contracts ?? []).map((con) => ({
      id: con.id,
      description: con.description,
      amount: con.amount.toString(),
    })),
    final: cost.final,
  }
}

async function enrichAllocationLines(
  appDb: Db,
  tenant: TenantContext,
  lines: ReadonlyArray<
    AllocationLine & {
      batchNumber?: string
      speciesName?: string
      speciesNameFr?: string
      speciesNameAr?: string
    }
  >
): Promise<AllocationLineDto[]> {
  if (lines.length === 0) return []

  const missingBatchIds = lines
    .filter((l) => !l.batchNumber || !l.speciesNameFr || !l.speciesNameAr)
    .map((l) => l.batchId)

  const batchMap = new Map<
    string,
    { batchNumber: string; speciesNameFr: string; speciesNameAr: string }
  >()

  if (missingBatchIds.length > 0) {
    const batches = await runAsTenant(appDb, tenant, null, async (tx) =>
      tx
        .select({
          id: productionBatches.id,
          number: productionBatches.number,
          speciesNameAr: treeSpecies.nameAr,
          speciesNameFr: treeSpecies.nameFr,
        })
        .from(productionBatches)
        .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
        .where(
          and(
            eq(productionBatches.tenantId, tenant.tenantId),
            inArray(productionBatches.id, missingBatchIds)
          )
        )
    )

    for (const b of batches) {
      batchMap.set(b.id, {
        batchNumber: b.number,
        speciesNameFr: b.speciesNameFr,
        speciesNameAr: b.speciesNameAr,
      })
    }
  }

  return lines.map((line) => {
    const meta = batchMap.get(line.batchId)
    const speciesNameFr = line.speciesNameFr ?? meta?.speciesNameFr ?? ""
    const speciesNameAr = line.speciesNameAr ?? meta?.speciesNameAr ?? ""
    return {
      batchId: line.batchId,
      batchNumber: line.batchNumber ?? meta?.batchNumber ?? line.batchId,
      speciesName: speciesNameFr || speciesNameAr || line.speciesName || "—",
      speciesNameFr,
      speciesNameAr,
      weight: line.weight.toString(),
      shareMicro: line.shareMicro.toString(),
      amount: line.amount.toString(),
    }
  })
}

// -----------------------------------------------------------------------------
// Server Functions
// -----------------------------------------------------------------------------

const getBatchCostInput = z.object({
  batchId: z.string().uuid(),
})

export const getBatchCostFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getBatchCostInput.parse(input))
  .handler(async ({ context, data }): Promise<BatchCostDto> => {
    try {
      const cost = await getBatchCost(context.appDb, context.tenant, data.batchId)
      return toBatchCostDto(cost)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const listExpensesInput = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
})

export const listExpensesFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listExpensesInput.parse(input))
  .handler(async ({ context, data }): Promise<ExpenseRowDto[]> => {
    try {
      const expenses = await listExpenses(context.appDb, context.tenant, { month: data.month })
      return expenses.map(toExpenseRowDto)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getOverheadMonthInput = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
})

export const getOverheadMonthFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getOverheadMonthInput.parse(input))
  .handler(async ({ context, data }): Promise<OverheadMonthDto> => {
    try {
      const overhead = await getOverheadMonth(context.appDb, context.tenant, data.month)
      return toOverheadMonthDto(overhead)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const createExpenseInput = z.object({
  input: z.unknown(),
  requestId: z.string().uuid().optional(),
})

export const createExpenseFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => createExpenseInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<ExpenseRowDto>> =>
      action(async () => {
        const payload =
          typeof data.input === "object" && data.input !== null
            ? { ...data.input, requestId: data.requestId }
            : data.input
        const row = await createExpense(context.appDb, context.tenant, payload)
        return toExpenseRowDto(row)
      })
  )

const reverseExpenseInput = z.object({
  expenseId: z.string().uuid(),
  reason: z.string().min(1).max(200),
  requestId: z.string().uuid().optional(),
})

export const reverseExpenseFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => reverseExpenseInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<ExpenseRowDto>> =>
      action(async () => {
        const row = await reverseExpense(context.appDb, context.tenant, {
          expenseId: data.expenseId,
          reason: data.reason,
          requestId: data.requestId,
        })
        return toExpenseRowDto(row)
      })
  )

const importPayrollExpenseInput = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  requestId: z.string().uuid().optional(),
})

export const importPayrollExpenseFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => importPayrollExpenseInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<ExpenseRowDto>> =>
      action(async () => {
        const row = await importPayrollExpense(context.appDb, context.tenant, {
          month: data.month,
          requestId: data.requestId,
        })
        return toExpenseRowDto(row)
      })
  )

const previewOverheadInput = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
})

export const previewOverheadFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => previewOverheadInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<AllocationLineDto[]>> =>
      action(async () => {
        const lines = await previewOverheadAllocation(context.appDb, context.tenant, data.month)
        return await enrichAllocationLines(context.appDb, context.tenant, lines)
      })
  )

const allocateOverheadInput = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  requestId: z.string().uuid().optional(),
})

export const allocateOverheadFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => allocateOverheadInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<OverheadMonthDto>> =>
      action(async () => {
        const res = await allocateOverhead(context.appDb, context.tenant, {
          month: data.month,
        })
        return toOverheadMonthDto(res)
      })
  )

const reopenOverheadInput = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  reason: z.string().min(1).max(200),
  requestId: z.string().uuid().optional(),
})

export const reopenOverheadFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => reopenOverheadInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<OverheadMonthDto>> =>
      action(async () => {
        const res = await reopenOverheadMonth(context.appDb, context.tenant, {
          month: data.month,
          reason: data.reason,
        })
        return toOverheadMonthDto(res)
      })
  )
