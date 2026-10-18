import { roundHalfAwayFromZero } from "../stock/scaled.ts"

/**
 * Calculates a rate in integer basis points (1 bp = 0.01%).
 * Formula: roundHalfAwayFromZero(numerator * 10_000 / denominator).
 * Returns null when denominator <= 0.
 */
export function rateBp(
  numerator: number | bigint,
  denominator: number | bigint,
): number | null {
  const den = BigInt(denominator)
  if (den <= 0n) return null
  const num = BigInt(numerator)
  const bpBig = roundHalfAwayFromZero(num * 10_000n, den)
  return Number(bpBig)
}

/**
 * Computes weighted unit cost across batches:
 * Σ total ÷ Σ healthy over rows with healthy > 0 (rows with 0 are excluded from both sums),
 * rounded half away from zero; returns null when no rows have healthy > 0.
 */
export function weightedUnitCost(
  rows: ReadonlyArray<{ total: bigint; healthy: number }>,
): bigint | null {
  let sumTotal = 0n
  let sumHealthy = 0
  for (const row of rows) {
    if (row.healthy > 0) {
      sumTotal += row.total
      sumHealthy += row.healthy
    }
  }
  if (sumHealthy <= 0) return null
  return roundHalfAwayFromZero(sumTotal, BigInt(sumHealthy))
}
