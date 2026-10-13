import { roundHalfAwayFromZero } from "./scaled.ts"

export type AvgState = {
  totalQtyMilli: bigint
  avgCostMicro: bigint
}

/**
 * Adds an incoming receipt/opening movement to the weighted-average valuation state.
 * If prior quantity <= 0, incoming cost sets the average.
 * Otherwise, the new average is weighted by quantity and rounded half away from zero.
 */
export function addIncoming(s: AvgState, qtyMilli: bigint, costMicro: bigint): AvgState {
  if (qtyMilli <= 0n) return s
  const newTotal = s.totalQtyMilli + qtyMilli
  if (s.totalQtyMilli <= 0n) {
    return { totalQtyMilli: newTotal, avgCostMicro: costMicro }
  }
  const totalValue = s.totalQtyMilli * s.avgCostMicro + qtyMilli * costMicro
  const newAvg = roundHalfAwayFromZero(totalValue, newTotal)
  return { totalQtyMilli: newTotal, avgCostMicro: newAvg }
}

/**
 * Reverses an incoming receipt/opening movement from the weighted-average valuation state.
 * When Q - q <= 0, the average cost remains unchanged and total = Q - q.
 * When Q - q > 0, the snapshot cost is deducted and the remaining average is recalculated.
 */
export function removeIncoming(s: AvgState, qtyMilli: bigint, costMicro: bigint): AvgState {
  const newTotal = s.totalQtyMilli - qtyMilli
  if (newTotal <= 0n) {
    return { totalQtyMilli: newTotal, avgCostMicro: s.avgCostMicro }
  }
  const remainingValue = s.totalQtyMilli * s.avgCostMicro - qtyMilli * costMicro
  const newAvg = remainingValue <= 0n ? 0n : roundHalfAwayFromZero(remainingValue, newTotal)
  return { totalQtyMilli: newTotal, avgCostMicro: newAvg }
}

/**
 * Deducts an outgoing movement (issue, transfer_out, scrap) from the valuation state.
 * The average unit cost remains unchanged.
 */
export function removeOutgoing(s: AvgState, qtyMilli: bigint): AvgState {
  const absQty = qtyMilli < 0n ? -qtyMilli : qtyMilli
  return { totalQtyMilli: s.totalQtyMilli - absQty, avgCostMicro: s.avgCostMicro }
}
