import { isValidIsoDate } from "../dates.ts"
import { ValidationError } from "../errors.ts"
import { lineRemaining } from "./orders.ts"

export const DELIVERY_STATUSES = [
  "draft",
  "prepared",
  "dispatched",
  "delivered",
  "cancelled",
] as const

export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number]

const ALLOWED_DELIVERY_TRANSITIONS: Record<
  DeliveryStatus,
  readonly DeliveryStatus[]
> = {
  draft: ["prepared", "dispatched", "cancelled"],
  prepared: ["dispatched", "cancelled"],
  dispatched: ["delivered"],
  delivered: [],
  cancelled: [],
}

export function canDeliveryTransition(
  from: DeliveryStatus,
  to: DeliveryStatus,
): boolean {
  return ALLOWED_DELIVERY_TRANSITIONS[from]?.includes(to) ?? false
}

export type NormalizedDelivery = {
  orderId: string
  deliveryDate: string
  recipient: string | null
  vehicle: string | null
  driver: string | null
  notes: string | null
  items: Array<{ itemId: string; locationId: string; qty: number }>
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

export function normalizeDelivery(
  input: unknown,
  today: string,
): NormalizedDelivery {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  let orderId = ""
  if (isBlank(source.orderId)) {
    fieldErrors.orderId = "errors.field.required"
  } else {
    const trimmed = String(source.orderId).trim()
    if (!UUID_REGEX.test(trimmed)) {
      fieldErrors.orderId = "errors.field.reference"
    } else {
      orderId = trimmed.toLowerCase()
    }
  }

  let deliveryDate = ""
  if (isBlank(source.deliveryDate)) {
    fieldErrors.deliveryDate = "errors.field.required"
  } else {
    const trimmed = String(source.deliveryDate).trim()
    if (!isValidIsoDate(trimmed)) {
      fieldErrors.deliveryDate = "errors.field.date"
    } else if (trimmed > today) {
      fieldErrors.deliveryDate = "errors.field.range"
    } else {
      deliveryDate = trimmed
    }
  }

  let recipient: string | null = null
  if (!isBlank(source.recipient)) {
    const trimmed = String(source.recipient).trim()
    if (trimmed.length > 120) {
      fieldErrors.recipient = "errors.field.range"
    } else {
      recipient = trimmed
    }
  }

  let vehicle: string | null = null
  if (!isBlank(source.vehicle)) {
    const trimmed = String(source.vehicle).trim()
    if (trimmed.length > 40) {
      fieldErrors.vehicle = "errors.field.range"
    } else {
      vehicle = trimmed
    }
  }

  let driver: string | null = null
  if (!isBlank(source.driver)) {
    const trimmed = String(source.driver).trim()
    if (trimmed.length > 80) {
      fieldErrors.driver = "errors.field.range"
    } else {
      driver = trimmed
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

  const items: NormalizedDelivery["items"] = []
  if (!Array.isArray(source.items) || source.items.length === 0) {
    fieldErrors.items = "errors.field.required"
  } else if (source.items.length > 200) {
    fieldErrors.items = "errors.field.range"
  } else {
    const seenPairs = new Set<string>()

    for (let i = 0; i < source.items.length; i++) {
      const rawItem = source.items[i]
      if (typeof rawItem !== "object" || rawItem === null || Array.isArray(rawItem)) {
        fieldErrors[`items.${i}.form`] = "errors.validation"
        continue
      }
      const itemSource = rawItem as Record<string, unknown>

      let itemId = ""
      if (isBlank(itemSource.itemId)) {
        fieldErrors[`items.${i}.itemId`] = "errors.field.required"
      } else {
        const trimmed = String(itemSource.itemId).trim()
        if (!UUID_REGEX.test(trimmed)) {
          fieldErrors[`items.${i}.itemId`] = "errors.field.reference"
        } else {
          itemId = trimmed.toLowerCase()
        }
      }

      let locationId = ""
      if (isBlank(itemSource.locationId)) {
        fieldErrors[`items.${i}.locationId`] = "errors.field.required"
      } else {
        const trimmed = String(itemSource.locationId).trim()
        if (!UUID_REGEX.test(trimmed)) {
          fieldErrors[`items.${i}.locationId`] = "errors.field.reference"
        } else {
          locationId = trimmed.toLowerCase()
        }
      }

      if (itemId && locationId) {
        const pair = `${itemId}:${locationId}`
        if (seenPairs.has(pair)) {
          fieldErrors[`items.${i}.locationId`] = "errors.field.duplicate"
        } else {
          seenPairs.add(pair)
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

      items.push({
        itemId,
        locationId,
        qty,
      })
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    orderId,
    deliveryDate,
    recipient,
    vehicle,
    driver,
    notes,
    items,
  }
}

export function checkDeliveryRemaining(
  items: ReadonlyArray<{ itemId: string; qty: number }>,
  lines: ReadonlyMap<
    string,
    { qty: number; dispatched: number; pendingOther: number }
  >,
): void {
  const runningTotals = new Map<string, number>()

  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    if (!item) continue
    const line = lines.get(item.itemId)
    const remaining = line ? lineRemaining(line) : 0
    const currentTotal = (runningTotals.get(item.itemId) ?? 0) + item.qty
    runningTotals.set(item.itemId, currentTotal)

    if (currentTotal > remaining) {
      throw new ValidationError(
        { [`items.${i}.qty`]: "errors.delivery.exceedsRemaining" },
        { remaining },
      )
    }
  }
}
