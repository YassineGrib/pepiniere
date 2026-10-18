import { isValidIsoDate } from "../dates.ts"
import { ValidationError } from "../errors.ts"
import { parseDZD } from "../money.ts"

export const ORDER_STATUSES = [
  "draft",
  "confirmed",
  "partially_delivered",
  "delivered",
  "cancelled",
] as const

export type OrderStatus = (typeof ORDER_STATUSES)[number]

const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  draft: ["confirmed", "cancelled"],
  confirmed: ["partially_delivered", "delivered", "cancelled"],
  partially_delivered: ["delivered"],
  delivered: [],
  cancelled: [],
}

export function canOrderTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_ORDER_TRANSITIONS[from]?.includes(to) ?? false
}

export type NormalizedOrder = {
  customerId: string
  orderDate: string
  notes: string | null
  lines: Array<{
    batchId: string
    qty: number
    unitPrice: bigint | null
    priceNote: string | null
  }>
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

export function normalizeOrder(input: unknown, today: string): NormalizedOrder {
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

  let orderDate = ""
  if (isBlank(source.orderDate)) {
    fieldErrors.orderDate = "errors.field.required"
  } else {
    const trimmed = String(source.orderDate).trim()
    if (!isValidIsoDate(trimmed)) {
      fieldErrors.orderDate = "errors.field.date"
    } else if (trimmed > today) {
      fieldErrors.orderDate = "errors.field.range"
    } else {
      orderDate = trimmed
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

  const lines: NormalizedOrder["lines"] = []
  if (!Array.isArray(source.lines) || source.lines.length === 0) {
    fieldErrors.lines = "errors.field.required"
  } else if (source.lines.length > 100) {
    fieldErrors.lines = "errors.field.range"
  } else {
    const seenBatchIds = new Set<string>()

    for (let i = 0; i < source.lines.length; i++) {
      const rawLine = source.lines[i]
      if (typeof rawLine !== "object" || rawLine === null || Array.isArray(rawLine)) {
        fieldErrors[`lines.${i}.form`] = "errors.validation"
        continue
      }
      const lineSource = rawLine as Record<string, unknown>

      let lineBatchId = ""
      if (isBlank(lineSource.batchId)) {
        fieldErrors[`lines.${i}.batchId`] = "errors.field.required"
      } else {
        const trimmed = String(lineSource.batchId).trim()
        if (!UUID_REGEX.test(trimmed)) {
          fieldErrors[`lines.${i}.batchId`] = "errors.field.reference"
        } else {
          const lower = trimmed.toLowerCase()
          if (seenBatchIds.has(lower)) {
            fieldErrors[`lines.${i}.batchId`] = "errors.sales.duplicateBatch"
          } else {
            seenBatchIds.add(lower)
            lineBatchId = lower
          }
        }
      }

      let lineQty = 0
      if (isBlank(lineSource.qty)) {
        fieldErrors[`lines.${i}.qty`] = "errors.field.required"
      } else {
        const num =
          typeof lineSource.qty === "number"
            ? lineSource.qty
            : Number(String(lineSource.qty).trim())
        if (
          !Number.isInteger(num) ||
          num < 1 ||
          num > 10_000_000
        ) {
          fieldErrors[`lines.${i}.qty`] = "errors.field.range"
        } else {
          lineQty = num
        }
      }

      let lineUnitPrice: bigint | null = null
      const rawPrice = lineSource.unitPrice
      if (!isBlank(rawPrice)) {
        if (typeof rawPrice === "bigint") {
          if (rawPrice < 0n) {
            fieldErrors[`lines.${i}.unitPrice`] = "errors.field.range"
          } else {
            lineUnitPrice = rawPrice
          }
        } else if (typeof rawPrice === "number") {
          if (!Number.isFinite(rawPrice) || rawPrice < 0) {
            fieldErrors[`lines.${i}.unitPrice`] = "errors.field.range"
          } else {
            try {
              const parsed = parseDZD(String(rawPrice))
              if (parsed < 0n) {
                fieldErrors[`lines.${i}.unitPrice`] = "errors.field.range"
              } else {
                lineUnitPrice = parsed
              }
            } catch {
              fieldErrors[`lines.${i}.unitPrice`] = "errors.field.range"
            }
          }
        } else if (typeof rawPrice === "string") {
          const trimmed = rawPrice.trim()
          if (trimmed !== "") {
            try {
              const parsed = parseDZD(trimmed)
              if (parsed < 0n) {
                fieldErrors[`lines.${i}.unitPrice`] = "errors.field.range"
              } else {
                lineUnitPrice = parsed
              }
            } catch {
              fieldErrors[`lines.${i}.unitPrice`] = "errors.field.range"
            }
          }
        } else {
          fieldErrors[`lines.${i}.unitPrice`] = "errors.field.range"
        }
      }

      let linePriceNote: string | null = null
      if (!isBlank(lineSource.priceNote)) {
        const trimmed = String(lineSource.priceNote).trim()
        if (trimmed.length > 200) {
          fieldErrors[`lines.${i}.priceNote`] = "errors.field.range"
        } else {
          linePriceNote = trimmed
        }
      }

      lines.push({
        batchId: lineBatchId,
        qty: lineQty,
        unitPrice: lineUnitPrice,
        priceNote: linePriceNote,
      })
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    customerId,
    orderDate,
    notes,
    lines,
  }
}

export function lineAmount(qty: number, unitPrice: bigint): bigint {
  return BigInt(qty) * unitPrice
}

export function orderTotal(
  lines: ReadonlyArray<{ qty: number; unitPrice: bigint }>,
): bigint {
  return lines.reduce(
    (sum, line) => sum + lineAmount(line.qty, line.unitPrice),
    0n,
  )
}

export function lineRemaining(line: {
  qty: number
  dispatched: number
  pendingOther: number
}): number {
  return Math.max(0, line.qty - line.dispatched - line.pendingOther)
}

export function deriveOrderStatus(
  lines: ReadonlyArray<{ qty: number; dispatched: number }>,
): "confirmed" | "partially_delivered" | "delivered" {
  if (lines.length > 0 && lines.every((line) => line.dispatched >= line.qty)) {
    return "delivered"
  }
  const totalDispatched = lines.reduce(
    (sum, line) => sum + line.dispatched,
    0,
  )
  if (totalDispatched > 0) {
    return "partially_delivered"
  }
  return "confirmed"
}

export function suggestFromOldest(
  batches: ReadonlyArray<{
    batchId: string
    number: string
    firstReadyDate: string
    available: number
  }>,
  qty: number,
): { lines: Array<{ batchId: string; qty: number }>; shortfall: number } {
  const sorted = [...batches].sort((a, b) => {
    if (a.firstReadyDate !== b.firstReadyDate) {
      return a.firstReadyDate.localeCompare(b.firstReadyDate)
    }
    return a.number.localeCompare(b.number)
  })

  let remaining = qty
  const lines: Array<{ batchId: string; qty: number }> = []

  for (const b of sorted) {
    if (remaining <= 0) break
    if (b.available <= 0) continue
    const take = Math.min(b.available, remaining)
    if (take > 0) {
      lines.push({ batchId: b.batchId, qty: take })
      remaining -= take
    }
  }

  return { lines, shortfall: remaining }
}
