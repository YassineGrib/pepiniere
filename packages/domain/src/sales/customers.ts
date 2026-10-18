import { ValidationError } from "../errors.ts"
import { parseDZD } from "../money.ts"

export const CUSTOMER_SEGMENTS = [
  "individual",
  "contractor",
  "administration",
  "reforestation_company",
  "other",
] as const

export type CustomerSegment = (typeof CUSTOMER_SEGMENTS)[number]

export type NormalizedCustomer = {
  name: string
  segment: CustomerSegment
  phone: string | null
  address: string | null
  wilaya: string | null
  taxIds: string | null
  creditLimit: bigint | null
  notes: string | null
}

const PHONE_REGEX = /^[0-9+() .-]+$/

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

export function normalizeCustomer(input: unknown): NormalizedCustomer {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  let name = ""
  if (isBlank(source.name)) {
    fieldErrors.name = "errors.field.required"
  } else {
    const trimmed = String(source.name).trim()
    if (trimmed.length === 0) {
      fieldErrors.name = "errors.field.required"
    } else if (trimmed.length > 120) {
      fieldErrors.name = "errors.field.range"
    } else {
      name = trimmed
    }
  }

  let segment: CustomerSegment = "other"
  if (isBlank(source.segment)) {
    fieldErrors.segment = "errors.field.required"
  } else {
    const s = String(source.segment).trim()
    if (!CUSTOMER_SEGMENTS.includes(s as CustomerSegment)) {
      fieldErrors.segment = "errors.field.choice"
    } else {
      segment = s as CustomerSegment
    }
  }

  let phone: string | null = null
  if (!isBlank(source.phone)) {
    const trimmed = String(source.phone).trim()
    if (trimmed.length > 30 || !PHONE_REGEX.test(trimmed)) {
      fieldErrors.phone = "errors.field.range"
    } else {
      phone = trimmed
    }
  }

  let address: string | null = null
  if (!isBlank(source.address)) {
    const trimmed = String(source.address).trim()
    if (trimmed.length > 200) {
      fieldErrors.address = "errors.field.range"
    } else {
      address = trimmed
    }
  }

  let wilaya: string | null = null
  if (!isBlank(source.wilaya)) {
    const trimmed = String(source.wilaya).trim()
    if (trimmed.length > 60) {
      fieldErrors.wilaya = "errors.field.range"
    } else {
      wilaya = trimmed
    }
  }

  let taxIds: string | null = null
  if (!isBlank(source.taxIds)) {
    const trimmed = String(source.taxIds).trim()
    if (trimmed.length > 300) {
      fieldErrors.taxIds = "errors.field.range"
    } else {
      taxIds = trimmed
    }
  }

  let notes: string | null = null
  if (!isBlank(source.notes)) {
    const trimmed = String(source.notes).trim()
    if (trimmed.length > 500) {
      fieldErrors.notes = "errors.field.range"
    } else {
      notes = trimmed
    }
  }

  let creditLimit: bigint | null = null
  const rawLimit = source.creditLimit
  if (!isBlank(rawLimit)) {
    if (typeof rawLimit === "bigint") {
      if (rawLimit < 0n) {
        fieldErrors.creditLimit = "errors.field.range"
      } else {
        creditLimit = rawLimit
      }
    } else if (typeof rawLimit === "number") {
      if (!Number.isFinite(rawLimit) || rawLimit < 0) {
        fieldErrors.creditLimit = "errors.field.range"
      } else {
        try {
          const parsed = parseDZD(String(rawLimit))
          if (parsed < 0n) {
            fieldErrors.creditLimit = "errors.field.range"
          } else {
            creditLimit = parsed
          }
        } catch {
          fieldErrors.creditLimit = "errors.field.range"
        }
      }
    } else if (typeof rawLimit === "string") {
      const trimmed = rawLimit.trim()
      if (trimmed !== "") {
        try {
          const parsed = parseDZD(trimmed)
          if (parsed < 0n) {
            fieldErrors.creditLimit = "errors.field.range"
          } else {
            creditLimit = parsed
          }
        } catch {
          fieldErrors.creditLimit = "errors.field.range"
        }
      }
    } else {
      fieldErrors.creditLimit = "errors.field.range"
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    name,
    segment,
    phone,
    address,
    wilaya,
    taxIds,
    creditLimit,
    notes,
  }
}

export function creditLimitCheck(
  balance: bigint,
  orderTotal: bigint,
  limit: bigint | null,
): { exceeded: boolean; projected: bigint } {
  const projected = balance + orderTotal
  const exceeded = limit !== null && projected > limit
  return { exceeded, projected }
}

export function customerBalance(input: {
  invoiced: bigint
  netPaid: bigint
  credits: bigint
}): bigint {
  return input.invoiced - input.netPaid - input.credits
}
