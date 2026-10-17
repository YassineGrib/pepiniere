import { ValidationError } from "../errors.ts"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

export const NURSERY_MOVEMENT_TYPES = [
  "ready_in",
  "transfer_out",
  "transfer_in",
  "loss",
  "adjustment",
  "reversal",
] as const
export type NurseryMovementType = (typeof NURSERY_MOVEMENT_TYPES)[number]

export const NURSERY_LINE_KINDS = ["transfer", "loss", "adjustment"] as const
export type NurseryLineKind = (typeof NURSERY_LINE_KINDS)[number]

export const NURSERY_LOSS_REASONS = [
  "disease",
  "drought",
  "pests",
  "damage",
  "closing",
  "other",
] as const
export type NurseryLossReason = (typeof NURSERY_LOSS_REASONS)[number]

export type ReadySplitLine = {
  locationId: string
  qty: number
}

/**
 * Validates and normalizes ready seedlings distribution across nursery locations.
 *
 * Rules:
 * - 1..10 rows
 * - qty integers > 0
 * - unique locations
 * - sum(qty) = healthy else errors.quality.splitMismatch
 */
export function splitReady(
  healthy: number,
  split: unknown
): ReadySplitLine[] {
  const fieldErrors: Record<string, string> = {}

  if (!Array.isArray(split) || split.length === 0) {
    throw new ValidationError({ split: "errors.quality.splitMismatch" })
  }

  if (split.length > 10) {
    throw new ValidationError({ split: "errors.field.range" })
  }

  const seenLocations = new Set<string>()
  let hasDuplicateLocation = false
  let sumQty = 0
  let hasQtyError = false
  const rows: ReadySplitLine[] = []

  for (let i = 0; i < split.length; i++) {
    const rawLine = split[i]
    if (typeof rawLine !== "object" || rawLine === null || Array.isArray(rawLine)) {
      fieldErrors[`split.${i}.locationId`] = "errors.field.required"
      continue
    }
    const line = rawLine as Record<string, unknown>

    // locationId
    let locationId = ""
    if (isBlank(line.locationId)) {
      fieldErrors[`split.${i}.locationId`] = "errors.field.required"
    } else if (
      typeof line.locationId === "string" &&
      UUID.test(line.locationId.trim())
    ) {
      locationId = line.locationId.trim().toLowerCase()
      if (seenLocations.has(locationId)) {
        hasDuplicateLocation = true
        fieldErrors[`split.${i}.locationId`] = "errors.field.duplicate"
      } else {
        seenLocations.add(locationId)
      }
    } else {
      fieldErrors[`split.${i}.locationId`] = "errors.field.reference"
    }

    // qty
    let qty = 0
    if (isBlank(line.qty)) {
      hasQtyError = true
      fieldErrors[`split.${i}.qty`] = "errors.field.required"
    } else {
      const num = Number(line.qty)
      if (!Number.isInteger(num)) {
        hasQtyError = true
        fieldErrors[`split.${i}.qty`] = "errors.field.number"
      } else if (num <= 0) {
        hasQtyError = true
        fieldErrors[`split.${i}.qty`] = "errors.field.range"
      } else {
        qty = num
        sumQty += num
      }
    }

    if (locationId && qty > 0) {
      rows.push({ locationId, qty })
    }
  }

  if (hasDuplicateLocation) {
    fieldErrors.split = "errors.field.duplicate"
  }

  if (!hasQtyError) {
    if (sumQty !== healthy) {
      fieldErrors.split = "errors.quality.splitMismatch"
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return rows
}

export type NurseryLineValues = {
  batchId: string
  locationId: string
  toLocationId: string | null
  qty: number
  reason: string | null
}

/**
 * Normalizes and validates a nursery stock movement line (transfer, loss, adjustment).
 *
 * Rules:
 * - batchId: required UUID
 * - locationId: required UUID
 * - toLocationId: required UUID for transfer, must differ from locationId
 * - qty: integer > 0 for transfer and loss; signed integer != 0 for adjustment
 * - reason: required for loss (disease|drought|pests|damage|closing|other) and adjustment (text <= 500)
 */
export function normalizeNurseryLine(
  kind: NurseryLineKind | string,
  input: unknown
): NurseryLineValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  if (
    !kind ||
    typeof kind !== "string" ||
    !(NURSERY_LINE_KINDS as readonly string[]).includes(kind)
  ) {
    fieldErrors.kind = "errors.field.choice"
  }

  // 1. batchId: required UUID
  let batchId = ""
  if (isBlank(source.batchId)) {
    fieldErrors.batchId = "errors.field.required"
  } else if (
    typeof source.batchId === "string" &&
    UUID.test(source.batchId.trim())
  ) {
    batchId = source.batchId.trim().toLowerCase()
  } else {
    fieldErrors.batchId = "errors.field.reference"
  }

  // 2. locationId: required UUID
  let locationId = ""
  if (isBlank(source.locationId)) {
    fieldErrors.locationId = "errors.field.required"
  } else if (
    typeof source.locationId === "string" &&
    UUID.test(source.locationId.trim())
  ) {
    locationId = source.locationId.trim().toLowerCase()
  } else {
    fieldErrors.locationId = "errors.field.reference"
  }

  // 3. toLocationId: required UUID for transfer, must differ from locationId
  let toLocationId: string | null = null
  if (kind === "transfer") {
    if (isBlank(source.toLocationId)) {
      fieldErrors.toLocationId = "errors.field.required"
    } else if (
      typeof source.toLocationId === "string" &&
      UUID.test(source.toLocationId.trim())
    ) {
      toLocationId = source.toLocationId.trim().toLowerCase()
      if (locationId && toLocationId === locationId) {
        fieldErrors.toLocationId = "errors.stock.sameLocation"
      }
    } else {
      fieldErrors.toLocationId = "errors.field.reference"
    }
  }

  // 4. qty: integer > 0 for transfer/loss; signed integer != 0 for adjustment
  let qty = 0
  if (isBlank(source.qty)) {
    fieldErrors.qty = "errors.field.required"
  } else {
    const num = Number(source.qty)
    if (!Number.isInteger(num)) {
      fieldErrors.qty = "errors.field.number"
    } else if (kind === "adjustment") {
      if (num === 0) {
        fieldErrors.qty = "errors.field.range"
      } else {
        qty = num
      }
    } else {
      if (num <= 0) {
        fieldErrors.qty = "errors.field.range"
      } else {
        qty = num
      }
    }
  }

  // 5. reason: required for loss and adjustment
  let reason: string | null = null
  if (kind === "loss") {
    if (isBlank(source.reason)) {
      fieldErrors.reason = "errors.field.required"
    } else {
      const r = String(source.reason).trim()
      if (!NURSERY_LOSS_REASONS.includes(r as NurseryLossReason)) {
        fieldErrors.reason = "errors.field.choice"
      } else {
        reason = r
      }
    }
  } else if (kind === "adjustment") {
    if (isBlank(source.reason)) {
      fieldErrors.reason = "errors.field.required"
    } else {
      const r = String(source.reason).trim()
      if (r.length > 500) {
        fieldErrors.reason = "errors.field.range"
      } else {
        reason = r
      }
    }
  } else if (!isBlank(source.reason)) {
    const r = String(source.reason).trim()
    if (r.length > 500) {
      fieldErrors.reason = "errors.field.range"
    } else {
      reason = r || null
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    batchId,
    locationId,
    toLocationId,
    qty,
    reason,
  }
}

/**
 * Ensures on-hand nursery stock balance is sufficient for an outgoing movement.
 * Throws ValidationError with errors.nurseryStock.insufficient and available count if insufficient.
 */
export function checkNurseryStock(onHand: number, required: number): void {
  if (required > onHand) {
    throw new ValidationError(
      { qty: "errors.nurseryStock.insufficient" },
      { available: onHand }
    )
  }
}
