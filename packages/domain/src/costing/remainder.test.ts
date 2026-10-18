import { describe, expect, test } from "vitest"

import { largestRemainder, splitByShares } from "./remainder.ts"

describe("largestRemainder", () => {
  test("largest remainder keeps the centimes", () => {
    // Case 1: 1 210 000 over weights [6 000, 4 000, 2 000] → [605 000, 403 333, 201 667]
    expect(largestRemainder(1_210_000n, [6_000n, 4_000n, 2_000n])).toEqual([
      605_000n,
      403_333n,
      201_667n,
    ])

    // Case 2: over [180 000, 60 000, 20 000] → [837 692, 279 231, 93 077]
    expect(largestRemainder(1_210_000n, [180_000n, 60_000n, 20_000n])).toEqual([
      837_692n,
      279_231n,
      93_077n,
    ])

    // Case 3: 10 000 over shares [333 334, 333 333, 333 333] → [3 334, 3 333, 3 333]
    expect(splitByShares(10_000n, [333_334n, 333_333n, 333_333n])).toEqual([
      3_334n,
      3_333n,
      3_333n,
    ])
  })

  test("single weight takes everything", () => {
    expect(largestRemainder(500n, [7n])).toEqual([500n])
  })

  test("zero weight gets nothing", () => {
    expect(largestRemainder(100n, [1n, 0n, 1n])).toEqual([50n, 0n, 50n])
  })

  test("ties go to the earlier index", () => {
    expect(largestRemainder(2n, [1n, 1n, 1n])).toEqual([1n, 1n, 0n])
  })

  test("invalid weights throw", () => {
    // empty weights
    expect(() => largestRemainder(100n, [])).toThrow(RangeError)
    // any weight < 0
    expect(() => largestRemainder(100n, [1n, -1n])).toThrow(RangeError)
    // sum weights = 0
    expect(() => largestRemainder(100n, [0n, 0n])).toThrow(RangeError)
    // total < 0
    expect(() => largestRemainder(-100n, [1n, 1n])).toThrow(RangeError)
  })
})
