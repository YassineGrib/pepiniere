import { describe, expect, test } from "vitest"

import { formatDZD, parseDZD } from "./money.ts"

describe("money", () => {
  test("parses a French decimal comma", () => {
    expect(parseDZD("12,50")).toBe(1250n)
  })

  test("parses thousands separators", () => {
    expect(parseDZD("1 234,56")).toBe(123456n)
  })

  test("parses whole dinars and dot decimals", () => {
    expect(parseDZD("12")).toBe(1200n)
    expect(parseDZD("12.5")).toBe(1250n)
  })

  test("has no float drift", () => {
    expect(parseDZD("0.1") + parseDZD("0.2")).toBe(30n)
  })

  test("rejects negatives and more than 2 decimals", () => {
    expect(() => parseDZD("-1")).toThrow(RangeError)
    expect(() => parseDZD("1.234")).toThrow(RangeError)
    expect(() => parseDZD("abc")).toThrow(RangeError)
  })

  test("formats centimes as DZD", () => {
    const text = formatDZD(123456n, "fr-DZ")
    expect(text).toMatch(/1\s?234,56/)
    expect(text).toMatch(/DZD|DA|د\.ج/)
  })
})
