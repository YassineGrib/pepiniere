import { describe, expect, test } from "vitest"

import { UnitMismatchError, convert, fromBase, toBase } from "./units.ts"

describe("units", () => {
  test("converts tons to kilograms", () => {
    expect(convert(2.5, "t", "kg")).toBe(2500)
  })

  test("stores kilograms as grams", () => {
    expect(toBase(2500, "kg")).toBe(2_500_000)
  })

  test("displays grams as tons", () => {
    expect(fromBase(2_500_000, "t")).toBe(2.5)
  })

  test("refuses conversion across dimensions", () => {
    expect(() => convert(1, "kg", "l")).toThrow(UnitMismatchError)
  })

  test("rounds to 3 decimals like numeric(14,3)", () => {
    expect(convert(0.1234567, "kg", "g")).toBe(123.457)
  })

  test("count units pass through", () => {
    expect(toBase(1000, "unit")).toBe(1000)
  })
})
