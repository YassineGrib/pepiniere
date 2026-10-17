import { isValidIsoDate } from "../dates.ts"
import { ValidationError } from "../errors.ts"
import { type Policies, type PolicyValue } from "../policies.ts"
import { roundHalfAwayFromZero } from "../stock/scaled.ts"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

export type CountMethodPolicy =
  | { method: "full" }
  | { method: "sample"; samplePct: number }

export function resolveCountMethodPolicy(
  policy?:
    | PolicyValue<"quality.count_method">
    | Policies
    | CountMethodPolicy
    | { [key: string]: unknown }
    | null
): { method: "full" | "sample"; samplePct: number | null } {
  if (!policy || typeof policy !== "object") {
    return { method: "full", samplePct: null }
  }
  const raw =
    "quality.count_method" in policy
      ? (policy as Record<string, unknown>)["quality.count_method"]
      : policy
  if (typeof raw === "object" && raw !== null) {
    const obj = raw as { method?: unknown; samplePct?: unknown }
    if (obj.method === "sample") {
      const pct =
        typeof obj.samplePct === "number" && Number.isInteger(obj.samplePct)
          ? obj.samplePct
          : null
      return { method: "sample", samplePct: pct }
    }
  }
  return { method: "full", samplePct: null }
}

export type GerminationCountInput = {
  date?: unknown
  countDate?: unknown
  method?: unknown
  samplePct?: unknown
  inspected?: unknown
  germinated?: unknown
  notes?: unknown
  batchId?: unknown
}

export type GerminationCountValues = {
  date: string
  method: "full" | "sample"
  samplePct: number | null
  inspected: number
  germinated: number
  notes: string | null
  batchId?: string
}

/**
 * Normalizes and validates a germination count input.
 *
 * Rules:
 * - date: required ISO calendar date (YYYY-MM-DD)
 * - method: "full" | "sample" (default from policy)
 * - samplePct: 1..100 integer (sample only; default from policy)
 * - inspected: integer > 0
 * - germinated: integer 0..inspected
 * - notes: optional string <= 500 characters
 * - batchId: optional UUID
 */
export function normalizeGerminationCount(
  input: unknown,
  policy?:
    | PolicyValue<"quality.count_method">
    | Policies
    | CountMethodPolicy
    | { [key: string]: unknown }
    | null
): GerminationCountValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}
  const policyDefault = resolveCountMethodPolicy(policy)

  // 1. date: required ISO calendar date
  let date = ""
  const rawDate = source.date ?? source.countDate
  if (isBlank(rawDate)) {
    fieldErrors.date = "errors.field.required"
  } else {
    const str = String(rawDate).trim()
    if (!isValidIsoDate(str)) {
      fieldErrors.date = "errors.field.date"
    } else {
      date = str
    }
  }

  // 2. method: "full" | "sample" (default from policy)
  let method: "full" | "sample" = policyDefault.method
  if (!isBlank(source.method)) {
    if (source.method === "full" || source.method === "sample") {
      method = source.method
    } else {
      fieldErrors.method = "errors.field.choice"
    }
  }

  // 3. samplePct: 1..100 integer (sample only; default from policy)
  let samplePct: number | null = null
  if (method === "sample") {
    if (isBlank(source.samplePct)) {
      if (policyDefault.samplePct !== null) {
        samplePct = policyDefault.samplePct
      } else {
        fieldErrors.samplePct = "errors.field.required"
      }
    } else {
      const num = Number(source.samplePct)
      if (!Number.isInteger(num)) {
        fieldErrors.samplePct = "errors.field.number"
      } else if (num < 1 || num > 100) {
        fieldErrors.samplePct = "errors.field.range"
      } else {
        samplePct = num
      }
    }
  }

  // 4. inspected: integer > 0
  let inspected = 0
  if (isBlank(source.inspected)) {
    fieldErrors.inspected = "errors.field.required"
  } else {
    const num = Number(source.inspected)
    if (!Number.isInteger(num)) {
      fieldErrors.inspected = "errors.field.number"
    } else if (num <= 0) {
      fieldErrors.inspected = "errors.field.range"
    } else {
      inspected = num
    }
  }

  // 5. germinated: integer 0..inspected
  let germinated = 0
  if (isBlank(source.germinated)) {
    fieldErrors.germinated = "errors.field.required"
  } else {
    const num = Number(source.germinated)
    if (!Number.isInteger(num)) {
      fieldErrors.germinated = "errors.field.number"
    } else if (num < 0) {
      fieldErrors.germinated = "errors.field.range"
    } else if (inspected > 0 && num > inspected) {
      fieldErrors.germinated = "errors.field.range"
    } else {
      germinated = num
    }
  }

  // 6. notes: optional string <= 500 characters
  let notes: string | null = null
  if (!isBlank(source.notes)) {
    const str = String(source.notes).trim()
    if (str.length > 500) {
      fieldErrors.notes = "errors.field.range"
    } else {
      notes = str || null
    }
  }

  // 7. batchId: optional UUID
  let batchId: string | undefined = undefined
  if (!isBlank(source.batchId)) {
    if (typeof source.batchId === "string" && UUID.test(source.batchId.trim())) {
      batchId = source.batchId.trim().toLowerCase()
    } else {
      fieldErrors.batchId = "errors.field.reference"
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    date,
    method,
    samplePct,
    inspected,
    germinated,
    notes,
    ...(batchId !== undefined ? { batchId } : {}),
  }
}

export type EstimateGerminatedInput = {
  method: "full" | "sample"
  inspected: number
  germinated: number
  sownSachets: number
}

/**
 * Estimates total germinated sachets for a batch.
 * - full: germinated
 * - sample: roundHalfAwayFromZero(germinated * sownSachets, inspected)
 */
export function estimateGerminated({
  method,
  inspected,
  germinated,
  sownSachets,
}: EstimateGerminatedInput): number {
  if (method === "full") {
    return germinated
  }
  if (inspected <= 0) {
    throw new RangeError("Inspected sachets must be greater than zero")
  }
  if (sownSachets < 0 || germinated < 0) {
    throw new RangeError("Sown sachets and germinated count must be non-negative")
  }
  const result = roundHalfAwayFromZero(
    BigInt(germinated) * BigInt(sownSachets),
    BigInt(inspected)
  )
  return Number(result)
}

/**
 * Returns the germination proportion (0..1) as germinated / inspected.
 */
export function germinationRate(germinated: number, inspected: number): number {
  if (inspected <= 0) return 0
  return germinated / inspected
}

export const GERMINATION_STATUSES = ["draft", "approved"] as const
export type GerminationStatus = (typeof GERMINATION_STATUSES)[number]

export function canGerminationTransition(
  from: GerminationStatus | string,
  to: GerminationStatus | "approve" | string
): boolean {
  if (from !== "draft") return false
  return to === "approved" || to === "approve"
}
