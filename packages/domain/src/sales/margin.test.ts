import { describe, expect, test } from "vitest"
import { salesMargin } from "./margin.ts"

describe("sales margin domain", () => {
  test("AC-11 margin with two snapshots", () => {
    const dispatched = [
      { qty: 2_500, unitPrice: 4_500n, unitCost: 1_282n },
      { qty: 1_500, unitPrice: 4_500n, unitCost: 1_292n },
    ]
    const returned: Array<{ qty: number; unitPrice: bigint; unitCost: bigint }> = []

    const result = salesMargin({ dispatched, returned })

    // Revenue: 2 500 * 4 500 + 1 500 * 4 500 = 11 250 000 + 6 750 000 = 18 000 000n
    // Cost: 2 500 * 1 282 + 1 500 * 1 292 = 3 205 000 + 1 938 000 = 5 143 000n
    // Margin: 18 000 000 - 5 143 000 = 12 857 000n
    expect(result).toEqual({
      revenue: 18_000_000n,
      costOfSales: 5_143_000n,
      margin: 12_857_000n,
    })
  })

  test("returns lower revenue and cost at their snapshot", () => {
    const dispatched = [
      { qty: 2_500, unitPrice: 4_500n, unitCost: 1_282n },
      { qty: 1_500, unitPrice: 4_500n, unitCost: 1_292n },
    ]
    const returned = [{ qty: 100, unitPrice: 4_500n, unitCost: 1_282n }]

    const result = salesMargin({ dispatched, returned })

    // Revenue: 18 000 000 - 450 000 = 17 550 000n
    // Cost of sales: 5 143 000 - 128 200 = 5 014 800n
    // Margin: 17 550 000 - 5 014 800 = 12 535 200n
    expect(result).toEqual({
      revenue: 17_550_000n,
      costOfSales: 5_014_800n,
      margin: 12_535_200n,
    })
  })
})
