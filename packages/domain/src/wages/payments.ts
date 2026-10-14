import { ValidationError } from "../errors.ts"
import { parseDZD } from "../money.ts"

export const PAYMENT_KINDS = ["advance", "payment"] as const
export type PaymentKind = (typeof PAYMENT_KINDS)[number]

export const PAYMENT_METHODS = ["cash", "bank", "other"] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export const PAYMENT_TARGETS = ["month", "contract", "piece"] as const
export type PaymentTarget = (typeof PAYMENT_TARGETS)[number]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/
const MONTH_ISO = /^\d{4}-(0[1-9]|1[0-2])$/

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

function isValidIsoDate(value: string): boolean {
  if (!DATE_ISO.test(value)) return false
  const [yearStr, monthStr, dayStr] = value.split("-")
  const year = Number(yearStr)
  const month = Number(monthStr)
  const day = Number(dayStr)
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

export type PaymentInput = {
  employeeId?: unknown
  requestId?: unknown
  payDate?: unknown
  kind?: unknown
  method?: unknown
  amount?: unknown
  amountDzd?: unknown
  targetType?: unknown
  targetRef?: unknown
  note?: unknown
}

export type NormalizedPayment = {
  employeeId: string
  requestId: string
  payDate: string
  kind: PaymentKind
  method: PaymentMethod
  amountCentimes: bigint
  targetType: PaymentTarget
  targetRef: string | null
  note: string | null
}

/**
 * Normalizes payment / advance input:
 * - employeeId: required UUID
 * - payDate: required ISO date YYYY-MM-DD
 * - kind: "advance" | "payment"
 * - method: "cash" | "bank" | "other"
 * - amount: DZD > 0 (parsed via parseDZD → centimes)
 * - targetType: "month" | "contract" | "piece"
 * - targetRef: validated "YYYY-MM" when targetType is "month"
 * - note: optional string ≤ 200
 */
export function normalizePayment(input: unknown): NormalizedPayment {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }
  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  let employeeId = ""
  if (isBlank(source.employeeId)) {
    fieldErrors.employeeId = "errors.field.required"
  } else {
    const str = String(source.employeeId).trim()
    if (!UUID.test(str)) {
      fieldErrors.employeeId = "errors.field.reference"
    } else {
      employeeId = str
    }
  }

  let requestId = ""
  if (isBlank(source.requestId)) {
    fieldErrors.requestId = "errors.field.required"
  } else {
    const str = String(source.requestId).trim()
    if (!UUID.test(str)) {
      fieldErrors.requestId = "errors.field.reference"
    } else {
      requestId = str
    }
  }

  let payDate = ""
  if (isBlank(source.payDate)) {
    fieldErrors.payDate = "errors.field.required"
  } else {
    const str = String(source.payDate).trim()
    if (!isValidIsoDate(str)) {
      fieldErrors.payDate = "errors.field.date"
    } else {
      payDate = str
    }
  }

  let kind: PaymentKind = "advance"
  if (isBlank(source.kind)) {
    fieldErrors.kind = "errors.field.required"
  } else if (!PAYMENT_KINDS.includes(source.kind as PaymentKind)) {
    fieldErrors.kind = "errors.field.choice"
  } else {
    kind = source.kind as PaymentKind
  }

  let method: PaymentMethod = "cash"
  if (isBlank(source.method)) {
    fieldErrors.method = "errors.field.required"
  } else if (!PAYMENT_METHODS.includes(source.method as PaymentMethod)) {
    fieldErrors.method = "errors.field.choice"
  } else {
    method = source.method as PaymentMethod
  }

  const amountField = "amountDzd" in source ? "amountDzd" : "amount"
  const rawAmount = source[amountField]
  let amountCentimes = 0n

  if (isBlank(rawAmount)) {
    fieldErrors[amountField] = "errors.field.required"
  } else if (typeof rawAmount === "bigint") {
    if (rawAmount <= 0n) {
      fieldErrors[amountField] = "errors.field.range"
    } else {
      amountCentimes = rawAmount
    }
  } else if (typeof rawAmount === "number") {
    if (rawAmount <= 0 || !Number.isFinite(rawAmount)) {
      fieldErrors[amountField] = "errors.field.range"
    } else {
      try {
        amountCentimes = parseDZD(String(rawAmount))
      } catch {
        fieldErrors[amountField] = "errors.field.money"
      }
    }
  } else {
    try {
      const centimes = parseDZD(String(rawAmount).trim())
      if (centimes <= 0n) {
        fieldErrors[amountField] = "errors.field.range"
      } else {
        amountCentimes = centimes
      }
    } catch {
      fieldErrors[amountField] = "errors.field.money"
    }
  }

  let targetType: PaymentTarget = "month"
  if (isBlank(source.targetType)) {
    fieldErrors.targetType = "errors.field.required"
  } else if (!PAYMENT_TARGETS.includes(source.targetType as PaymentTarget)) {
    fieldErrors.targetType = "errors.field.choice"
  } else {
    targetType = source.targetType as PaymentTarget
  }

  let targetRef: string | null = null
  if (targetType === "month") {
    if (isBlank(source.targetRef)) {
      fieldErrors.targetRef = "errors.field.required"
    } else {
      const str = String(source.targetRef).trim()
      if (!MONTH_ISO.test(str)) {
        fieldErrors.targetRef = "errors.field.date"
      } else {
        targetRef = str
      }
    }
  } else {
    if (!isBlank(source.targetRef)) {
      const str = String(source.targetRef).trim()
      if (str.length > 100) {
        fieldErrors.targetRef = "errors.field.range"
      } else if (str.length > 0) {
        targetRef = str
      }
    }
  }

  let note: string | null = null
  if (!isBlank(source.note)) {
    const str = String(source.note).trim()
    if (str.length > 200) {
      fieldErrors.note = "errors.field.range"
    } else if (str.length > 0) {
      note = str
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    employeeId,
    requestId,
    payDate,
    kind,
    method,
    amountCentimes,
    targetType,
    targetRef,
    note,
  }
}

import { settlement } from "./monthly.ts"
export { settlement }

