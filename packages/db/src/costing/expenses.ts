import { and, asc, eq } from "drizzle-orm"

import {
  currentMonthInAlgeria,
  normalizeExpense,
  normalizeReason,
  ValidationError,
  type ExpenseCategory,
} from "@workspace/domain"

import { writeAudit } from "../audit.ts"
import type { Db, Tx } from "../client.ts"
import { expenses, payrollMonths } from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import type { TenantContext } from "../tenant.ts"
import { loadUserNames } from "../users/names.ts"
import {
  assertCanManageCosts,
  assertCanViewCosts,
  CostsAlreadyReversedError,
  CostsCannotReverseReversalError,
  CostsDuplicateRequestError,
  CostsMonthAllocatedError,
  CostsNoPayrollError,
  CostsNotFoundError,
  CostsPayrollAlreadyImportedError,
  lockOverheadMonth,
  withTx,
} from "./shared.ts"

const MONTH_ISO = /^\d{4}-(0[1-9]|1[0-2])$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type ExpenseRow = {
  id: string
  month: string
  category: ExpenseCategory
  amount: bigint
  label: string
  notes: string | null
  source: "manual" | "payroll"
  reason: string | null
  reversesId: string | null
  reversedById: string | null
  createdAt: Date
  createdBy: string | null
  createdByName: string | null
}

function toExpenseRow(
  row: typeof expenses.$inferSelect,
  reversedById: string | null,
  createdByName: string | null = null
): ExpenseRow {
  return {
    id: row.id,
    month: row.month,
    category: row.category as ExpenseCategory,
    amount: row.amount,
    label: row.label,
    notes: row.notes,
    source: row.source as "manual" | "payroll",
    reason: row.reason,
    reversesId: row.reversesId,
    reversedById,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    createdByName,
  }
}

async function findExpenseByRequestId(
  tx: Tx,
  ctx: TenantContext,
  requestId: string
): Promise<ExpenseRow | null> {
  const [row] = await tx
    .select()
    .from(expenses)
    .where(
      and(
        eq(expenses.tenantId, ctx.tenantId),
        eq(expenses.requestId, requestId)
      )
    )
  if (!row) return null

  const [reversal] = await tx
    .select({ id: expenses.id })
    .from(expenses)
    .where(
      and(
        eq(expenses.tenantId, ctx.tenantId),
        eq(expenses.reversesId, row.id)
      )
    )
    .limit(1)

  return toExpenseRow(row, reversal?.id ?? null)
}

export async function createExpense(
  db: Db | Tx,
  ctx: TenantContext,
  input: unknown
): Promise<ExpenseRow> {
  assertCanManageCosts(ctx)

  const rawRequestId =
    typeof input === "object" && input !== null && "requestId" in input
      ? (input as Record<string, unknown>).requestId
      : undefined
  const requestId =
    typeof rawRequestId === "string" && rawRequestId.trim().length > 0
      ? rawRequestId.trim()
      : undefined

  const currentMonth = currentMonthInAlgeria()
  const normalized = normalizeExpense(input, currentMonth)

  return withTx(db, ctx, null, async (tx) => {
    const monthRow = await lockOverheadMonth(tx, ctx, normalized.month)
    if (monthRow.status === "allocated") {
      throw new CostsMonthAllocatedError()
    }

    if (requestId) {
      const existing = await findExpenseByRequestId(tx, ctx, requestId)
      if (existing) {
        if (
          existing.reversesId !== null ||
          existing.month !== normalized.month ||
          existing.category !== normalized.category ||
          existing.amount !== normalized.amount ||
          existing.label !== normalized.label
        ) {
          throw new CostsDuplicateRequestError()
        }
        return existing
      }
    }

    try {
      const [inserted] = await tx
        .insert(expenses)
        .values({
          tenantId: ctx.tenantId,
          month: normalized.month,
          category: normalized.category,
          amount: normalized.amount,
          label: normalized.label,
          notes: normalized.notes,
          source: "manual",
          requestId: requestId ?? null,
          createdBy: ctx.userId,
        })
        .returning()

      if (!inserted) {
        throw new Error("Failed to insert expense")
      }

      await writeAudit(tx, ctx, {
        action: "expense.create",
        entityType: "expenses",
        entityId: inserted.id,
        after: auditSnapshot(inserted),
      })

      return toExpenseRow(inserted, null)
    } catch (err) {
      if (requestId && isUniqueViolation(err)) {
        throw new CostsDuplicateRequestError()
      }
      throw err
    }
  })
}

export async function reverseExpense(
  db: Db | Tx,
  ctx: TenantContext,
  input: { expenseId: string; reason: string; requestId?: string }
): Promise<ExpenseRow> {
  assertCanManageCosts(ctx)

  if (typeof input.expenseId !== "string" || !UUID.test(input.expenseId)) {
    throw new CostsNotFoundError()
  }

  const reason = normalizeReason(input.reason)
  const requestId =
    typeof input.requestId === "string" && input.requestId.trim().length > 0
      ? input.requestId.trim()
      : undefined

  return withTx(db, ctx, null, async (tx) => {
    const [original] = await tx
      .select()
      .from(expenses)
      .where(
        and(
          eq(expenses.tenantId, ctx.tenantId),
          eq(expenses.id, input.expenseId)
        )
      )

    if (!original) {
      throw new CostsNotFoundError()
    }

    if (original.reversesId !== null) {
      throw new CostsCannotReverseReversalError()
    }

    const monthRow = await lockOverheadMonth(tx, ctx, original.month)
    if (monthRow.status === "allocated") {
      throw new CostsMonthAllocatedError()
    }

    if (requestId) {
      const existing = await findExpenseByRequestId(tx, ctx, requestId)
      if (existing) {
        if (existing.reversesId !== original.id) {
          throw new CostsDuplicateRequestError()
        }
        return existing
      }
    }

    const [existingReversal] = await tx
      .select({ id: expenses.id })
      .from(expenses)
      .where(
        and(
          eq(expenses.tenantId, ctx.tenantId),
          eq(expenses.reversesId, original.id)
        )
      )
      .limit(1)

    if (existingReversal) {
      throw new CostsAlreadyReversedError()
    }

    try {
      const [reversal] = await tx
        .insert(expenses)
        .values({
          tenantId: ctx.tenantId,
          month: original.month,
          category: original.category,
          amount: original.amount,
          label: original.label,
          notes: original.notes,
          source: original.source,
          reason,
          reversesId: original.id,
          requestId: requestId ?? null,
          createdBy: ctx.userId,
        })
        .returning()

      if (!reversal) {
        throw new Error("Failed to insert reversal")
      }

      await writeAudit(tx, ctx, {
        action: "expense.reverse",
        entityType: "expenses",
        entityId: reversal.id,
        before: auditSnapshot(original),
        after: auditSnapshot(reversal),
      })

      return toExpenseRow(reversal, null)
    } catch (err) {
      if (isUniqueViolation(err)) {
        if (requestId) {
          const cause = (err as { cause?: { constraint?: string; message?: string } })?.cause
          const direct = err as { constraint?: string; message?: string }
          const constraint = cause?.constraint ?? direct?.constraint ?? ""
          const msg = `${cause?.message ?? ""} ${direct?.message ?? ""}`
          if (constraint === "expenses_request" || msg.includes("expenses_request")) {
            throw new CostsDuplicateRequestError()
          }
          if (!constraint.includes("expenses_reverses") && !msg.includes("expenses_reverses")) {
            throw new CostsDuplicateRequestError()
          }
        }
        throw new CostsAlreadyReversedError()
      }
      throw err
    }
  })
}

export async function importPayrollExpense(
  db: Db | Tx,
  ctx: TenantContext,
  input: { month: string; requestId?: string }
): Promise<ExpenseRow> {
  assertCanManageCosts(ctx)

  if (!MONTH_ISO.test(input.month)) {
    throw new ValidationError({ month: "errors.field.month" })
  }
  if (input.month > currentMonthInAlgeria()) {
    throw new ValidationError({ month: "errors.costs.futureMonth" })
  }

  const requestId =
    typeof input.requestId === "string" && input.requestId.trim().length > 0
      ? input.requestId.trim()
      : undefined

  return withTx(db, ctx, null, async (tx) => {
    const monthRow = await lockOverheadMonth(tx, ctx, input.month)
    if (monthRow.status === "allocated") {
      throw new CostsMonthAllocatedError()
    }

    if (requestId) {
      const existing = await findExpenseByRequestId(tx, ctx, requestId)
      if (existing) {
        if (
          existing.source !== "payroll" ||
          existing.month !== input.month ||
          existing.reversesId !== null
        ) {
          throw new CostsDuplicateRequestError()
        }
        return existing
      }
    }

    const existingPayrollExpenses = await tx
      .select({
        id: expenses.id,
        reversesId: expenses.reversesId,
      })
      .from(expenses)
      .where(
        and(
          eq(expenses.tenantId, ctx.tenantId),
          eq(expenses.month, input.month),
          eq(expenses.source, "payroll")
        )
      )

    const reversedIds = new Set<string>()
    for (const e of existingPayrollExpenses) {
      if (e.reversesId !== null) {
        reversedIds.add(e.reversesId)
      }
    }
    const hasActivePayroll = existingPayrollExpenses.some(
      (e) => e.reversesId === null && !reversedIds.has(e.id)
    )
    if (hasActivePayroll) {
      throw new CostsPayrollAlreadyImportedError()
    }

    const closedPayrolls = await tx
      .select({ gross: payrollMonths.gross })
      .from(payrollMonths)
      .where(
        and(
          eq(payrollMonths.tenantId, ctx.tenantId),
          eq(payrollMonths.month, input.month),
          eq(payrollMonths.status, "closed")
        )
      )

    if (closedPayrolls.length === 0) {
      throw new CostsNoPayrollError()
    }

    let totalGross = 0n
    for (const p of closedPayrolls) {
      totalGross += p.gross
    }

    if (totalGross <= 0n) {
      throw new CostsNoPayrollError()
    }

    try {
      const [inserted] = await tx
        .insert(expenses)
        .values({
          tenantId: ctx.tenantId,
          month: input.month,
          category: "permanent_staff",
          amount: totalGross,
          label: `Salaires mensuels ${input.month}`,
          notes: null,
          source: "payroll",
          requestId: requestId ?? null,
          createdBy: ctx.userId,
        })
        .returning()

      if (!inserted) {
        throw new Error("Failed to insert payroll expense")
      }

      await writeAudit(tx, ctx, {
        action: "expense.create",
        entityType: "expenses",
        entityId: inserted.id,
        after: auditSnapshot(inserted),
      })

      return toExpenseRow(inserted, null)
    } catch (err) {
      if (requestId && isUniqueViolation(err)) {
        throw new CostsDuplicateRequestError()
      }
      throw err
    }
  })
}

export async function listExpenses(
  db: Db | Tx,
  ctx: TenantContext,
  filter: { month: string }
): Promise<ExpenseRow[]> {
  assertCanViewCosts(ctx)

  if (!MONTH_ISO.test(filter.month)) {
    return []
  }

  return withTx(db, ctx, null, async (tx) => {
    const rows = await tx
      .select()
      .from(expenses)
      .where(
        and(
          eq(expenses.tenantId, ctx.tenantId),
          eq(expenses.month, filter.month)
        )
      )
      .orderBy(asc(expenses.createdAt), asc(expenses.id))

    const reversalMap = new Map<string, string>()
    for (const r of rows) {
      if (r.reversesId !== null) {
        reversalMap.set(r.reversesId, r.id)
      }
    }

    const userNames = await loadUserNames(
      tx,
      rows.map((r) => r.createdBy)
    )

    return rows.map((r) =>
      toExpenseRow(
        r,
        reversalMap.get(r.id) ?? null,
        r.createdBy ? (userNames.get(r.createdBy) ?? null) : null
      )
    )
  })
}
