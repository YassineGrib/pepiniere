import { and, asc, eq, lte, notInArray, sql } from "drizzle-orm"

import {
  monthBounds,
  netExpenseTotal,
  normalizeReason,
  planOverheadAllocation,
  totalsByCategory,
  ValidationError,
  type AllocationBatchInput,
  type AllocationLine,
  type ExpenseCategory,
  type OverheadMethod,
} from "@workspace/domain"

import { writeAudit } from "../audit.ts"
import type { Db, Tx } from "../client.ts"
import {
  batchOperations,
  expenses,
  overheadAllocationLines,
  overheadMonths,
  productionBatches,
  treeSpecies,
} from "../schema.ts"
import { auditSnapshot } from "../settings/audit-snapshot.ts"
import { readPolicies } from "../settings/policies.ts"
import type { TenantContext } from "../tenant.ts"
import {
  assertCanManageCosts,
  assertCanViewCosts,
  CostsMonthAllocatedError,
  CostsMonthNotAllocatedError,
  CostsNoActiveBatchesError,
  CostsNothingToAllocateError,
  CostsOverheadDisabledError,
  lockOverheadMonth,
  withTx,
} from "./shared.ts"

const MONTH_ISO = /^\d{4}-(0[1-9]|1[0-2])$/

export type OverheadMonthView = {
  month: string
  status: "open" | "allocated"
  method: OverheadMethod | null
  pool: bigint
  byCategory: Record<ExpenseCategory, bigint>
  policy: "per_sachet" | "per_batch_days" | "none"
  lines: Array<
    AllocationLine & {
      batchNumber: string
      speciesName: string
      speciesNameFr: string
      speciesNameAr: string
    }
  >
  allocatedAt: Date | null
  reopenReason: string | null
}

function toAlgeriaDate(d: Date | string): string {
  const dateObj = typeof d === "string" ? new Date(d) : d
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
  const parts = formatter.formatToParts(dateObj)
  const year = parts.find((p) => p.type === "year")?.value ?? "1970"
  const month = parts.find((p) => p.type === "month")?.value ?? "01"
  const day = parts.find((p) => p.type === "day")?.value ?? "01"
  return `${year}-${month}-${day}`
}

export async function loadAllocationInputs(
  tx: Tx,
  ctx: TenantContext,
  month: string
): Promise<AllocationBatchInput[]> {
  const bounds = monthBounds(month)

  const rows = await tx
    .select({
      batchId: productionBatches.id,
      number: productionBatches.number,
      status: productionBatches.status,
      closedAt: productionBatches.closedAt,
      sownSachets: sql<number>`coalesce(sum(${batchOperations.sachetsSown}), 0)::int`,
      firstSowingDate: sql<string>`min(${batchOperations.opDate})`,
    })
    .from(productionBatches)
    .innerJoin(
      batchOperations,
      and(
        eq(batchOperations.tenantId, productionBatches.tenantId),
        eq(batchOperations.batchId, productionBatches.id),
        eq(batchOperations.type, "sowing"),
        eq(batchOperations.status, "posted"),
        eq(batchOperations.resowing, false),
        lte(batchOperations.opDate, bounds.to)
      )
    )
    .where(
      and(
        eq(productionBatches.tenantId, ctx.tenantId),
        notInArray(productionBatches.status, ["draft", "planned", "cancelled"])
      )
    )
    .groupBy(
      productionBatches.id,
      productionBatches.number,
      productionBatches.status,
      productionBatches.closedAt
    )

  const results: AllocationBatchInput[] = []
  for (const r of rows) {
    if (r.sownSachets <= 0 || !r.firstSowingDate) {
      continue
    }

    let closedDate: string | null = null
    if (r.closedAt !== null) {
      closedDate = toAlgeriaDate(r.closedAt)
      if (closedDate < bounds.from) {
        continue
      }
    }

    results.push({
      batchId: r.batchId,
      number: r.number,
      sownSachets: r.sownSachets,
      firstSowingDate: r.firstSowingDate,
      closedDate,
    })
  }

  return results
}

export async function getOverheadMonth(
  db: Db | Tx,
  ctx: TenantContext,
  month: string
): Promise<OverheadMonthView> {
  assertCanViewCosts(ctx)

  if (!MONTH_ISO.test(month)) {
    throw new ValidationError({ month: "errors.field.month" })
  }

  return withTx(db, ctx, null, async (tx) => {
    const policies = await readPolicies(tx)
    const policy = policies["costing.overhead_allocation"]

    const [monthRow] = await tx
      .select()
      .from(overheadMonths)
      .where(
        and(
          eq(overheadMonths.tenantId, ctx.tenantId),
          eq(overheadMonths.month, month)
        )
      )

    const expenseRows = await tx
      .select({
        id: expenses.id,
        category: expenses.category,
        amount: expenses.amount,
        reversesId: expenses.reversesId,
      })
      .from(expenses)
      .where(
        and(
          eq(expenses.tenantId, ctx.tenantId),
          eq(expenses.month, month)
        )
      )

    const byCategory = totalsByCategory(
      expenseRows as Array<{
        id: string
        category: ExpenseCategory
        amount: bigint
        reversesId: string | null
      }>
    )
    const liveNetPool = netExpenseTotal(expenseRows)

    if (monthRow && monthRow.status === "allocated") {
      const lineRows = await tx
        .select({
          batchId: overheadAllocationLines.batchId,
          weight: overheadAllocationLines.weight,
          shareMicro: overheadAllocationLines.shareMicro,
          amount: overheadAllocationLines.amount,
          batchNumber: productionBatches.number,
          speciesName: treeSpecies.nameFr,
          speciesNameFr: treeSpecies.nameFr,
          speciesNameAr: treeSpecies.nameAr,
        })
        .from(overheadAllocationLines)
        .innerJoin(
          productionBatches,
          eq(overheadAllocationLines.batchId, productionBatches.id)
        )
        .innerJoin(
          treeSpecies,
          eq(productionBatches.speciesId, treeSpecies.id)
        )
        .where(
          and(
            eq(overheadAllocationLines.tenantId, ctx.tenantId),
            eq(overheadAllocationLines.monthId, monthRow.id)
          )
        )
        .orderBy(asc(productionBatches.number))

      return {
        month,
        status: "allocated",
        method: (monthRow.method as OverheadMethod) ?? null,
        pool: monthRow.pool ?? liveNetPool,
        byCategory,
        policy,
        lines: lineRows,
        allocatedAt: monthRow.allocatedAt,
        reopenReason: monthRow.reopenReason,
      }
    }

    return {
      month,
      status: "open",
      method: null,
      pool: liveNetPool,
      byCategory,
      policy,
      lines: [],
      allocatedAt: monthRow?.allocatedAt ?? null,
      reopenReason: monthRow?.reopenReason ?? null,
    }
  })
}

export async function previewOverheadAllocation(
  db: Db | Tx,
  ctx: TenantContext,
  month: string
): Promise<AllocationLine[]> {
  assertCanViewCosts(ctx)

  if (!MONTH_ISO.test(month)) {
    throw new ValidationError({ month: "errors.field.month" })
  }

  return withTx(db, ctx, null, async (tx) => {
    const policies = await readPolicies(tx)
    const policy = policies["costing.overhead_allocation"]
    if (policy === "none") {
      throw new CostsOverheadDisabledError()
    }

    const [monthRow] = await tx
      .select({ id: overheadMonths.id, status: overheadMonths.status })
      .from(overheadMonths)
      .where(
        and(
          eq(overheadMonths.tenantId, ctx.tenantId),
          eq(overheadMonths.month, month)
        )
      )

    if (monthRow && monthRow.status === "allocated") {
      throw new CostsMonthAllocatedError()
    }

    const expenseRows = await tx
      .select({
        id: expenses.id,
        amount: expenses.amount,
        reversesId: expenses.reversesId,
      })
      .from(expenses)
      .where(
        and(
          eq(expenses.tenantId, ctx.tenantId),
          eq(expenses.month, month)
        )
      )

    const pool = netExpenseTotal(expenseRows)
    if (pool <= 0n) {
      throw new CostsNothingToAllocateError()
    }

    const inputs = await loadAllocationInputs(tx, ctx, month)
    const lines = planOverheadAllocation(policy, month, pool, inputs)
    if (lines.length === 0) {
      throw new CostsNoActiveBatchesError()
    }

    return lines
  })
}

export async function allocateOverhead(
  db: Db | Tx,
  ctx: TenantContext,
  input: { month: string }
): Promise<OverheadMonthView> {
  assertCanManageCosts(ctx)

  if (!MONTH_ISO.test(input.month)) {
    throw new ValidationError({ month: "errors.field.month" })
  }

  return withTx(db, ctx, null, async (tx) => {
    const policies = await readPolicies(tx)
    const policy = policies["costing.overhead_allocation"]
    if (policy === "none") {
      throw new CostsOverheadDisabledError()
    }

    const monthRow = await lockOverheadMonth(tx, ctx, input.month)
    if (monthRow.status === "allocated") {
      throw new CostsMonthAllocatedError()
    }

    const expenseRows = await tx
      .select({
        id: expenses.id,
        amount: expenses.amount,
        reversesId: expenses.reversesId,
      })
      .from(expenses)
      .where(
        and(
          eq(expenses.tenantId, ctx.tenantId),
          eq(expenses.month, input.month)
        )
      )

    const pool = netExpenseTotal(expenseRows)
    if (pool <= 0n) {
      throw new CostsNothingToAllocateError()
    }

    const inputs = await loadAllocationInputs(tx, ctx, input.month)
    const lines = planOverheadAllocation(policy, input.month, pool, inputs)
    if (lines.length === 0) {
      throw new CostsNoActiveBatchesError()
    }

    await tx.insert(overheadAllocationLines).values(
      lines.map((line) => ({
        tenantId: ctx.tenantId,
        monthId: monthRow.id,
        batchId: line.batchId,
        weight: line.weight,
        shareMicro: line.shareMicro,
        amount: line.amount,
      }))
    )

    const now = new Date()
    await tx
      .update(overheadMonths)
      .set({
        status: "allocated",
        method: policy,
        pool,
        allocatedAt: now,
        allocatedBy: ctx.userId,
      })
      .where(eq(overheadMonths.id, monthRow.id))

    await writeAudit(tx, ctx, {
      action: "overhead.allocate",
      entityType: "overhead_months",
      entityId: monthRow.id,
      after: auditSnapshot({
        month: input.month,
        status: "allocated",
        method: policy,
        pool,
        lines,
      }),
    })

    return getOverheadMonth(tx, ctx, input.month)
  })
}

export async function reopenOverheadMonth(
  db: Db | Tx,
  ctx: TenantContext,
  input: { month: string; reason: string }
): Promise<OverheadMonthView> {
  assertCanManageCosts(ctx)

  if (!MONTH_ISO.test(input.month)) {
    throw new ValidationError({ month: "errors.field.month" })
  }

  const reason = normalizeReason(input.reason)

  return withTx(db, ctx, null, async (tx) => {
    const monthRow = await lockOverheadMonth(tx, ctx, input.month)
    if (monthRow.status !== "allocated") {
      throw new CostsMonthNotAllocatedError()
    }

    const existingLines = await tx
      .select()
      .from(overheadAllocationLines)
      .where(
        and(
          eq(overheadAllocationLines.tenantId, ctx.tenantId),
          eq(overheadAllocationLines.monthId, monthRow.id)
        )
      )

    await writeAudit(tx, ctx, {
      action: "overhead.reopen",
      entityType: "overhead_months",
      entityId: monthRow.id,
      before: auditSnapshot({
        pool: monthRow.pool,
        method: monthRow.method,
        lines: existingLines,
      }),
      after: auditSnapshot({
        status: "open",
        reopenReason: reason,
      }),
    })

    await tx
      .delete(overheadAllocationLines)
      .where(
        and(
          eq(overheadAllocationLines.tenantId, ctx.tenantId),
          eq(overheadAllocationLines.monthId, monthRow.id)
        )
      )

    const now = new Date()
    await tx
      .update(overheadMonths)
      .set({
        status: "open",
        method: null,
        pool: null,
        reopenedAt: now,
        reopenedBy: ctx.userId,
        reopenReason: reason,
      })
      .where(eq(overheadMonths.id, monthRow.id))

    return getOverheadMonth(tx, ctx, input.month)
  })
}
