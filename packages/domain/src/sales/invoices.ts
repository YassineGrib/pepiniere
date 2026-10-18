import { isValidIsoDate } from "../dates.ts"
import { ValidationError } from "../errors.ts"
import { roundHalfAwayFromZero } from "../stock/scaled.ts"

export type StampDuty = {
  enabled: boolean
  rateBp: number
  minCentimes: number
  maxCentimes: number
}

export type InvoiceTotals = {
  subtotal: bigint
  tvaAmount: bigint
  stampAmount: bigint
  total: bigint
}

export function computeInvoiceTotals(input: {
  subtotal: bigint
  tvaRateBp: number
  paymentTerms: "cash" | "credit"
  stamp: StampDuty
}): InvoiceTotals {
  const tvaAmount = roundHalfAwayFromZero(
    input.subtotal * BigInt(input.tvaRateBp),
    10_000n,
  )

  let stampAmount = 0n
  if (input.paymentTerms === "cash" && input.stamp.enabled) {
    const base = input.subtotal + tvaAmount
    const rawStamp = roundHalfAwayFromZero(
      base * BigInt(input.stamp.rateBp),
      10_000n,
    )
    const min = BigInt(input.stamp.minCentimes)
    const max = BigInt(input.stamp.maxCentimes)
    if (rawStamp < min) {
      stampAmount = min
    } else if (rawStamp > max) {
      stampAmount = max
    } else {
      stampAmount = rawStamp
    }
  }

  const total = input.subtotal + tvaAmount + stampAmount

  return {
    subtotal: input.subtotal,
    tvaAmount,
    stampAmount,
    total,
  }
}

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

export function normalizeInvoiceInput(
  input: unknown,
  today: string,
): { invoiceDate: string; paymentTerms: "cash" | "credit"; dueDate: string } {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  let invoiceDate = ""
  if (isBlank(source.invoiceDate)) {
    fieldErrors.invoiceDate = "errors.field.required"
  } else {
    const trimmed = String(source.invoiceDate).trim()
    if (!isValidIsoDate(trimmed)) {
      fieldErrors.invoiceDate = "errors.field.date"
    } else if (trimmed > today) {
      fieldErrors.invoiceDate = "errors.field.range"
    } else {
      invoiceDate = trimmed
    }
  }

  let paymentTerms: "cash" | "credit" = "cash"
  if (isBlank(source.paymentTerms)) {
    fieldErrors.paymentTerms = "errors.field.required"
  } else {
    const trimmed = String(source.paymentTerms).trim()
    if (trimmed !== "cash" && trimmed !== "credit") {
      fieldErrors.paymentTerms = "errors.field.choice"
    } else {
      paymentTerms = trimmed
    }
  }

  let dueDate = ""
  if (paymentTerms === "cash") {
    dueDate = invoiceDate
  } else {
    if (isBlank(source.dueDate)) {
      fieldErrors.dueDate = "errors.field.required"
    } else {
      const trimmed = String(source.dueDate).trim()
      if (!isValidIsoDate(trimmed)) {
        fieldErrors.dueDate = "errors.field.date"
      } else if (invoiceDate && trimmed < invoiceDate) {
        fieldErrors.dueDate = "errors.field.range"
      } else {
        dueDate = trimmed
      }
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    invoiceDate,
    paymentTerms,
    dueDate,
  }
}

export type InvoicePayState =
  | "unpaid"
  | "partially_paid"
  | "paid"
  | "overdue"
  | "cancelled"

export function invoicePayState(input: {
  status: "issued" | "cancelled"
  total: bigint
  allocated: bigint
  dueDate: string
  today: string
}): InvoicePayState {
  if (input.status === "cancelled") {
    return "cancelled"
  }
  if (input.allocated >= input.total) {
    return "paid"
  }
  if (input.dueDate < input.today) {
    return "overdue"
  }
  if (input.allocated > 0n) {
    return "partially_paid"
  }
  return "unpaid"
}
