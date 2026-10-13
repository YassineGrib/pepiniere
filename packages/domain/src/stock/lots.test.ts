import { describe, expect, test } from "vitest"

import { autoLotCode, planFifo, suggestLots, type LotBalance } from "./lots.ts"
import { movementValue } from "./scaled.ts"
import { validationErrorOf } from "./test-helpers.ts"

describe("autoLotCode", () => {
  test("generates AUTO-YYYYMMDD-n formatted lot codes", () => {
    const d = new Date("2026-10-13T10:00:00Z")
    expect(autoLotCode(d, 1)).toBe("AUTO-20261013-1")
    expect(autoLotCode(d, 42)).toBe("AUTO-20261013-42")
  })
})

describe("suggestLots", () => {
  test("suggestLots ordering: earliest expiry first, null expiry last, then oldest receivedAt, zero/negative on-hand excluded", () => {
    const lots: LotBalance[] = [
      {
        lotId: "zero-on-hand",
        receivedAt: new Date("2026-09-01"),
        expiryDate: "2026-11-01",
        onHandMilli: 0n,
        unitCostMicro: 5_000_000n,
      },
      {
        lotId: "negative-on-hand",
        receivedAt: new Date("2026-09-01"),
        expiryDate: "2026-11-01",
        onHandMilli: -10_000n,
        unitCostMicro: 5_000_000n,
      },
      {
        lotId: "null-expiry-newer",
        receivedAt: new Date("2026-09-15"),
        expiryDate: null,
        onHandMilli: 50_000_000n,
        unitCostMicro: 5_000_000n,
      },
      {
        lotId: "null-expiry-older",
        receivedAt: new Date("2026-09-10"),
        expiryDate: null,
        onHandMilli: 50_000_000n,
        unitCostMicro: 5_000_000n,
      },
      {
        lotId: "expiry-later",
        receivedAt: new Date("2026-09-01"),
        expiryDate: "2026-12-01",
        onHandMilli: 50_000_000n,
        unitCostMicro: 5_000_000n,
      },
      {
        lotId: "expiry-earliest",
        receivedAt: new Date("2026-09-05"),
        expiryDate: "2026-10-20",
        onHandMilli: 50_000_000n,
        unitCostMicro: 5_000_000n,
      },
    ]

    const suggested = suggestLots(lots)

    // Expected order:
    // 1. expiry-earliest (2026-10-20)
    // 2. expiry-later (2026-12-01)
    // 3. null-expiry-older (received 2026-09-10)
    // 4. null-expiry-newer (received 2026-09-15)
    // zero/negative excluded
    expect(suggested.map((l) => l.lotId)).toEqual([
      "expiry-earliest",
      "expiry-later",
      "null-expiry-older",
      "null-expiry-newer",
    ])
  })
})

describe("planFifo", () => {
  const lot1: LotBalance = {
    lotId: "lot-1",
    receivedAt: new Date("2026-10-01T08:00:00Z"),
    expiryDate: null,
    onHandMilli: 100_000_000n, // 100 000 g
    unitCostMicro: 5_000_000n, // 5 centimes/g
  }

  const lot2: LotBalance = {
    lotId: "lot-2",
    receivedAt: new Date("2026-10-02T08:00:00Z"),
    expiryDate: null,
    onHandMilli: 100_000_000n, // 100 000 g
    unitCostMicro: 7_000_000n, // 7 centimes/g
  }

  const lotZero: LotBalance = {
    lotId: "lot-zero",
    receivedAt: new Date("2026-09-01T08:00:00Z"),
    expiryDate: null,
    onHandMilli: 0n,
    unitCostMicro: 4_000_000n,
  }

  test("worked numbers: FIFO issue 150 000 g → [lot1 100 000 g @ 5, lot2 50 000 g @ 7], total value 850 000 centimes", () => {
    const allocations = planFifo([lot2, lotZero, lot1], 150_000_000n)

    expect(allocations).toEqual([
      {
        lotId: "lot-1",
        qtyMilli: 100_000_000n,
        costMicro: 5_000_000n,
      },
      {
        lotId: "lot-2",
        qtyMilli: 50_000_000n,
        costMicro: 7_000_000n,
      },
    ])

    // Total value = 100 000 g @ 5 centimes + 50 000 g @ 7 centimes = 500 000 + 350 000 = 850 000 centimes
    const totalValue = allocations.reduce(
      (sum, alloc) => sum + movementValue(alloc.qtyMilli, alloc.costMicro),
      0n
    )
    expect(totalValue).toBe(850_000n)
  })

  test("worked numbers: FIFO short → ValidationError { qty: 'errors.stock.insufficient' } with available 200 000 g", () => {
    // Requesting 250 000 g when only 200 000 g is available
    const err = validationErrorOf(() => planFifo([lot1, lot2], 250_000_000n))
    expect(err.fieldErrors).toEqual({ qty: "errors.stock.insufficient" })
    // 200_000_000 milli formatted to scale 3 is 200000.000
    expect(err.params?.available).toBe("200000.000")
  })

  test("planFifo ignores lots with on hand <= 0", () => {
    const negativeLot: LotBalance = {
      lotId: "lot-neg",
      receivedAt: new Date("2026-08-01"),
      expiryDate: null,
      onHandMilli: -50_000_000n,
      unitCostMicro: 3_000_000n,
    }
    const allocations = planFifo([lotZero, negativeLot, lot1], 50_000_000n)
    expect(allocations).toEqual([
      {
        lotId: "lot-1",
        qtyMilli: 50_000_000n,
        costMicro: 5_000_000n,
      },
    ])
  })

  test("planFifo returns empty array when requested qty <= 0", () => {
    expect(planFifo([lot1], 0n)).toEqual([])
    expect(planFifo([lot1], -100n)).toEqual([])
  })
})
