import { isValidIsoDate } from "../dates.ts"
import { ValidationError } from "../errors.ts"
import { type Policies, type PolicyValue } from "../policies.ts"
import { type BatchStatus } from "../production/batches.ts"
import { roundHalfAwayFromZero } from "../stock/scaled.ts"
import { resolveCountMethodPolicy, type CountMethodPolicy } from "./germination.ts"

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

export const LOSS_CAUSES = [
  "disease",
  "drought",
  "pests",
  "damage",
  "other",
] as const
export type LossCause = (typeof LOSS_CAUSES)[number]

export type QualityLossLine = {
  cause: LossCause
  count: number
}

export const QUALITY_STATUSES = ["draft", "approved", "cancelled"] as const
export type QualityStatus = (typeof QUALITY_STATUSES)[number]

export const QUALITY_ACTIONS = ["approve", "cancel"] as const
export type QualityAction = (typeof QUALITY_ACTIONS)[number]

/**
 * Checks whether a quality check can transition from a given status.
 * Rules:
 * - draft -> approved (action: approve)
 * - draft -> cancelled (action: cancel)
 */
export function canQualityTransition(
  from: QualityStatus | string,
  toOrAction: QualityStatus | QualityAction | string
): boolean {
  if (from !== "draft") return false
  return (
    toOrAction === "approved" ||
    toOrAction === "cancelled" ||
    toOrAction === "approve" ||
    toOrAction === "cancel"
  )
}

export const QUALITY_CRITERIA_KEYS = [
  "minAgeDays",
  "minHeightCm",
  "minStemMm",
  "rootCriteria",
  "hardeningDays",
] as const
export type QualityCriteriaKey = (typeof QUALITY_CRITERIA_KEYS)[number]

export type QualityCriteriaSnapshot = {
  speciesId?: string
  minAgeDays?: number | null
  minHeightCm?: number | null
  minStemMm?: number | null
  rootCriteria?: string | null
  hardeningDays?: number | null
}

export type QualityCheckValues = {
  date: string
  method: "full" | "sample"
  samplePct: number | null
  inspected: number
  healthy: number
  weak: number
  rejected: number
  losses: QualityLossLine[]
  criteriaSnapshot: QualityCriteriaSnapshot | null
  criteriaChecklist: Record<string, boolean>
  notes: string | null
  batchId?: string
}

/**
 * Normalizes and validates a quality check input.
 *
 * Rules:
 * - date: required ISO calendar date (YYYY-MM-DD)
 * - method: "full" | "sample" (default from policy)
 * - samplePct: 1..100 integer (sample only; default from policy)
 * - inspected: integer > 0
 * - healthy, weak, rejected: integers >= 0
 * - healthy + weak + rejected = inspected (errors.quality.countsMismatch on inspected)
 * - losses: array of { cause, count >= 0 }
 * - sum(losses) <= rejected (errors.quality.lossesExceedRejected on losses)
 * - criteriaChecklist: boolean per criterion present in snapshot
 * - notes: optional string <= 500 characters
 * - batchId: optional UUID
 */
export function normalizeQualityCheck(
  input: unknown,
  criteria: QualityCriteriaSnapshot | null,
  policy?:
    | PolicyValue<"quality.count_method">
    | Policies
    | CountMethodPolicy
    | { [key: string]: unknown }
    | null
): QualityCheckValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}
  const policyDefault = resolveCountMethodPolicy(policy)

  // 1. date
  let date = ""
  const rawDate = source.date ?? source.checkDate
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

  // 5. healthy: integer >= 0
  let healthy = 0
  if (isBlank(source.healthy)) {
    fieldErrors.healthy = "errors.field.required"
  } else {
    const num = Number(source.healthy)
    if (!Number.isInteger(num)) {
      fieldErrors.healthy = "errors.field.number"
    } else if (num < 0) {
      fieldErrors.healthy = "errors.field.range"
    } else {
      healthy = num
    }
  }

  // 6. weak: integer >= 0
  let weak = 0
  if (isBlank(source.weak)) {
    fieldErrors.weak = "errors.field.required"
  } else {
    const num = Number(source.weak)
    if (!Number.isInteger(num)) {
      fieldErrors.weak = "errors.field.number"
    } else if (num < 0) {
      fieldErrors.weak = "errors.field.range"
    } else {
      weak = num
    }
  }

  // 7. rejected: integer >= 0
  let rejected = 0
  if (isBlank(source.rejected)) {
    fieldErrors.rejected = "errors.field.required"
  } else {
    const num = Number(source.rejected)
    if (!Number.isInteger(num)) {
      fieldErrors.rejected = "errors.field.number"
    } else if (num < 0) {
      fieldErrors.rejected = "errors.field.range"
    } else {
      rejected = num
    }
  }

  // 8. Counts arithmetic check: healthy + weak + rejected = inspected
  if (
    !fieldErrors.inspected &&
    !fieldErrors.healthy &&
    !fieldErrors.weak &&
    !fieldErrors.rejected
  ) {
    if (healthy + weak + rejected !== inspected) {
      fieldErrors.inspected = "errors.quality.countsMismatch"
    }
  }

  // 9. losses: [{ cause in disease|drought|pests|damage|other, count >= 0 }]
  const parsedLosses: QualityLossLine[] = []
  if (source.losses !== undefined && source.losses !== null) {
    if (!Array.isArray(source.losses)) {
      fieldErrors.losses = "errors.validation"
    } else {
      let sumLosses = 0
      let hasLossLineError = false
      for (let i = 0; i < source.losses.length; i++) {
        const line = source.losses[i]
        if (typeof line !== "object" || line === null || Array.isArray(line)) {
          fieldErrors[`losses.${i}.cause`] = "errors.field.required"
          hasLossLineError = true
          continue
        }
        const lineObj = line as Record<string, unknown>

        // cause
        let lineCause: LossCause | null = null
        if (isBlank(lineObj.cause)) {
          fieldErrors[`losses.${i}.cause`] = "errors.field.required"
          hasLossLineError = true
        } else if (
          typeof lineObj.cause !== "string" ||
          !LOSS_CAUSES.includes(lineObj.cause as LossCause)
        ) {
          fieldErrors[`losses.${i}.cause`] = "errors.field.choice"
          hasLossLineError = true
        } else {
          lineCause = lineObj.cause as LossCause
        }

        // count
        let lineCount = 0
        if (isBlank(lineObj.count)) {
          fieldErrors[`losses.${i}.count`] = "errors.field.required"
          hasLossLineError = true
        } else {
          const num = Number(lineObj.count)
          if (!Number.isInteger(num)) {
            fieldErrors[`losses.${i}.count`] = "errors.field.number"
            hasLossLineError = true
          } else if (num < 0) {
            fieldErrors[`losses.${i}.count`] = "errors.field.range"
            hasLossLineError = true
          } else {
            lineCount = num
            sumLosses += num
          }
        }

        if (lineCause !== null && lineCount >= 0) {
          parsedLosses.push({ cause: lineCause, count: lineCount })
        }
      }

      // Check sum(losses) <= rejected
      if (!hasLossLineError && !fieldErrors.rejected) {
        if (sumLosses > rejected) {
          fieldErrors.losses = "errors.quality.lossesExceedRejected"
        }
      }
    }
  }

  // 10. criteria checklist: booleans per criterion present in snapshot
  const criteriaSnapshot: QualityCriteriaSnapshot | null = criteria
    ? { ...criteria }
    : null
  const criteriaChecklist: Record<string, boolean> = {}

  if (criteria) {
    const rawChecklist = (
      typeof source.criteriaChecklist === "object" && source.criteriaChecklist !== null
        ? source.criteriaChecklist
        : typeof source.checklist === "object" && source.checklist !== null
          ? source.checklist
          : typeof source.criteria === "object" && source.criteria !== null
            ? source.criteria
            : {}
    ) as Record<string, unknown>

    for (const key of QUALITY_CRITERIA_KEYS) {
      const criterionVal = criteria[key]
      if (criterionVal !== undefined && criterionVal !== null && criterionVal !== "") {
        const val = rawChecklist[key]
        criteriaChecklist[key] = Boolean(val)
      }
    }
  }

  // 11. notes: optional text <= 500 characters
  let notes: string | null = null
  if (!isBlank(source.notes)) {
    const str = String(source.notes).trim()
    if (str.length > 500) {
      fieldErrors.notes = "errors.field.range"
    } else {
      notes = str || null
    }
  }

  // 12. batchId: optional UUID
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
    healthy,
    weak,
    rejected,
    losses: parsedLosses,
    criteriaSnapshot,
    criteriaChecklist,
    notes,
    ...(batchId !== undefined ? { batchId } : {}),
  }
}

export type EstimateHealthyInput = {
  method: "full" | "sample"
  inspected: number
  healthy: number
  availableSachets: number
}

/**
 * Estimates total healthy seedlings for a batch.
 * - full: healthy
 * - sample: roundHalfAwayFromZero(healthy * availableSachets, inspected)
 */
export function estimateHealthy({
  method,
  inspected,
  healthy,
  availableSachets,
}: EstimateHealthyInput): number {
  if (method === "full") {
    return healthy
  }
  if (inspected <= 0) {
    throw new RangeError("Inspected sachets must be greater than zero")
  }
  if (availableSachets < 0 || healthy < 0) {
    throw new RangeError("Available sachets and healthy count must be non-negative")
  }
  const result = roundHalfAwayFromZero(
    BigInt(healthy) * BigInt(availableSachets),
    BigInt(inspected)
  )
  return Number(result)
}

/**
 * Validates batch transitions driven by quality events.
 *
 * Flow:
 * - growing -> quality_review (action: start_quality)
 * - quality_review -> ready when healthy > 0 (action: approve_quality)
 * - ready -> ready when healthy > 0 (action: approve_quality; additional check)
 * - quality_review -> growing when healthy = 0 (action: approve_quality; returns to growing)
 * - ready -> closed (action: close)
 */
export function canBatchQualityTransition(
  from: BatchStatus,
  targetOrAction: BatchStatus | "start_quality" | "approve_quality" | "close" | string,
  context?: { healthy?: number } | number
): boolean {
  const healthy = typeof context === "number" ? context : context?.healthy
  switch (targetOrAction) {
    case "start_quality":
    case "quality_review":
      return from === "growing"
    case "approve_quality":
      if (healthy !== undefined && healthy <= 0) {
        return from === "quality_review"
      }
      return from === "quality_review" || from === "ready"
    case "ready":
      if (healthy !== undefined && healthy <= 0) {
        return false
      }
      return from === "quality_review" || from === "ready"
    case "growing":
      return from === "quality_review" && (healthy === undefined || healthy <= 0)
    case "close":
    case "closed":
      return from === "ready"
    default:
      return false
  }
}
