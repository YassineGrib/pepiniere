import { describe, expect, test } from "vitest"

import {
  absentHalfDaysFrom,
  divisorFor,
  monthBounds,
  monthlySalary,
  settlement,
} from "./monthly.ts"

describe("monthly wages", () => {
  test("monthly salary from absences and advances", () => {
    // 30 000 DZD (3 000 000 centimes), 2 days absent (4 half-days), divisor 30
    const gross = monthlySalary(3_000_000n, 4, 30)
    expect(gross).toBe(2_800_000n)

    // Advances 2 000 DZD + 3 000 DZD = 5 000 DZD (500 000 centimes)
    const advances = 500_000n
    const net = settlement(gross, advances)
    expect(net).toBe(2_300_000n)

    // A half-day absent (1 half-day) → 29 500 DZD (2 950 000 centimes)
    const halfDaySalary = monthlySalary(3_000_000n, 1, 30)
    expect(halfDaySalary).toBe(2_950_000n)
  })

  test("calendar divisor uses the month length", () => {
    // February 2027 calendar divisor 28: 28 000 DZD (2 800 000 centimes), 1 day absent (2 half-days) → 27 000 DZD
    const divisor = divisorFor("calendar_days", "2027-02")
    expect(divisor).toBe(28)

    const gross = monthlySalary(2_800_000n, 2, divisor)
    expect(gross).toBe(2_700_000n)
  })

  test("divisorFor calculates fixed and calendar divisors correctly", () => {
    expect(divisorFor("fixed_30", "2026-10")).toBe(30)
    expect(divisorFor("fixed_30", "2027-02")).toBe(30)
    expect(divisorFor("calendar_days", "2027-02")).toBe(28)
    expect(divisorFor("calendar_days", "2028-02")).toBe(29)
    expect(divisorFor("calendar_days", "2026-10")).toBe(31)

    expect(() => divisorFor("calendar_days", "invalid")).toThrow(RangeError)
    expect(() => divisorFor("calendar_days", "2026-13")).toThrow(RangeError)
  })

  test("absences beyond the month clamp to 0 and never go negative", () => {
    expect(monthlySalary(3_000_000n, 60, 30)).toBe(0n)
    expect(monthlySalary(3_000_000n, 100, 30)).toBe(0n)
    expect(monthlySalary(3_000_000n, 0, 30)).toBe(3_000_000n)
  })

  test("validates monthlySalary arguments", () => {
    expect(() => monthlySalary(3_000_000n, 0, 0)).toThrow(RangeError)
    expect(() => monthlySalary(3_000_000n, 0, -1)).toThrow(RangeError)
    expect(() => monthlySalary(-100n, 0, 30)).toThrow(RangeError)
    expect(() => monthlySalary(3_000_000n, -1, 30)).toThrow(RangeError)
  })

  test("absentHalfDaysFrom counts attendance statuses", () => {
    const attendance = [
      { date: "2026-10-01", status: "present" },
      { date: "2026-10-02", status: "absent" },
      { date: "2026-10-03", status: "half_absent" },
      { date: "2026-10-04", status: "present" },
      { date: "2026-10-05", status: "absent" },
    ]
    // 0 + 2 + 1 + 0 + 2 = 5
    expect(absentHalfDaysFrom(attendance)).toBe(5)
    expect(absentHalfDaysFrom([])).toBe(0)
  })

  test("monthBounds calculates correct start and end dates", () => {
    expect(monthBounds("2027-02")).toEqual({ from: "2027-02-01", to: "2027-02-28" })
    expect(monthBounds("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" })
    expect(monthBounds("2026-10")).toEqual({ from: "2026-10-01", to: "2026-10-31" })
    expect(() => monthBounds("invalid")).toThrow(RangeError)
  })

  test("settlement allows negative net when advances exceed gross", () => {
    expect(settlement(2_000_000n, 2_500_000n)).toBe(-500_000n)
    expect(settlement(2_000_000n, 2_000_000n)).toBe(0n)
    expect(settlement(2_000_000n, 1_000_000n)).toBe(1_000_000n)
  })
})
