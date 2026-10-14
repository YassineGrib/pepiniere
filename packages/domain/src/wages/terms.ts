import { ValidationError } from "../errors.ts"
import { parseDZD } from "../money.ts"

export const PAY_TYPES = ["monthly", "contract", "piece"] as const
export type PayType = (typeof PAY_TYPES)[number]

const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/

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

export type TermsLike = {
  payType: PayType
  monthlySalaryCentimes: bigint | null
  effectiveFrom: string
}

/**
 * Returns the pay terms in force on a given ISO date (greatest effectiveFrom ≤ date).
 * Returns null if no terms have taken effect yet.
 */
export function termsOn<T extends TermsLike>(
  terms: ReadonlyArray<T>,
  date: string
): T | null {
  let best: T | null = null
  for (const item of terms) {
    if (item.effectiveFrom <= date) {
      if (best === null || item.effectiveFrom > best.effectiveFrom) {
        best = item
      }
    }
  }
  return best
}

export type EmployeeInput = {
  name?: unknown
  phone?: unknown
  notes?: unknown
  active?: unknown
}

export type NormalizedEmployee = {
  name: string
  phone: string | null
  notes: string | null
  active: boolean
}

/**
 * Normalizes employee input:
 * - name: required, length ≤ 120
 * - phone: optional, length ≤ 40
 * - notes: optional, length ≤ 500
 * - active: boolean, defaults to true
 */
export function normalizeEmployee(input: unknown): NormalizedEmployee {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }
  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  let name = ""
  if (isBlank(source.name)) {
    fieldErrors.name = "errors.field.required"
  } else {
    name = String(source.name).trim()
    if (!name) {
      fieldErrors.name = "errors.field.required"
    } else if (name.length > 120) {
      fieldErrors.name = "errors.field.range"
    }
  }

  let phone: string | null = null
  if (!isBlank(source.phone)) {
    const rawPhone = String(source.phone).trim()
    if (rawPhone.length > 40) {
      fieldErrors.phone = "errors.field.range"
    } else if (rawPhone.length > 0) {
      phone = rawPhone
    }
  }

  let notes: string | null = null
  if (!isBlank(source.notes)) {
    const rawNotes = String(source.notes).trim()
    if (rawNotes.length > 500) {
      fieldErrors.notes = "errors.field.range"
    } else if (rawNotes.length > 0) {
      notes = rawNotes
    }
  }

  const active = typeof source.active === "boolean" ? source.active : true

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return { name, phone, notes, active }
}

export type TermsInput = {
  payType?: unknown
  monthlySalary?: unknown
  monthlySalaryDzd?: unknown
  effectiveFrom?: unknown
}

export type NormalizedTerms = {
  payType: PayType
  monthlySalaryCentimes: bigint | null
  effectiveFrom: string
}

/**
 * Normalizes pay terms:
 * - payType: enum ("monthly" | "contract" | "piece")
 * - monthly requires monthlySalary DZD > 0 (parsed via parseDZD → centimes)
 * - contract / piece must NOT carry a salary
 * - effectiveFrom: ISO date string YYYY-MM-DD required
 */
export function normalizeTerms(input: unknown): NormalizedTerms {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }
  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  let payType: PayType = "monthly"
  if (isBlank(source.payType)) {
    fieldErrors.payType = "errors.field.required"
  } else if (!PAY_TYPES.includes(source.payType as PayType)) {
    fieldErrors.payType = "errors.field.choice"
  } else {
    payType = source.payType as PayType
  }

  let effectiveFrom = ""
  if (isBlank(source.effectiveFrom)) {
    fieldErrors.effectiveFrom = "errors.field.required"
  } else {
    const str = String(source.effectiveFrom).trim()
    if (!isValidIsoDate(str)) {
      fieldErrors.effectiveFrom = "errors.field.date"
    } else {
      effectiveFrom = str
    }
  }

  const salaryField = "monthlySalaryDzd" in source ? "monthlySalaryDzd" : "monthlySalary"
  const rawSalary = source[salaryField]
  let monthlySalaryCentimes: bigint | null = null

  if (payType === "monthly") {
    if (isBlank(rawSalary)) {
      fieldErrors[salaryField] = "errors.field.required"
    } else if (typeof rawSalary === "bigint") {
      if (rawSalary <= 0n) {
        fieldErrors[salaryField] = "errors.field.range"
      } else {
        monthlySalaryCentimes = rawSalary
      }
    } else if (typeof rawSalary === "number") {
      if (rawSalary <= 0 || !Number.isFinite(rawSalary)) {
        fieldErrors[salaryField] = "errors.field.range"
      } else {
        try {
          monthlySalaryCentimes = parseDZD(String(rawSalary))
        } catch {
          fieldErrors[salaryField] = "errors.field.money"
        }
      }
    } else {
      try {
        const centimes = parseDZD(String(rawSalary).trim())
        if (centimes <= 0n) {
          fieldErrors[salaryField] = "errors.field.range"
        } else {
          monthlySalaryCentimes = centimes
        }
      } catch {
        fieldErrors[salaryField] = "errors.field.money"
      }
    }
  } else {
    if (!isBlank(rawSalary)) {
      fieldErrors[salaryField] = "errors.field.range"
    }
    monthlySalaryCentimes = null
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return { payType, monthlySalaryCentimes, effectiveFrom }
}
