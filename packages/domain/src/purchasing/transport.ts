import { roundHalfAwayFromZero } from "../stock/scaled.ts"

export type TransportAllocationItem = {
  qtyMilli: bigint
  valueCentimes: bigint
}

/**
 * Allocates transport centimes across items in proportion to line value (centimes).
 * Uses the largest remainder method so integer parts sum exactly to transport centimes.
 * Ties are broken by lower index first.
 * If all line values are 0, transport is split in proportion to qtyMilli instead.
 *
 * Each item's extra cost per base unit in micro-centimes is computed as:
 * extra = roundHalfAwayFromZero(part * 1_000_000_000n, qtyMilli)
 *
 * Returns extra cost micro-centimes per base unit per item.
 */
export function allocateTransport(
  items: ReadonlyArray<TransportAllocationItem>,
  transport: bigint
): bigint[] {
  if (items.length === 0) return []
  if (transport === 0n) return items.map(() => 0n)
  if (transport < 0n) {
    throw new RangeError("Transport cost cannot be negative")
  }

  // If every value is 0, split by qtyMilli instead
  const allZeroValues = items.every((item) => item.valueCentimes === 0n)
  const weights = items.map((item) => (allZeroValues ? item.qtyMilli : item.valueCentimes))
  const totalWeight = weights.reduce((acc, w) => acc + w, 0n)

  if (totalWeight === 0n) {
    return items.map(() => 0n)
  }

  const quotients: bigint[] = []
  const remainders: bigint[] = []
  let sumQuotients = 0n

  for (let i = 0; i < items.length; i++) {
    const weight = weights[i] ?? 0n
    const product = transport * weight
    const q = product / totalWeight
    const r = product % totalWeight
    quotients.push(q)
    remainders.push(r)
    sumQuotients += q
  }

  const remainderToDistribute = transport - sumQuotients
  const parts = [...quotients]

  const indices = items.map((_, i) => i)
  indices.sort((a, b) => {
    const remA = remainders[a] ?? 0n
    const remB = remainders[b] ?? 0n
    const diff = remB - remA
    if (diff > 0n) return 1
    if (diff < 0n) return -1
    return a - b
  })

  const countToAdd = Number(remainderToDistribute)
  for (let i = 0; i < countToAdd; i++) {
    const idx = indices[i]
    if (idx !== undefined) {
      parts[idx] = (parts[idx] ?? 0n) + 1n
    }
  }

  return items.map((item, i) => {
    const part = parts[i] ?? 0n
    if (part === 0n || item.qtyMilli === 0n) return 0n
    return roundHalfAwayFromZero(part * 1_000_000_000n, item.qtyMilli)
  })
}
