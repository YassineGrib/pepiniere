import { ValidationError } from "../errors.ts"
import { formatScaled, QTY_SCALE } from "./scaled.ts"

export type LotBalance = {
  lotId: string
  receivedAt: Date
  expiryDate: string | null
  onHandMilli: bigint
  unitCostMicro: bigint
}

export type FifoAllocation = {
  lotId: string
  qtyMilli: bigint
  costMicro: bigint
}

/**
 * Generates an automatic lot code for untracked materials: AUTO-<YYYYMMDD>-<n>.
 */
export function autoLotCode(date: Date, n: number): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, "0")
  const day = String(date.getUTCDate()).padStart(2, "0")
  return `AUTO-${year}${month}${day}-${n}`
}

/**
 * Suggests lots for an issue/scrap/transfer:
 * Excludes lots with onHandMilli <= 0.
 * Orders earliest expiry first, null expiry last, then oldest receivedAt first.
 */
export function suggestLots(lots: readonly LotBalance[]): LotBalance[] {
  return lots
    .filter((lot) => lot.onHandMilli > 0n)
    .slice()
    .sort((a, b) => {
      // Expiry comparison: non-null before null, earlier date before later
      if (a.expiryDate !== null && b.expiryDate !== null) {
        const cmp = a.expiryDate.localeCompare(b.expiryDate)
        if (cmp !== 0) return cmp
      } else if (a.expiryDate !== null && b.expiryDate === null) {
        return -1
      } else if (a.expiryDate === null && b.expiryDate !== null) {
        return 1
      }

      // Received date comparison: oldest first
      const timeDiff = a.receivedAt.getTime() - b.receivedAt.getTime()
      if (timeDiff !== 0) return timeDiff

      return a.lotId.localeCompare(b.lotId)
    })
}

/**
 * Plans a FIFO issue across available lots for a material.
 * Ignores lots with onHandMilli <= 0.
 * Consumes oldest receivedAt first.
 * If total available stock is insufficient, throws ValidationError with available quantity.
 */
export function planFifo(lots: readonly LotBalance[], qtyMilli: bigint): FifoAllocation[] {
  if (qtyMilli <= 0n) return []

  const eligibleLots = lots
    .filter((lot) => lot.onHandMilli > 0n)
    .slice()
    .sort((a, b) => {
      const timeDiff = a.receivedAt.getTime() - b.receivedAt.getTime()
      if (timeDiff !== 0) return timeDiff
      return a.lotId.localeCompare(b.lotId)
    })

  const totalAvailable = eligibleLots.reduce((sum, lot) => sum + lot.onHandMilli, 0n)

  if (totalAvailable < qtyMilli) {
    const available = formatScaled(totalAvailable, QTY_SCALE)
    throw new ValidationError({ qty: "errors.stock.insufficient" }, { available })
  }

  let remaining = qtyMilli
  const allocations: FifoAllocation[] = []

  for (const lot of eligibleLots) {
    if (remaining <= 0n) break
    const take = remaining < lot.onHandMilli ? remaining : lot.onHandMilli
    allocations.push({
      lotId: lot.lotId,
      qtyMilli: take,
      costMicro: lot.unitCostMicro,
    })
    remaining -= take
  }

  return allocations
}
