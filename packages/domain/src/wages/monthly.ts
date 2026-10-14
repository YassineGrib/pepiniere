import { roundHalfAwayFromZero } from "../stock/scaled.ts"

export const ATTENDANCE_STATUSES = ["present", "absent", "half_absent"] as const
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number]

const MONTH_ISO = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * Calculates monthly salary deducting absent days.
 * Formula: max(0, monthlyCentimes − roundHalfAwayFromZero(monthlyCentimes × absentHalfDays, 2 × divisor))
 * Absences beyond the month are clamped to 0 (never negative).
 */
export function monthlySalary(
  monthlyCentimes: bigint,
  absentHalfDays: number,
  divisor: number
): bigint {
  if (divisor <= 0) {
    throw new RangeError("Divisor must be greater than zero")
  }
  if (monthlyCentimes < 0n) {
    throw new RangeError("Monthly salary cannot be negative")
  }
  if (absentHalfDays < 0) {
    throw new RangeError("Absent half days cannot be negative")
  }
  const numerator = monthlyCentimes * BigInt(absentHalfDays)
  const denominator = BigInt(2 * divisor)
  const deduction = roundHalfAwayFromZero(numerator, denominator)
  const result = monthlyCentimes - deduction
  return result < 0n ? 0n : result
}

/**
 * Returns the daily rate divisor for a given month based on policy:
 * - "fixed_30": 30
 * - "calendar_days": actual number of days in that month (e.g. 28/29 for Feb, 31 for Oct)
 */
export function divisorFor(policy: "fixed_30" | "calendar_days", month: string): number {
  if (policy === "fixed_30") {
    return 30
  }
  if (!MONTH_ISO.test(month)) {
    throw new RangeError(`Invalid month format "${month}", expected YYYY-MM`)
  }
  const [yearStr, monthStr] = month.split("-")
  const year = Number(yearStr)
  const monthNum = Number(monthStr)
  return new Date(Date.UTC(year, monthNum, 0)).getUTCDate()
}

/**
 * Sums absences in half-days from an attendance sheet:
 * - absent → 2
 * - half_absent → 1
 * - present → 0
 */
export function absentHalfDaysFrom(
  attendance: ReadonlyArray<{ date?: string; status: AttendanceStatus | string }>
): number {
  let count = 0
  for (const entry of attendance) {
    if (entry.status === "absent") {
      count += 2
    } else if (entry.status === "half_absent") {
      count += 1
    }
  }
  return count
}

/**
 * Returns ISO date bounds { from, to } for a month "YYYY-MM".
 */
export function monthBounds(month: string): { from: string; to: string } {
  if (!MONTH_ISO.test(month)) {
    throw new RangeError(`Invalid month format "${month}", expected YYYY-MM`)
  }
  const [yearStr, monthStr] = month.split("-")
  const year = Number(yearStr)
  const monthNum = Number(monthStr)
  const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate()
  return {
    from: `${month}-01`,
    to: `${month}-${String(daysInMonth).padStart(2, "0")}`,
  }
}

/**
 * Settlement = gross − advances (may be negative if worker owes).
 */
export function settlement(gross: bigint, advances: bigint): bigint {
  return gross - advances
}

/**
 * Returns today's ISO date string (YYYY-MM-DD) in the Africa/Algiers time zone.
 */
export function todayInAlgeria(now: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  })
  const parts = formatter.formatToParts(now)
  const year = parts.find((p) => p.type === "year")?.value ?? "1970"
  const month = parts.find((p) => p.type === "month")?.value ?? "01"
  const day = parts.find((p) => p.type === "day")?.value ?? "01"
  return `${year}-${month}-${day}`
}

/**
 * Returns the current month ISO string (YYYY-MM) in the Africa/Algiers time zone.
 */
export function currentMonthInAlgeria(now: Date = new Date()): string {
  return todayInAlgeria(now).slice(0, 7)
}

/**
 * Calculates absent half-days for days in a month prior to the start of a worker's
 * first monthly terms (2 half-days per day).
 * If the worker's first monthly terms start on or before the 1st of the month, returns 0.
 * If the first monthly terms start after the 1st of this month (e.g. 2026-10-15),
 * days from the 1st up to (effective_from - 1) count as absent: 2 × (day - 1).
 */
export function preHireAbsentHalfDays(
  firstMonthlyEffectiveFrom: string | null | undefined,
  month: string
): number {
  if (!firstMonthlyEffectiveFrom) return 0
  const { from } = monthBounds(month)
  if (!firstMonthlyEffectiveFrom.startsWith(month)) {
    return 0
  }
  if (firstMonthlyEffectiveFrom <= from) {
    return 0
  }
  const day = Number(firstMonthlyEffectiveFrom.split("-")[2])
  if (!Number.isFinite(day) || day <= 1) {
    return 0
  }
  return (day - 1) * 2
}
