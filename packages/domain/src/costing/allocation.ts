import { largestRemainder, splitByShares } from "./remainder.ts"

export type OverheadMethod = "per_sachet" | "per_batch_days"

export type AllocationBatchInput = {
  batchId: string
  number: string
  sownSachets: number
  firstSowingDate: string
  closedDate: string | null
}

export type AllocationLine = {
  batchId: string
  weight: bigint
  shareMicro: bigint
  amount: bigint
}

/**
 * Calculates inclusive active days for a batch in a given month (YYYY-MM).
 * Active days = days from max(first day of month, first sowing date) to min(last day of month, close date).
 * Returns 0 when the batch was not active during that month.
 */
export function activeDaysInMonth(
  month: string,
  firstSowingDate: string,
  closedDate: string | null,
): number {
  const [yearStr, monthStr] = month.split("-")
  const year = Number(yearStr)
  const monthNum = Number(monthStr)
  if (!Number.isFinite(year) || !Number.isFinite(monthNum) || monthNum < 1 || monthNum > 12) {
    return 0
  }

  const lastDay = new Date(Date.UTC(year, monthNum, 0)).getUTCDate()
  const startOfMonth = `${month}-01`
  const endOfMonth = `${month}-${String(lastDay).padStart(2, "0")}`

  const effectiveStart = firstSowingDate > startOfMonth ? firstSowingDate : startOfMonth
  const effectiveEnd = closedDate !== null && closedDate < endOfMonth ? closedDate : endOfMonth

  if (effectiveStart > effectiveEnd) {
    return 0
  }

  const [syStr, smStr, sdStr] = effectiveStart.split("-")
  const [eyStr, emStr, edStr] = effectiveEnd.split("-")
  const sUtc = Date.UTC(Number(syStr), Number(smStr) - 1, Number(sdStr))
  const eUtc = Date.UTC(Number(eyStr), Number(emStr) - 1, Number(edStr))

  if (eUtc < sUtc) {
    return 0
  }

  const msPerDay = 1000 * 60 * 60 * 24
  return Math.round((eUtc - sUtc) / msPerDay) + 1
}

/**
 * Computes allocation weights for eligible batches in month.
 * Batches are sorted by number, and batches with 0 weight are omitted.
 */
export function overheadWeights(
  method: OverheadMethod,
  month: string,
  batches: readonly AllocationBatchInput[],
): Array<{ batchId: string; weight: bigint }> {
  const sorted = [...batches].sort((a, b) => a.number.localeCompare(b.number))
  const results: Array<{ batchId: string; weight: bigint }> = []

  for (const b of sorted) {
    if (b.sownSachets <= 0) continue
    const activeDays = activeDaysInMonth(month, b.firstSowingDate, b.closedDate)
    if (activeDays <= 0) continue

    const weight =
      method === "per_sachet"
        ? BigInt(b.sownSachets)
        : BigInt(b.sownSachets) * BigInt(activeDays)

    if (weight > 0n) {
      results.push({ batchId: b.batchId, weight })
    }
  }

  return results
}

/**
 * Plans the monthly overhead allocation across eligible batches using the largest remainder method.
 * Returns an empty array if no batch has positive weight (caller maps this to errors.costs.noActiveBatches).
 */
export function planOverheadAllocation(
  method: OverheadMethod,
  month: string,
  pool: bigint,
  batches: readonly AllocationBatchInput[],
): AllocationLine[] {
  const weighted = overheadWeights(method, month, batches)
  if (weighted.length === 0) {
    return []
  }

  const weights = weighted.map((w) => w.weight)
  const amounts = largestRemainder(pool, weights)
  const sharesMicro = splitByShares(1_000_000n, weights)

  return weighted.map((w, i) => ({
    batchId: w.batchId,
    weight: w.weight,
    shareMicro: sharesMicro[i] ?? 0n,
    amount: amounts[i] ?? 0n,
  }))
}
