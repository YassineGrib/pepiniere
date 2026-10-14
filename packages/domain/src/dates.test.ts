import { describe, expect, test } from "vitest"

import { isValidIsoDate } from "./dates.ts"

describe("isValidIsoDate", () => {
  test("accepts valid calendar dates", () => {
    expect(isValidIsoDate("2026-10-14")).toBe(true)
    expect(isValidIsoDate("2026-01-01")).toBe(true)
    expect(isValidIsoDate("2026-12-31")).toBe(true)
    expect(isValidIsoDate("2024-02-29")).toBe(true) // Leap year
    expect(isValidIsoDate("2000-02-29")).toBe(true) // Leap century
  })

  test("rejects invalid calendar dates including 2026-02-30", () => {
    expect(isValidIsoDate("2026-02-30")).toBe(false)
    expect(isValidIsoDate("2026-02-29")).toBe(false) // Non-leap year
    expect(isValidIsoDate("2025-02-29")).toBe(false) // Non-leap year
    expect(isValidIsoDate("1900-02-29")).toBe(false) // Non-leap century
    expect(isValidIsoDate("2026-04-31")).toBe(false) // April has 30 days
    expect(isValidIsoDate("2026-06-31")).toBe(false) // June has 30 days
    expect(isValidIsoDate("2026-09-31")).toBe(false) // September has 30 days
    expect(isValidIsoDate("2026-11-31")).toBe(false) // November has 30 days
  })

  test("rejects out-of-range months and days", () => {
    expect(isValidIsoDate("2026-00-15")).toBe(false)
    expect(isValidIsoDate("2026-13-15")).toBe(false)
    expect(isValidIsoDate("2026-05-00")).toBe(false)
    expect(isValidIsoDate("2026-05-32")).toBe(false)
  })

  test("rejects malformed date strings", () => {
    expect(isValidIsoDate("")).toBe(false)
    expect(isValidIsoDate("not-a-date")).toBe(false)
    expect(isValidIsoDate("2026-5-1")).toBe(false)
    expect(isValidIsoDate("2026/05/01")).toBe(false)
    expect(isValidIsoDate("2026-05-01T00:00:00Z")).toBe(false)
    expect(isValidIsoDate("2026-05-01 00:00:00")).toBe(false)
  })
})
