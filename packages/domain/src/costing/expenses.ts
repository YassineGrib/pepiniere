import { ValidationError } from "../errors.ts"
import { parseDZD } from "../money.ts"

export const EXPENSE_CATEGORIES = [
  "water",
  "energy",
  "fuel",
  "equipment",
  "rent",
  "permanent_staff",
  "transport",
  "other",
] as const

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]

export type NormalizedExpense = {
  month: string
  category: ExpenseCategory
  amount: bigint
  label: string
  notes: string | null
}

const MONTH_ISO = /^\d{4}-(0[1-9]|1[0-2])$/

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

/**
 * Normalizes and validates expense input.
 *
 * Field errors:
 * - month → errors.field.required | errors.field.month | errors.costs.futureMonth
 * - category → errors.field.required | errors.field.reference
 * - amount → errors.field.required | errors.field.range (≤ 0 or unparsable)
 * - label → errors.field.required | errors.field.range (> 120)
 * - notes → errors.field.range (> 500)
 */
export function normalizeExpense(input: unknown, currentMonth: string): NormalizedExpense {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  let month = ""
  if (isBlank(source.month)) {
    fieldErrors.month = "errors.field.required"
  } else {
    const m = String(source.month).trim()
    if (!MONTH_ISO.test(m)) {
      fieldErrors.month = "errors.field.month"
    } else if (m > currentMonth) {
      fieldErrors.month = "errors.costs.futureMonth"
    } else {
      month = m
    }
  }

  let category: ExpenseCategory = "other"
  if (isBlank(source.category)) {
    fieldErrors.category = "errors.field.required"
  } else {
    const cat = String(source.category).trim()
    if (!EXPENSE_CATEGORIES.includes(cat as ExpenseCategory)) {
      fieldErrors.category = "errors.field.reference"
    } else {
      category = cat as ExpenseCategory
    }
  }

  const rawAmount = source.amount ?? source.amountDzd
  let amount = 0n
  if (isBlank(rawAmount)) {
    fieldErrors.amount = "errors.field.required"
  } else if (typeof rawAmount === "bigint") {
    if (rawAmount <= 0n) {
      fieldErrors.amount = "errors.field.range"
    } else {
      amount = rawAmount
    }
  } else if (typeof rawAmount === "number") {
    if (rawAmount <= 0 || !Number.isFinite(rawAmount)) {
      fieldErrors.amount = "errors.field.range"
    } else {
      try {
        const parsed = parseDZD(String(rawAmount))
        if (parsed <= 0n) {
          fieldErrors.amount = "errors.field.range"
        } else {
          amount = parsed
        }
      } catch {
        fieldErrors.amount = "errors.field.range"
      }
    }
  } else if (typeof rawAmount === "string") {
    const trimmed = rawAmount.trim()
    if (!trimmed) {
      fieldErrors.amount = "errors.field.required"
    } else {
      try {
        const parsed = parseDZD(trimmed)
        if (parsed <= 0n) {
          fieldErrors.amount = "errors.field.range"
        } else {
          amount = parsed
        }
      } catch {
        fieldErrors.amount = "errors.field.range"
      }
    }
  } else {
    fieldErrors.amount = "errors.field.range"
  }

  let label = ""
  if (isBlank(source.label)) {
    fieldErrors.label = "errors.field.required"
  } else {
    const l = String(source.label).trim()
    if (l.length === 0) {
      fieldErrors.label = "errors.field.required"
    } else if (l.length > 120) {
      fieldErrors.label = "errors.field.range"
    } else {
      label = l
    }
  }

  let notes: string | null = null
  if (!isBlank(source.notes)) {
    const n = String(source.notes).trim()
    if (n.length > 500) {
      fieldErrors.notes = "errors.field.range"
    } else if (n.length > 0) {
      notes = n
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    month,
    category,
    amount,
    label,
    notes,
  }
}

/**
 * Normalizes a reversal or reopen reason: 1..200 characters trimmed.
 * Throws ValidationError { reason: "errors.field.required" | "errors.field.range" }.
 */
export function normalizeReason(input: unknown): string {
  const raw =
    typeof input === "object" && input !== null && "reason" in input
      ? (input as Record<string, unknown>).reason
      : input

  if (isBlank(raw)) {
    throw new ValidationError({ reason: "errors.field.required" })
  }

  const str = String(raw).trim()
  if (str.length === 0) {
    throw new ValidationError({ reason: "errors.field.required" })
  }
  if (str.length > 200) {
    throw new ValidationError({ reason: "errors.field.range" })
  }

  return str
}

/**
 * Calculates net expense total by summing rows that are not reversals and not reversed.
 */
export function netExpenseTotal(
  rows: ReadonlyArray<{ id: string; amount: bigint; reversesId: string | null }>,
): bigint {
  const reversedIds = new Set<string>()
  for (const row of rows) {
    if (row.reversesId !== null) {
      reversedIds.add(row.reversesId)
    }
  }

  let total = 0n
  for (const row of rows) {
    if (row.reversesId === null && !reversedIds.has(row.id)) {
      total += row.amount
    }
  }
  return total
}

/**
 * Calculates net expense totals broken down by category.
 */
export function totalsByCategory(
  rows: ReadonlyArray<{
    id: string
    category: ExpenseCategory
    amount: bigint
    reversesId: string | null
  }>,
): Record<ExpenseCategory, bigint> {
  const reversedIds = new Set<string>()
  for (const row of rows) {
    if (row.reversesId !== null) {
      reversedIds.add(row.reversesId)
    }
  }

  const result: Record<ExpenseCategory, bigint> = {
    water: 0n,
    energy: 0n,
    fuel: 0n,
    equipment: 0n,
    rent: 0n,
    permanent_staff: 0n,
    transport: 0n,
    other: 0n,
  }

  for (const row of rows) {
    if (row.reversesId === null && !reversedIds.has(row.id)) {
      if (row.category in result) {
        result[row.category] += row.amount
      }
    }
  }

  return result
}
