import { describe, expect, test } from "vitest"

import { countAdjustments, type CountLineInput } from "./counts.ts"

describe("countAdjustments", () => {
  test("countAdjustments skips null counted and zero deltas", () => {
    const lines: CountLineInput[] = [
      {
        key: "line-uncounted",
        systemMilli: 100_000n,
        countedMilli: null,
      },
      {
        key: "line-equal",
        systemMilli: 50_000n,
        countedMilli: 50_000n,
      },
      {
        key: "line-surplus",
        systemMilli: 80_000n,
        countedMilli: 100_000n,
      },
      {
        key: "line-deficit",
        systemMilli: 120_000n,
        countedMilli: 90_000n,
      },
    ]

    const adjustments = countAdjustments(lines)

    expect(adjustments).toEqual([
      {
        key: "line-surplus",
        deltaMilli: 20_000n, // 100_000 - 80_000
      },
      {
        key: "line-deficit",
        deltaMilli: -30_000n, // 90_000 - 120_000
      },
    ])
  })

  test("returns empty array when lines are empty or all matching", () => {
    expect(countAdjustments([])).toEqual([])
    expect(
      countAdjustments([
        { key: "l1", systemMilli: 10n, countedMilli: 10n },
        { key: "l2", systemMilli: 0n, countedMilli: null },
      ])
    ).toEqual([])
  })
})
