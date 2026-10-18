import { isValidIsoDate } from "../dates.ts"
import { ValidationError } from "../errors.ts"

export const REPORT_MAX_DAYS = 366
export const REPORT_ROW_LIMIT = 2000

export type ReportFilter = {
  from: string
  to: string
  speciesId: string | null
  batchId: string | null
  customerId: string | null
  employeeId: string | null
  materialId: string | null
  supplierId: string | null
}

export const PERIOD_PRESETS = [
  "this_month",
  "last_month",
  "this_year",
  "last_12_months",
] as const

export type PeriodPreset = (typeof PERIOD_PRESETS)[number]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const OPTIONAL_ID_KEYS = [
  "speciesId",
  "batchId",
  "customerId",
  "employeeId",
  "materialId",
  "supplierId",
] as const

/**
 * Calculates the inclusive number of calendar days between two ISO dates.
 * e.g. 2026-01-01 to 2026-12-31 = 365.
 */
export function daysInclusive(from: string, to: string): number {
  const partsFrom = from.split("-").map(Number)
  const partsTo = to.split("-").map(Number)
  const y1 = partsFrom[0]
  const m1 = partsFrom[1]
  const d1 = partsFrom[2]
  const y2 = partsTo[0]
  const m2 = partsTo[1]
  const d2 = partsTo[2]
  if (
    y1 === undefined ||
    m1 === undefined ||
    d1 === undefined ||
    y2 === undefined ||
    m2 === undefined ||
    d2 === undefined
  ) {
    return 0
  }
  const utc1 = Date.UTC(y1, m1 - 1, d1)
  const utc2 = Date.UTC(y2, m2 - 1, d2)
  const MS_PER_DAY = 86_400_000
  return Math.round((utc2 - utc1) / MS_PER_DAY) + 1
}

/**
 * Returns an array of "YYYY-MM" month keys covered by the inclusive period.
 */
export function monthsInPeriod(from: string, to: string): string[] {
  const partsFrom = from.split("-").map(Number)
  const partsTo = to.split("-").map(Number)
  const y1 = partsFrom[0]
  const m1 = partsFrom[1]
  const y2 = partsTo[0]
  const m2 = partsTo[1]
  if (
    y1 === undefined ||
    m1 === undefined ||
    y2 === undefined ||
    m2 === undefined
  ) {
    return []
  }
  if (y1 > y2 || (y1 === y2 && m1 > m2)) {
    return []
  }

  const result: string[] = []
  let curY = y1
  let curM = m1

  while (curY < y2 || (curY === y2 && curM <= m2)) {
    result.push(`${curY}-${String(curM).padStart(2, "0")}`)
    curM += 1
    if (curM > 12) {
      curM = 1
      curY += 1
    }
  }

  return result
}

/**
 * Computes standard period bounds { from, to } relative to `today` in Algeria.
 */
export function periodPreset(
  preset: PeriodPreset,
  today: string,
): { from: string; to: string } {
  const parts = today.split("-").map(Number)
  const y = parts[0]
  const m = parts[1]
  const d = parts[2]
  if (y === undefined || m === undefined || d === undefined) {
    throw new RangeError(`Invalid today date: "${today}"`)
  }

  switch (preset) {
    case "this_month": {
      const from = `${y}-${String(m).padStart(2, "0")}-01`
      return { from, to: today }
    }
    case "last_month": {
      let prevM = m - 1
      let prevY = y
      if (prevM < 1) {
        prevM = 12
        prevY -= 1
      }
      const daysInPrevMonth = new Date(Date.UTC(prevY, prevM, 0)).getUTCDate()
      const mStr = String(prevM).padStart(2, "0")
      return {
        from: `${prevY}-${mStr}-01`,
        to: `${prevY}-${mStr}-${String(daysInPrevMonth).padStart(2, "0")}`,
      }
    }
    case "this_year": {
      return {
        from: `${y}-01-01`,
        to: today,
      }
    }
    case "last_12_months": {
      const fromDate = new Date(Date.UTC(y - 1, m - 1, d + 1))
      const fromY = fromDate.getUTCFullYear()
      const fromM = String(fromDate.getUTCMonth() + 1).padStart(2, "0")
      const fromD = String(fromDate.getUTCDate()).padStart(2, "0")
      return {
        from: `${fromY}-${fromM}-${fromD}`,
        to: today,
      }
    }
  }
}

/**
 * Normalizes user input into a validated ReportFilter.
 * - `from` / `to` default to current month to date (`${today.slice(0, 7)}-01` .. `today`).
 * - `from > to` -> ValidationError({ to: "errors.field.range" }).
 * - inclusive length > 366 days -> ValidationError({ to: "errors.reports.periodTooLong" }, { max: 366 }).
 * - optional entity IDs must be valid UUIDs or empty string/null -> null, else errors.field.reference.
 */
export function normalizeReportFilter(
  input: unknown,
  today: string,
): ReportFilter {
  const source =
    typeof input === "object" && input !== null && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {}

  const fieldErrors: Record<string, string> = {}

  let from: string
  if (
    source.from === undefined ||
    source.from === null ||
    (typeof source.from === "string" && source.from.trim() === "")
  ) {
    from = `${today.slice(0, 7)}-01`
  } else if (typeof source.from === "string" && isValidIsoDate(source.from.trim())) {
    from = source.from.trim()
  } else {
    fieldErrors.from = "errors.field.date"
    from = `${today.slice(0, 7)}-01`
  }

  let to: string
  if (
    source.to === undefined ||
    source.to === null ||
    (typeof source.to === "string" && source.to.trim() === "")
  ) {
    to = today
  } else if (typeof source.to === "string" && isValidIsoDate(source.to.trim())) {
    to = source.to.trim()
  } else {
    fieldErrors.to = "errors.field.date"
    to = today
  }

  let periodTooLong = false
  if (!fieldErrors.from && !fieldErrors.to) {
    if (from > to) {
      fieldErrors.to = "errors.field.range"
    } else if (daysInclusive(from, to) > REPORT_MAX_DAYS) {
      fieldErrors.to = "errors.reports.periodTooLong"
      periodTooLong = true
    }
  }

  const ids: Record<(typeof OPTIONAL_ID_KEYS)[number], string | null> = {
    speciesId: null,
    batchId: null,
    customerId: null,
    employeeId: null,
    materialId: null,
    supplierId: null,
  }

  for (const key of OPTIONAL_ID_KEYS) {
    const val = source[key]
    if (
      val === undefined ||
      val === null ||
      (typeof val === "string" && val.trim() === "")
    ) {
      ids[key] = null
    } else if (typeof val === "string" && UUID.test(val.trim())) {
      ids[key] = val.trim().toLowerCase()
    } else {
      fieldErrors[key] = "errors.field.reference"
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    if (periodTooLong) {
      throw new ValidationError(fieldErrors, { max: REPORT_MAX_DAYS })
    }
    throw new ValidationError(fieldErrors)
  }

  return {
    from,
    to,
    speciesId: ids.speciesId,
    batchId: ids.batchId,
    customerId: ids.customerId,
    employeeId: ids.employeeId,
    materialId: ids.materialId,
    supplierId: ids.supplierId,
  }
}
