export const AGEING_BUCKETS = [
  "d0_30",
  "d31_60",
  "d61_90",
  "d90_plus",
] as const

export type AgeingBucket = (typeof AGEING_BUCKETS)[number]

/**
 * Returns number of calendar days from `from` to `to` (to - from).
 * May be negative if `to` is before `from`.
 */
export function daysBetween(from: string, to: string): number {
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
  return Math.round((utc2 - utc1) / 86_400_000)
}

/**
 * Categorizes an invoice due date relative to today into an ageing bucket:
 * days overdue <= 30 (including not yet due) -> "d0_30",
 * <= 60 -> "d31_60",
 * <= 90 -> "d61_90",
 * else -> "d90_plus".
 */
export function ageingBucket(dueDate: string, today: string): AgeingBucket {
  const overdue = daysBetween(dueDate, today)
  if (overdue <= 30) return "d0_30"
  if (overdue <= 60) return "d31_60"
  if (overdue <= 90) return "d61_90"
  return "d90_plus"
}

/**
 * Ages customer receivables:
 * Invoices with open <= 0 are ignored.
 * Overdue invoices have dueDate < today.
 */
export function ageReceivables(
  invoices: ReadonlyArray<{ customerId: string; dueDate: string; open: bigint }>,
  today: string,
): Map<string, Record<AgeingBucket, bigint> & { overdueCount: number }> {
  const result = new Map<string, Record<AgeingBucket, bigint> & { overdueCount: number }>()

  for (const inv of invoices) {
    if (inv.open <= 0n) continue

    let entry = result.get(inv.customerId)
    if (!entry) {
      entry = {
        d0_30: 0n,
        d31_60: 0n,
        d61_90: 0n,
        d90_plus: 0n,
        overdueCount: 0,
      }
      result.set(inv.customerId, entry)
    }

    const bucket = ageingBucket(inv.dueDate, today)
    entry[bucket] += inv.open

    if (inv.dueDate < today) {
      entry.overdueCount += 1
    }
  }

  return result
}
