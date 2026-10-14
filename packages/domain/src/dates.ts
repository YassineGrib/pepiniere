const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/

/**
 * Validates that a string is a valid ISO calendar date (YYYY-MM-DD).
 * Rejects non-existent calendar dates such as February 30th (e.g. 2026-02-30)
 * or February 29th on non-leap years.
 */
export function isValidIsoDate(value: string): boolean {
  if (!DATE_ISO.test(value)) return false
  const [yearStr, monthStr, dayStr] = value.split("-")
  const year = Number(yearStr)
  const month = Number(monthStr)
  const day = Number(dayStr)
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}
