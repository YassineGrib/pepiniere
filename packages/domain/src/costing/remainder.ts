/**
 * Apportions a total integer amount across weights using the largest remainder method
 * (Hare-Niemeyer). Sum of parts equals total exactly. Ties are broken by earlier index.
 *
 * @throws RangeError when weights is empty, any weight < 0, sum of weights = 0, or total < 0
 */
export function largestRemainder(total: bigint, weights: readonly bigint[]): bigint[] {
  if (total < 0n) {
    throw new RangeError("Total cannot be negative")
  }
  if (weights.length === 0) {
    throw new RangeError("Weights cannot be empty")
  }

  let sumWeights = 0n
  for (let i = 0; i < weights.length; i++) {
    const w = weights[i] ?? 0n
    if (w < 0n) {
      throw new RangeError("Weight cannot be negative")
    }
    sumWeights += w
  }

  if (sumWeights === 0n) {
    throw new RangeError("Sum of weights cannot be zero")
  }

  if (total === 0n) {
    return weights.map(() => 0n)
  }

  type Intermediate = {
    index: number
    base: bigint
    remainder: bigint
  }

  const items: Intermediate[] = []
  let sumBase = 0n

  for (let i = 0; i < weights.length; i++) {
    const w = weights[i] ?? 0n
    const numerator = total * w
    const base = numerator / sumWeights
    const remainder = numerator % sumWeights
    sumBase += base
    items.push({ index: i, base, remainder })
  }

  const deficit = Number(total - sumBase)

  const sorted = [...items].sort((a, b) => {
    if (b.remainder !== a.remainder) {
      return b.remainder > a.remainder ? 1 : -1
    }
    return a.index - b.index
  })

  const bonusIndices = new Set<number>()
  for (let i = 0; i < deficit && i < sorted.length; i++) {
    const entry = sorted[i]
    if (entry !== undefined) {
      bonusIndices.add(entry.index)
    }
  }

  return items.map((item) => item.base + (bonusIndices.has(item.index) ? 1n : 0n))
}

/**
 * Splits a total across micro shares (parts of 1 000 000) using the largest remainder method.
 */
export function splitByShares(total: bigint, sharesMicro: readonly bigint[]): bigint[] {
  return largestRemainder(total, sharesMicro)
}
