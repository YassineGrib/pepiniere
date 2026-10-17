import { isValidIsoDate } from "../dates.ts"
import { ValidationError } from "../errors.ts"
import { roundHalfAwayFromZero } from "../stock/scaled.ts"

export const BATCH_STATUSES = [
  "draft",
  "planned",
  "in_production",
  "growing",
  "quality_review",
  "ready",
  "closed",
  "cancelled",
] as const
export type BatchStatus = (typeof BATCH_STATUSES)[number]

export const BATCH_ACTIONS = [
  "plan",
  "start",
  "finish",
  "cancel",
  "edit",
  "start_quality",
  "approve_quality",
  "close",
  "add_operation",
  "resow",
  "cancel_operation",
] as const
export type BatchAction = (typeof BATCH_ACTIONS)[number]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

/**
 * Validates whether a batch can transition under a given action.
 *
 * Rules:
 * - plan: from draft
 * - start (first filling): from draft or planned
 * - finish: from in_production
 * - cancel: from draft, planned, in_production, growing
 * - edit: from draft or planned
 * - start_quality: from growing (moves to quality_review)
 * - approve_quality: allowed from quality_review or ready, whatever the healthy count
 *   (healthy 0 on quality_review → back to growing when no other draft; on ready the batch stays ready)
 * - close: from ready (moves to closed)
 * - add_operation: from draft, planned, in_production
 * - resow: from in_production, growing
 * - cancel_operation: from draft, planned, in_production, growing
 */
export function canBatchTransition(
  from: BatchStatus,
  action: BatchAction
): boolean {
  switch (action) {
    case "plan":
      return from === "draft"
    case "start":
      return from === "draft" || from === "planned"
    case "finish":
      return from === "in_production"
    case "cancel":
      return (
        from === "draft" ||
        from === "planned" ||
        from === "in_production" ||
        from === "growing"
      )
    case "edit":
      return from === "draft" || from === "planned"
    case "start_quality":
      return from === "growing"
    case "approve_quality":
      return from === "quality_review" || from === "ready"
    case "close":
      return from === "ready"
    case "add_operation":
      return from === "draft" || from === "planned" || from === "in_production"
    case "resow":
      return from === "in_production" || from === "growing"
    case "cancel_operation":
      return (
        from === "draft" ||
        from === "planned" ||
        from === "in_production" ||
        from === "growing"
      )
    default:
      return false
  }
}

export type BatchInput = {
  speciesId?: unknown
  sachetTypeId?: unknown
  recipeId?: unknown
  plannedSachets?: unknown
  locationId?: unknown
  expectedReadyDate?: unknown
  notes?: unknown
}

export type BatchValues = {
  speciesId: string
  sachetTypeId: string
  recipeId: string | null
  plannedSachets: number
  locationId: string | null
  expectedReadyDate: string | null
  notes: string | null
}

/**
 * Normalizes and validates a production batch.
 */
export function normalizeBatch(input: unknown): BatchValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  // 1. speciesId: required UUID
  let speciesId: string | null = null
  if (isBlank(source.speciesId)) {
    fieldErrors.speciesId = "errors.field.required"
  } else if (
    typeof source.speciesId === "string" &&
    UUID.test(source.speciesId.trim())
  ) {
    speciesId = source.speciesId.trim().toLowerCase()
  } else {
    fieldErrors.speciesId = "errors.field.reference"
  }

  // 2. sachetTypeId: required UUID
  let sachetTypeId: string | null = null
  if (isBlank(source.sachetTypeId)) {
    fieldErrors.sachetTypeId = "errors.field.required"
  } else if (
    typeof source.sachetTypeId === "string" &&
    UUID.test(source.sachetTypeId.trim())
  ) {
    sachetTypeId = source.sachetTypeId.trim().toLowerCase()
  } else {
    fieldErrors.sachetTypeId = "errors.field.reference"
  }

  // 3. recipeId: optional UUID
  let recipeId: string | null = null
  if (!isBlank(source.recipeId)) {
    if (
      typeof source.recipeId === "string" &&
      UUID.test(source.recipeId.trim())
    ) {
      recipeId = source.recipeId.trim().toLowerCase()
    } else {
      fieldErrors.recipeId = "errors.field.reference"
    }
  }

  // 4. plannedSachets: required integer > 0
  let plannedSachets = 0
  if (isBlank(source.plannedSachets)) {
    fieldErrors.plannedSachets = "errors.field.required"
  } else {
    const num = Number(source.plannedSachets)
    if (!Number.isInteger(num)) {
      fieldErrors.plannedSachets = "errors.field.number"
    } else if (num <= 0) {
      fieldErrors.plannedSachets = "errors.field.range"
    } else {
      plannedSachets = num
    }
  }

  // 5. locationId: optional UUID (growing bed / zone)
  let locationId: string | null = null
  if (!isBlank(source.locationId)) {
    if (
      typeof source.locationId === "string" &&
      UUID.test(source.locationId.trim())
    ) {
      locationId = source.locationId.trim().toLowerCase()
    } else {
      fieldErrors.locationId = "errors.field.reference"
    }
  }

  // 6. expectedReadyDate: optional ISO date
  let expectedReadyDate: string | null = null
  if (!isBlank(source.expectedReadyDate)) {
    const str = String(source.expectedReadyDate).trim()
    if (!isValidIsoDate(str)) {
      fieldErrors.expectedReadyDate = "errors.field.date"
    } else {
      expectedReadyDate = str
    }
  }

  // 7. notes: optional text max 500
  let notes: string | null = null
  if (!isBlank(source.notes)) {
    const str = String(source.notes).trim()
    if (str.length > 500) {
      fieldErrors.notes = "errors.field.range"
    } else {
      notes = str || null
    }
  }

  if (
    Object.keys(fieldErrors).length > 0 ||
    !speciesId ||
    !sachetTypeId ||
    plannedSachets <= 0
  ) {
    throw new ValidationError(fieldErrors)
  }

  return {
    speciesId,
    sachetTypeId,
    recipeId,
    plannedSachets,
    locationId,
    expectedReadyDate,
    notes,
  }
}

export type AvailabilityNeedsInput = {
  plannedSachets: number
  fillWeightG?: number | null
  seedsPerSachet?: number | null
  seedsPerKg?: number | null
}

export type AvailabilityNeedsResult = {
  substrateMilli: bigint
  sachets: number
  seedMilli: bigint | null
}

/**
 * Computes required stock resources for a planned batch.
 * - substrateMilli: plannedSachets * fillWeightG * 1000
 * - sachets: plannedSachets
 * - seedMilli: roundHalfAwayFromZero(plannedSachets * seedsPerSachet * 10^6, seedsPerKg) or null if seedsPerKg unavailable
 */
export function availabilityNeeds({
  plannedSachets,
  fillWeightG,
  seedsPerSachet,
  seedsPerKg,
}: AvailabilityNeedsInput): AvailabilityNeedsResult {
  const substrateMilli =
    fillWeightG != null && fillWeightG > 0
      ? BigInt(plannedSachets) * BigInt(Math.round(fillWeightG)) * 1000n
      : 0n

  let seedMilli: bigint | null = null
  if (seedsPerKg != null && seedsPerKg > 0) {
    const sps = seedsPerSachet != null && seedsPerSachet > 0 ? seedsPerSachet : 1
    const totalSeeds = BigInt(plannedSachets) * BigInt(sps)
    seedMilli = roundHalfAwayFromZero(totalSeeds * 1_000_000n, BigInt(seedsPerKg))
  }

  return {
    substrateMilli,
    sachets: plannedSachets,
    seedMilli,
  }
}
