import { describe, expect, test } from "vitest"

import {
  AmbiguousNumberError,
  COST_SCALE,
  costMicroToEntryPrice,
  entryPriceToCostMicro,
  entryQtyToMilli,
  formatScaled,
  movementValue,
  parseScaled,
  parseUserQuantity,
  QTY_SCALE,
  roundHalfAwayFromZero,
} from "./scaled.ts"
import { fieldErrorsOf } from "./test-helpers.ts"

describe("scaled math and constants", () => {
  test("constants have expected scale values", () => {
    expect(QTY_SCALE).toBe(3)
    expect(COST_SCALE).toBe(6)
  })

  test("roundHalfAwayFromZero rounds properly for positive and negative numbers", () => {
    // 15 / 10 = 1.5 -> 2
    expect(roundHalfAwayFromZero(15n, 10n)).toBe(2n)
    // -15 / 10 = -1.5 -> -2
    expect(roundHalfAwayFromZero(-15n, 10n)).toBe(-2n)
    // 14 / 10 = 1.4 -> 1
    expect(roundHalfAwayFromZero(14n, 10n)).toBe(1n)
    // -14 / 10 = -1.4 -> -1
    expect(roundHalfAwayFromZero(-14n, 10n)).toBe(-1n)
    // 0 / 10 = 0
    expect(roundHalfAwayFromZero(0n, 10n)).toBe(0n)
    expect(() => roundHalfAwayFromZero(1n, 0n)).toThrow(RangeError)
  })

  test("parseScaled parses strings with dots or French commas and handles sign", () => {
    expect(parseScaled("1.5", 3)).toBe(1500n)
    expect(parseScaled("1,5", 3)).toBe(1500n)
    expect(parseScaled("-1,500", 3)).toBe(-1500n)
    expect(parseScaled("0", 3)).toBe(0n)
    expect(parseScaled("0,500000", 6)).toBe(500000n)
    expect(parseScaled("40000.000", 3)).toBe(40_000_000n)
    expect(() => parseScaled("1.2345", 3)).toThrow(RangeError)
    expect(() => parseScaled("abc", 3)).toThrow(RangeError)
  })

  test("parseScaled rejects ambiguous numbers containing both dot and comma", () => {
    expect(() => parseScaled("1.500,5", 3)).toThrow(RangeError)
    expect(() => parseScaled("1,500.5", 3)).toThrow(RangeError)
  })

  test("parseScaled accepts spaces including NBSP and narrow NBSP as thousands separators", () => {
    expect(parseScaled("1 500,5", 1)).toBe(15005n)
    expect(parseScaled("1\u00A0500,5", 1)).toBe(15005n)
    expect(parseScaled("1\u202F500,5", 1)).toBe(15005n)
    expect(parseScaled("1,5", 1)).toBe(15n)
    expect(parseScaled("1.5", 1)).toBe(15n)
  })

  test("formatScaled formats bigints to exact decimal strings", () => {
    expect(formatScaled(1500n, 3)).toBe("1.500")
    expect(formatScaled(-1500n, 3)).toBe("-1.500")
    expect(formatScaled(0n, 3)).toBe("0.000")
    expect(formatScaled(-500n, 3)).toBe("-0.500")
    expect(formatScaled(500000n, 6)).toBe("0.500000")
    expect(formatScaled(42n, 0)).toBe("42")
    expect(formatScaled(-42n, 0)).toBe("-42")
  })
})

describe("parseUserQuantity", () => {
  test("rejects ambiguous quantities where only separator is a single dot followed by 3 digits", () => {
    expect(() => parseUserQuantity("1.500", 3)).toThrow(AmbiguousNumberError)
    expect(() => parseUserQuantity("-1.500", 3)).toThrow(AmbiguousNumberError)
    expect(() => parseUserQuantity("+1.500", 3)).toThrow(AmbiguousNumberError)
    expect(() => parseUserQuantity(" 1.500 ", 3)).toThrow(AmbiguousNumberError)
    expect(() => parseUserQuantity("40000.000", 3)).toThrow(AmbiguousNumberError)
    expect(() => parseUserQuantity("0.500", 3)).toThrow(AmbiguousNumberError)
  })

  test("AmbiguousNumberError inherits from RangeError", () => {
    expect(new AmbiguousNumberError()).toBeInstanceOf(RangeError)
  })

  test("accepts unambiguous quantities (comma, spaces, other decimals count, integers)", () => {
    expect(parseUserQuantity("1,500", 3)).toBe(1500n)
    expect(parseUserQuantity("1.5", 3)).toBe(1500n)
    expect(parseUserQuantity("1.50", 3)).toBe(1500n)
    expect(parseUserQuantity("1500", 3)).toBe(1500000n)
    expect(parseUserQuantity("1 500", 3)).toBe(1500000n)
  })

  test("rejects decimals > scale and invalid format with RangeError", () => {
    expect(() => parseUserQuantity("1.5000", 3)).toThrow(RangeError)
    expect(() => parseUserQuantity("1.5000", 3)).not.toThrow(AmbiguousNumberError)
    expect(() => parseUserQuantity("1.500,5", 3)).toThrow(RangeError)
    expect(() => parseUserQuantity("abc", 3)).toThrow(RangeError)
  })
})

describe("movementValue", () => {
  test("WA issue 50 000 g @ 6 centimes/g → value 300 000 centimes", () => {
    // 50 000 g in milli = 50_000_000n
    // 6 centimes/g in micro = 6_000_000n
    expect(movementValue(50_000_000n, 6_000_000n)).toBe(300_000n)
  })

  test("movementValue rounds half away from zero, including negative quantities", () => {
    // Negative quantity for issue movement: -50 000 g @ 6 centimes/g -> -300 000 centimes
    expect(movementValue(-50_000_000n, 6_000_000n)).toBe(-300_000n)

    // Exact half boundary: 1 milli-unit * 500_000_000 micro = 500_000_000 / 10^9 = 0.5 -> 1
    expect(movementValue(1n, 500_000_000n)).toBe(1n)
    expect(movementValue(-1n, 500_000_000n)).toBe(-1n)

    // Just below half boundary: 0.499999999 -> 0
    expect(movementValue(1n, 499_999_999n)).toBe(0n)
    expect(movementValue(-1n, 499_999_999n)).toBe(0n)
  })
})

describe("entryQtyToMilli", () => {
  test('entryQtyToMilli("1,5", "t", "g") → 1_500_000_000n', () => {
    expect(entryQtyToMilli("1,5", "t", "g")).toBe(1_500_000_000n)
  })

  test('entryQtyToMilli("2", "l", "g") → errors.stock.unitMismatch', () => {
    const errors = fieldErrorsOf(() => entryQtyToMilli("2", "l", "g"))
    expect(errors.qty).toBe("errors.stock.unitMismatch")
  })

  test('entryQtyToMilli("0,0001", "kg", "g") → errors.field.decimals', () => {
    const errors = fieldErrorsOf(() => entryQtyToMilli("0,0001", "kg", "g"))
    expect(errors.qty).toBe("errors.field.decimals")
  })

  test("supports signed quantities and standard units", () => {
    expect(entryQtyToMilli("-2,5", "kg", "g")).toBe(-2_500_000n)
    expect(entryQtyToMilli("100", "g", "g")).toBe(100_000n)
    expect(entryQtyToMilli("1", "unit", "unit")).toBe(1_000n)
  })

  test("rejects invalid number or blank input", () => {
    expect(fieldErrorsOf(() => entryQtyToMilli("", "g", "g"))).toEqual({
      qty: "errors.field.required",
    })
    expect(fieldErrorsOf(() => entryQtyToMilli("abc", "g", "g"))).toEqual({
      qty: "errors.field.number",
    })
  })

  test("entryQtyToMilli rejects ambiguous input containing both dot and comma", () => {
    expect(fieldErrorsOf(() => entryQtyToMilli("1.500,5", "unit", "unit"))).toEqual({
      qty: "errors.field.number",
    })
    expect(fieldErrorsOf(() => entryQtyToMilli("1,500.5", "unit", "unit"))).toEqual({
      qty: "errors.field.number",
    })
  })

  test("entryQtyToMilli accepts spaces (normal, NBSP, narrow NBSP) and dot/comma decimals", () => {
    expect(entryQtyToMilli("1 500,5", "unit", "unit")).toBe(1_500_500n)
    expect(entryQtyToMilli("1\u00A0500,5", "unit", "unit")).toBe(1_500_500n)
    expect(entryQtyToMilli("1\u202F500,5", "unit", "unit")).toBe(1_500_500n)
    expect(entryQtyToMilli("1,5", "unit", "unit")).toBe(1_500n)
    expect(entryQtyToMilli("1.5", "unit", "unit")).toBe(1_500n)
  })

  test("entryQtyToMilli rejects ambiguous number format with single dot and 3 decimals", () => {
    expect(fieldErrorsOf(() => entryQtyToMilli("1.500", "kg", "g"))).toEqual({
      qty: "errors.field.ambiguousNumber",
    })
    expect(fieldErrorsOf(() => entryQtyToMilli("-1.500", "kg", "g"))).toEqual({
      qty: "errors.field.ambiguousNumber",
    })
  })

  test('entryQtyToMilli("1,500", "kg", "g") → 1 500 000 milli', () => {
    expect(entryQtyToMilli("1,500", "kg", "g")).toBe(1_500_000n)
  })

  test('entryQtyToMilli("1.5", "kg", "g") → 1 500 000 milli', () => {
    expect(entryQtyToMilli("1.5", "kg", "g")).toBe(1_500_000n)
  })
})

describe("entryPriceToCostMicro and costMicroToEntryPrice", () => {
  test('entryPriceToCostMicro("5000", "t", "g") → 500_000n (0,5 centime per g)', () => {
    expect(entryPriceToCostMicro("5000", "t", "g")).toBe(500_000n)
  })

  test("costMicroToEntryPrice converts back to entry price in centimes", () => {
    // 500_000n costMicro/g on 1 t (1_000_000 g) -> 500_000 centimes (= 5 000 DZD)
    expect(costMicroToEntryPrice(500_000n, "t")).toBe(500_000n)
    // On 1 kg (1_000 g) -> 500 centimes (= 5 DZD)
    expect(costMicroToEntryPrice(500_000n, "kg")).toBe(500n)
  })

  test("cross dimension price conversion throws unitMismatch", () => {
    const errors = fieldErrorsOf(() => entryPriceToCostMicro("500", "l", "g"))
    expect(errors.unitPrice).toBe("errors.stock.unitMismatch")
  })

  test("rejects negative or invalid price", () => {
    expect(fieldErrorsOf(() => entryPriceToCostMicro("-10", "kg", "g"))).toEqual({
      unitPrice: "errors.field.money",
    })
    expect(fieldErrorsOf(() => entryPriceToCostMicro("invalid", "kg", "g"))).toEqual({
      unitPrice: "errors.field.money",
    })
  })

  test("entryPriceToCostMicro rejects ambiguous input containing both dot and comma", () => {
    expect(fieldErrorsOf(() => entryPriceToCostMicro("1.500,5", "unit", "unit"))).toEqual({
      unitPrice: "errors.field.number",
    })
    expect(fieldErrorsOf(() => entryPriceToCostMicro("1,500.5", "unit", "unit"))).toEqual({
      unitPrice: "errors.field.number",
    })
  })

  test("entryPriceToCostMicro accepts spaces (normal, NBSP, narrow NBSP) and dot/comma decimals", () => {
    // 1500.5 DZD = 150050 centimes * 1_000_000 costMicro
    expect(entryPriceToCostMicro("1 500,5", "unit", "unit")).toBe(150_050_000_000n)
    expect(entryPriceToCostMicro("1\u00A0500,5", "unit", "unit")).toBe(150_050_000_000n)
    expect(entryPriceToCostMicro("1\u202F500,5", "unit", "unit")).toBe(150_050_000_000n)
    expect(entryPriceToCostMicro("1,5", "unit", "unit")).toBe(150_000_000n)
    expect(entryPriceToCostMicro("1.5", "unit", "unit")).toBe(150_000_000n)
  })
})
