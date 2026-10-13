import { describe, expect, test } from "vitest"

import { allocateTransport } from "./transport.ts"

describe("allocateTransport", () => {
  test("worked numbers test from plan: 2 t @ 5 000 DZD/t and 0,5 t @ 8 000 DZD/t with 1 000 DZD transport", () => {
    // 2 t = 2 000 000 g = 2 000 000 000 milli
    // 2 t @ 5 000 DZD/t = 10 000 DZD = 1 000 000 centimes
    // 0,5 t = 500 000 g = 500 000 000 milli
    // 0,5 t @ 8 000 DZD/t = 4 000 DZD = 400 000 centimes
    // Transport 1 000 DZD = 100 000 centimes
    const items = [
      { qtyMilli: 2_000_000_000n, valueCentimes: 1_000_000n },
      { qtyMilli: 500_000_000n, valueCentimes: 400_000n },
    ]
    const transport = 100_000n

    // Unrounded shares: 100 000 * 10/14 = 71 428.571... and 100 000 * 4/14 = 28 571.428...
    // Largest remainder parts: 71 429 and 28 571 centimes (sum = 100 000)
    // Extra cost micro:
    // Item 0: round(71 429 * 10^9 / 2 000 000 000) = round(35 714.5) = 35 715
    // Item 1: round(28 571 * 10^9 / 500 000 000) = 57 142
    const extra = allocateTransport(items, transport)
    expect(extra).toEqual([35_715n, 57_142n])
  })

  test("single item test from plan: 2 t @ 5 000 DZD/t + 1 000 DZD transport", () => {
    const items = [{ qtyMilli: 2_000_000_000n, valueCentimes: 1_000_000n }]
    const transport = 100_000n // 1 000 DZD in centimes

    // Part is full 100 000 centimes
    // Extra cost: 100 000 * 10^9 / 2 000 000 000 = 50 000 micro (0,05 centime/g = 50 DZD/t)
    // Base cost: 500 000 micro -> Base + Extra = 550 000 micro
    const extra = allocateTransport(items, transport)
    expect(extra).toEqual([50_000n])
  })

  test("returns all 0n when transport is 0", () => {
    const items = [
      { qtyMilli: 1_000_000n, valueCentimes: 50_000n },
      { qtyMilli: 2_000_000n, valueCentimes: 100_000n },
    ]
    expect(allocateTransport(items, 0n)).toEqual([0n, 0n])
  })

  test("returns empty array for empty items", () => {
    expect(allocateTransport([], 100_000n)).toEqual([])
  })

  test("splits transport by qtyMilli when all item values are zero", () => {
    // Both items are zero price: split 1:3 by quantity
    const items = [
      { qtyMilli: 1_000_000n, valueCentimes: 0n },
      { qtyMilli: 3_000_000n, valueCentimes: 0n },
    ]
    const transport = 100n // 100 centimes

    // Part 0 = 25 centimes; Part 1 = 75 centimes
    // Extra item 0: 25 * 10^9 / 1 000 000 = 25_000 micro
    // Extra item 1: 75 * 10^9 / 3 000 000 = 25_000 micro
    const extra = allocateTransport(items, transport)
    expect(extra).toEqual([25_000n, 25_000n])
  })

  test("breaks remainder ties by preferring lower index", () => {
    // Two items with identical values (500n each), transport 1 centime
    // Quotient = 0 for both, remainder = 500 for both.
    // Lower index (0) receives the extra 1 centime.
    const items = [
      { qtyMilli: 1_000_000_000n, valueCentimes: 500n },
      { qtyMilli: 1_000_000_000n, valueCentimes: 500n },
    ]
    const transport = 1n

    // Item 0 part = 1n -> round(1 * 10^9 / 10^9) = 1n
    // Item 1 part = 0n -> 0n
    const extra = allocateTransport(items, transport)
    expect(extra).toEqual([1n, 0n])
  })

  test("throws RangeError if transport is negative", () => {
    const items = [{ qtyMilli: 1_000_000n, valueCentimes: 10_000n }]
    expect(() => allocateTransport(items, -100n)).toThrow(RangeError)
  })
})
