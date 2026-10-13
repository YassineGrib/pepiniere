import { describe, expect, test } from "vitest"

import { movementValue } from "./scaled.ts"
import { addIncoming, removeIncoming, removeOutgoing, type AvgState } from "./valuation.ts"

describe("weighted-average valuation", () => {
  test("worked numbers: receipts at 5 and 7 centimes/g yield avg 6 centimes/g", () => {
    const s0: AvgState = { totalQtyMilli: 0n, avgCostMicro: 0n }

    // Receive 100 000 g at 5 centimes/g (5_000_000n costMicro)
    const s1 = addIncoming(s0, 100_000_000n, 5_000_000n)
    expect(s1.totalQtyMilli).toBe(100_000_000n)
    expect(s1.avgCostMicro).toBe(5_000_000n)

    // Receive 100 000 g at 7 centimes/g (7_000_000n costMicro)
    const s2 = addIncoming(s1, 100_000_000n, 7_000_000n)
    expect(s2.totalQtyMilli).toBe(200_000_000n)
    // Avg = (100_000 * 5 + 100_000 * 7) / 200_000 = 6 centimes/g
    expect(s2.avgCostMicro).toBe(6_000_000n)

    // WA issue 50 000 g -> value 300 000 centimes
    const issueVal = movementValue(50_000_000n, s2.avgCostMicro)
    expect(issueVal).toBe(300_000n)

    const s3 = removeOutgoing(s2, 50_000_000n)
    expect(s3.totalQtyMilli).toBe(150_000_000n)
    expect(s3.avgCostMicro).toBe(6_000_000n)
  })

  test("worked numbers: removeIncoming of the second receipt returns avg back to 5 centimes/g", () => {
    const s2: AvgState = {
      totalQtyMilli: 200_000_000n,
      avgCostMicro: 6_000_000n,
    }

    // Reversing the second receipt (100 000 g @ 7 centimes/g)
    const sReversed = removeIncoming(s2, 100_000_000n, 7_000_000n)
    expect(sReversed.totalQtyMilli).toBe(100_000_000n)
    expect(sReversed.avgCostMicro).toBe(5_000_000n)
  })

  test("removeIncoming keeps avg when Q - q <= 0", () => {
    const s: AvgState = {
      totalQtyMilli: 50_000_000n,
      avgCostMicro: 6_000_000n,
    }

    // Reversing 60 000 g leaves negative total and preserves avg
    const sReversed = removeIncoming(s, 60_000_000n, 7_000_000n)
    expect(sReversed.totalQtyMilli).toBe(-10_000_000n)
    expect(sReversed.avgCostMicro).toBe(6_000_000n)

    // Reversing exact total leaves 0 and preserves avg
    const sZero = removeIncoming(s, 50_000_000n, 6_000_000n)
    expect(sZero.totalQtyMilli).toBe(0n)
    expect(sZero.avgCostMicro).toBe(6_000_000n)
  })

  test("addIncoming when stock is <= 0 sets average cost directly", () => {
    const sNeg: AvgState = {
      totalQtyMilli: -10_000_000n,
      avgCostMicro: 4_000_000n,
    }
    const sUpdated = addIncoming(sNeg, 30_000_000n, 8_000_000n)
    expect(sUpdated.totalQtyMilli).toBe(20_000_000n)
    expect(sUpdated.avgCostMicro).toBe(8_000_000n)
  })

  test("removeOutgoing handles signed or positive quantities without changing average", () => {
    const s: AvgState = {
      totalQtyMilli: 100_000_000n,
      avgCostMicro: 5_000_000n,
    }
    expect(removeOutgoing(s, 20_000_000n)).toEqual({
      totalQtyMilli: 80_000_000n,
      avgCostMicro: 5_000_000n,
    })
    expect(removeOutgoing(s, -20_000_000n)).toEqual({
      totalQtyMilli: 80_000_000n,
      avgCostMicro: 5_000_000n,
    })
  })
})
