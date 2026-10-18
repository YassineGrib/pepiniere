import { describe, expect, test } from "vitest"

import { rateBp, weightedUnitCost } from "./rates.ts"

describe("rates", () => {
  test("rates in basis points", () => {
    expect(rateBp(5_400, 6_000)).toBe(9_000)
    expect(rateBp(5_200, 6_000)).toBe(8_667)
    expect(rateBp(800, 6_000)).toBe(1_333)
    expect(rateBp(12_535_200n, 17_550_000n)).toBe(7_143)
    expect(rateBp(1, 0)).toBeNull()
    expect(rateBp(0, 5)).toBe(0)
  })

  test("weighted unit cost ignores batches without healthy seedlings", () => {
    expect(
      weightedUnitCost([
        { total: 6_668_000n, healthy: 5_200 },
        { total: 1_500_000n, healthy: 0 },
      ]),
    ).toBe(1_282n)
    expect(weightedUnitCost([])).toBeNull()
    expect(
      weightedUnitCost([
        { total: 1_000n, healthy: 3 },
        { total: 2_000n, healthy: 3 },
      ]),
    ).toBe(500n)
  })
})
