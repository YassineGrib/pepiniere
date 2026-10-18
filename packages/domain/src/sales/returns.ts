import { isValidIsoDate } from "../dates.ts"
import { ValidationError } from "../errors.ts"
import { parseDZD } from "../money.ts"

export type ReturnRouting = "stock" | "quality_review" | "discard"

export function returnRouting(
  policy: "stock" | "quality_review",
  batchStatus: string,
): ReturnRouting {
  if (batchStatus === "closed") return "discard"
  return policy
}

export type NormalizedReturn = {
  deliveryId: string
  returnDate: string
  reason: string
  creditAmount: bigint | null
  items: Array<{
    deliveryItemId: string
    qty: number
    locationId: string | null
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

export function normalizeReturn(
  input: unknown,
  today: string,
): NormalizedReturn {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  let deliveryId = ""
  if (isBlank(source.deliveryId)) {
    fieldErrors.deliveryId = "errors.field.required"
  } else {
    const trimmed = String(source.deliveryId).trim()
    if (!UUID_REGEX.test(trimmed)) {
      fieldErrors.deliveryId = "errors.field.reference"
    } else {
      deliveryId = trimmed.toLowerCase()
    }
  }

  let returnDate = ""
  if (isBlank(source.returnDate)) {
    fieldErrors.returnDate = "errors.field.required"
  } else {
    const trimmed = String(source.returnDate).trim()
    if (!isValidIsoDate(trimmed)) {
      fieldErrors.returnDate = "errors.field.date"
    } else if (trimmed > today) {
      fieldErrors.returnDate = "errors.field.range"
    } else {
      returnDate = trimmed
    }
  }

  let reason = ""
  if (isBlank(source.reason)) {
    fieldErrors.reason = "errors.field.required"
  } else {
    const trimmed = String(source.reason).trim()
    if (trimmed.length === 0) {
      fieldErrors.reason = "errors.field.required"
    } else if (trimmed.length > 200) {
      fieldErrors.reason = "errors.field.range"
    } else {
      reason = trimmed
    }
  }

  let creditAmount: bigint | null = null
  const rawCredit = source.creditAmount
  if (!isBlank(rawCredit)) {
    if (typeof rawCredit === "bigint") {
      if (rawCredit < 0n) {
        fieldErrors.creditAmount = "errors.field.range"
      } else {
        creditAmount = rawCredit
      }
    } else if (typeof rawCredit === "number") {
      if (!Number.isFinite(rawCredit) || rawCredit < 0) {
        fieldErrors.creditAmount = "errors.field.range"
      } else {
        try {
          const parsed = parseDZD(String(rawCredit))
          if (parsed < 0n) {
            fieldErrors.creditAmount = "errors.field.range"
          } else {
            creditAmount = parsed
          }
        } catch {
          fieldErrors.creditAmount = "errors.field.range"
        }
      }
    } else if (typeof rawCredit === "string") {
      const trimmed = rawCredit.trim()
      if (trimmed !== "") {
        try {
          const parsed = parseDZD(trimmed)
          if (parsed < 0n) {
            fieldErrors.creditAmount = "errors.field.range"
          } else {
            creditAmount = parsed
          }
        } catch {
          fieldErrors.creditAmount = "errors.field.range"
        }
      }
    } else {
      fieldErrors.creditAmount = "errors.field.range"
    }
  }

  const items: NormalizedReturn["items"] = []
  if (!Array.isArray(source.items) || source.items.length === 0) {
    fieldErrors.items = "errors.field.required"
  } else if (source.items.length > 200) {
    fieldErrors.items = "errors.field.range"
  } else {
    const seenDeliveryItems = new Set<string>()
    for (let i = 0; i < source.items.length; i++) {
      const rawItem = source.items[i]
      if (typeof rawItem !== "object" || rawItem === null || Array.isArray(rawItem)) {
        fieldErrors[`items.${i}.form`] = "errors.validation"
        continue
      }
      const itemSource = rawItem as Record<string, unknown>

      let deliveryItemId = ""
      if (isBlank(itemSource.deliveryItemId)) {
        fieldErrors[`items.${i}.deliveryItemId`] = "errors.field.required"
      } else {
        const trimmed = String(itemSource.deliveryItemId).trim()
        if (!UUID_REGEX.test(trimmed)) {
          fieldErrors[`items.${i}.deliveryItemId`] = "errors.field.reference"
        } else {
          deliveryItemId = trimmed.toLowerCase()
          if (seenDeliveryItems.has(deliveryItemId)) {
            fieldErrors[`items.${i}.deliveryItemId`] = "errors.field.duplicate"
          } else {
            seenDeliveryItems.add(deliveryItemId)
          }
        }
      }

      let qty = 0
      if (isBlank(itemSource.qty)) {
        fieldErrors[`items.${i}.qty`] = "errors.field.required"
      } else {
        const num =
          typeof itemSource.qty === "number"
            ? itemSource.qty
            : Number(String(itemSource.qty).trim())
        if (!Number.isInteger(num) || num <= 0) {
          fieldErrors[`items.${i}.qty`] = "errors.field.range"
        } else {
          qty = num
        }
      }

      let locationId: string | null = null
      if (!isBlank(itemSource.locationId)) {
        const trimmed = String(itemSource.locationId).trim()
        if (!UUID_REGEX.test(trimmed)) {
          fieldErrors[`items.${i}.locationId`] = "errors.field.reference"
        } else {
          locationId = trimmed.toLowerCase()
        }
      }

      items.push({
        deliveryItemId,
        qty,
        locationId,
      })
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    deliveryId,
    returnDate,
    reason,
    creditAmount,
    items,
  }
}

export function checkReturnQty(
  qty: number,
  delivered: number,
  returned: number,
  index: number,
): void {
  const max = Math.max(0, delivered - returned)
  if (qty > max || qty <= 0 || !Number.isInteger(qty)) {
    throw new ValidationError(
      { [`items.${index}.qty`]: "errors.delivery.returnExceeds" },
      { max },
    )
  }
}

export function returnCredit(
  items: ReadonlyArray<{ qty: number; unitPrice: bigint }>,
  requested: bigint | null,
): bigint {
  const defaultCredit = items.reduce(
    (sum, item) => sum + BigInt(item.qty) * item.unitPrice,
    0n,
  )

  if (requested === null) {
    return defaultCredit
  }

  if (requested < 0n) {
    throw new ValidationError({ creditAmount: "errors.field.range" })
  }

  if (requested > defaultCredit) {
    throw new ValidationError(
      { creditAmount: "errors.delivery.creditExceeds" },
      { max: Number(defaultCredit) },
    )
  }

  return requested
}

export function releaseSplit(
  qty: number,
  healthy: number,
): { healthy: number; loss: number } {
  if (
    !Number.isInteger(healthy) ||
    !Number.isInteger(qty) ||
    healthy < 0 ||
    qty < 0 ||
    healthy > qty
  ) {
    throw new ValidationError({ healthy: "errors.field.range" })
  }
  return { healthy, loss: qty - healthy }
}
