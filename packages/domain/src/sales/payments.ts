import { isValidIsoDate } from "../dates.ts"
import { ValidationError } from "../errors.ts"
import { parseDZD } from "../money.ts"

export { normalizeReason } from "../costing/expenses.ts"

export const CUSTOMER_PAYMENT_METHODS = ["cash", "bank", "cheque", "other"] as const
export type CustomerPaymentMethod = (typeof CUSTOMER_PAYMENT_METHODS)[number]

export type NormalizedCustomerPayment = {
  customerId: string
  payDate: string
  amount: bigint
  method: CustomerPaymentMethod
  reference: string | null
  note: string | null
  allocations: Array<{ invoiceId: string; amount: bigint }> | null
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

export function normalizeCustomerPayment(
  input: unknown,
  today: string,
): NormalizedCustomerPayment {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  let customerId = ""
  if (isBlank(source.customerId)) {
    fieldErrors.customerId = "errors.field.required"
  } else {
    const trimmed = String(source.customerId).trim()
    if (!UUID_REGEX.test(trimmed)) {
      fieldErrors.customerId = "errors.field.reference"
    } else {
      customerId = trimmed.toLowerCase()
    }
  }

  let payDate = ""
  if (isBlank(source.payDate)) {
    fieldErrors.payDate = "errors.field.required"
  } else {
    const trimmed = String(source.payDate).trim()
    if (!isValidIsoDate(trimmed)) {
      fieldErrors.payDate = "errors.field.date"
    } else if (trimmed > today) {
      fieldErrors.payDate = "errors.field.range"
    } else {
      payDate = trimmed
    }
  }

  let amount = 0n
  const rawAmount = source.amount
  if (isBlank(rawAmount)) {
    fieldErrors.amount = "errors.field.required"
  } else if (typeof rawAmount === "bigint") {
    if (rawAmount <= 0n) {
      fieldErrors.amount = "errors.field.range"
    } else {
      amount = rawAmount
    }
  } else if (typeof rawAmount === "number") {
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) {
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
    if (trimmed === "") {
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

  let method: CustomerPaymentMethod = "cash"
  if (isBlank(source.method)) {
    fieldErrors.method = "errors.field.required"
  } else {
    const trimmed = String(source.method).trim()
    if (!CUSTOMER_PAYMENT_METHODS.includes(trimmed as CustomerPaymentMethod)) {
      fieldErrors.method = "errors.field.choice"
    } else {
      method = trimmed as CustomerPaymentMethod
    }
  }

  let reference: string | null = null
  if (!isBlank(source.reference)) {
    const trimmed = String(source.reference).trim()
    if (trimmed.length > 60) {
      fieldErrors.reference = "errors.field.range"
    } else {
      reference = trimmed
    }
  }

  let note: string | null = null
  if (!isBlank(source.note)) {
    const trimmed = String(source.note).trim()
    if (trimmed.length > 500) {
      fieldErrors.note = "errors.field.range"
    } else {
      note = trimmed
    }
  }

  let allocations: Array<{ invoiceId: string; amount: bigint }> | null = null
  if (source.allocations !== undefined && source.allocations !== null) {
    if (!Array.isArray(source.allocations)) {
      fieldErrors.allocations = "errors.field.required"
    } else {
      allocations = []
      const seenInvoices = new Set<string>()
      for (let i = 0; i < source.allocations.length; i++) {
        const item = source.allocations[i]
        if (typeof item !== "object" || item === null || Array.isArray(item)) {
          fieldErrors[`allocations.${i}.form`] = "errors.validation"
          continue
        }
        const itemSource = item as Record<string, unknown>

        let invoiceId = ""
        if (isBlank(itemSource.invoiceId)) {
          fieldErrors[`allocations.${i}.invoiceId`] = "errors.field.required"
        } else {
          const trimmed = String(itemSource.invoiceId).trim()
          if (!UUID_REGEX.test(trimmed)) {
            fieldErrors[`allocations.${i}.invoiceId`] = "errors.field.reference"
          } else {
            invoiceId = trimmed.toLowerCase()
            if (seenInvoices.has(invoiceId)) {
              fieldErrors[`allocations.${i}.invoiceId`] = "errors.field.duplicate"
            } else {
              seenInvoices.add(invoiceId)
            }
          }
        }

        let itemAmount = 0n
        if (isBlank(itemSource.amount)) {
          fieldErrors[`allocations.${i}.amount`] = "errors.field.required"
        } else if (typeof itemSource.amount === "bigint") {
          if (itemSource.amount <= 0n) {
            fieldErrors[`allocations.${i}.amount`] = "errors.field.range"
          } else {
            itemAmount = itemSource.amount
          }
        } else {
          try {
            const parsed = parseDZD(String(itemSource.amount).trim())
            if (parsed <= 0n) {
              fieldErrors[`allocations.${i}.amount`] = "errors.field.range"
            } else {
              itemAmount = parsed
            }
          } catch {
            fieldErrors[`allocations.${i}.amount`] = "errors.field.range"
          }
        }

        allocations.push({ invoiceId, amount: itemAmount })
      }
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    customerId,
    payDate,
    amount,
    method,
    reference,
    note,
    allocations,
  }
}

export function allocateOldestFirst(
  amount: bigint,
  open: ReadonlyArray<{
    invoiceId: string
    invoiceDate: string
    number: string
    open: bigint
  }>,
): {
  allocations: Array<{ invoiceId: string; amount: bigint }>
  unallocated: bigint
} {
  const sorted = [...open].sort((a, b) => {
    if (a.invoiceDate !== b.invoiceDate) {
      return a.invoiceDate.localeCompare(b.invoiceDate)
    }
    const numCmp = a.number.localeCompare(b.number)
    if (numCmp !== 0) return numCmp
    return a.invoiceId.localeCompare(b.invoiceId)
  })

  let remaining = amount
  const allocations: Array<{ invoiceId: string; amount: bigint }> = []

  for (const inv of sorted) {
    if (remaining <= 0n) break
    if (inv.open <= 0n) continue
    const take = remaining < inv.open ? remaining : inv.open
    allocations.push({ invoiceId: inv.invoiceId, amount: take })
    remaining -= take
  }

  return { allocations, unallocated: remaining }
}

export function checkAllocations(
  amount: bigint,
  allocations: ReadonlyArray<{ invoiceId: string; amount: bigint }>,
  openById: ReadonlyMap<string, bigint>,
): void {
  let totalAllocated = 0n

  for (let i = 0; i < allocations.length; i++) {
    const alloc = allocations[i]
    if (!alloc) continue
    if (alloc.amount <= 0n) {
      throw new ValidationError({
        [`allocations.${i}.amount`]: "errors.field.range",
      })
    }

    const open = openById.get(alloc.invoiceId) ?? 0n
    if (alloc.amount > open) {
      throw new ValidationError(
        { [`allocations.${i}.amount`]: "errors.payment.overAllocated" },
        { max: Number(open) },
      )
    }

    const availableForThis = amount - totalAllocated
    if (alloc.amount > availableForThis) {
      throw new ValidationError(
        { [`allocations.${i}.amount`]: "errors.payment.overAllocated" },
        { max: Number(availableForThis >= 0n ? availableForThis : 0n) },
      )
    }

    totalAllocated += alloc.amount
  }
}

export function netPaid(
  rows: ReadonlyArray<{
    id: string
    amount: bigint
    reversesId: string | null
  }>,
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
