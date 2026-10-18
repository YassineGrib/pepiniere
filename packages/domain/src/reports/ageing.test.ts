import { describe, expect, test } from "vitest"

import { ageReceivables, ageingBucket, daysBetween } from "./ageing.ts"

describe("ageing", () => {
  test("ageing buckets", () => {
    // due 2026-12-01: today 2026-11-20 → d0_30; 2026-12-31 (30) → d0_30; 2027-01-01 (31) → d31_60;
    // 2027-01-30 (60) → d31_60; 2027-03-01 (90) → d61_90; 2027-03-02 (91) → d90_plus
    expect(ageingBucket("2026-12-01", "2026-11-20")).toBe("d0_30")
    expect(ageingBucket("2026-12-01", "2026-12-31")).toBe("d0_30")
    expect(ageingBucket("2026-12-01", "2027-01-01")).toBe("d31_60")
    expect(ageingBucket("2026-12-01", "2027-01-30")).toBe("d31_60")
    expect(ageingBucket("2026-12-01", "2027-03-01")).toBe("d61_90")
    expect(ageingBucket("2026-12-01", "2027-03-02")).toBe("d90_plus")
  })

  test("receivables per customer", () => {
    // C1 FAC-1 open 5 362 500n due 2026-12-01 + FAC-2 open 6 817 500n due 2027-01-10, today 2027-01-15 →
    // d31_60 5 362 500n, d0_30 6 817 500n, overdueCount 2; open 0n ignored
    const result = ageReceivables(
      [
        { customerId: "C1", dueDate: "2026-12-01", open: 5_362_500n },
        { customerId: "C1", dueDate: "2027-01-10", open: 6_817_500n },
        { customerId: "C1", dueDate: "2026-11-01", open: 0n },
      ],
      "2027-01-15",
    )

    expect(result.get("C1")).toEqual({
      d0_30: 6_817_500n,
      d31_60: 5_362_500n,
      d61_90: 0n,
      d90_plus: 0n,
      overdueCount: 2,
    })
  })

  test("days between", () => {
    expect(daysBetween("2026-12-01", "2027-01-15")).toBe(45)
    expect(daysBetween("2027-01-15", "2026-12-01")).toBe(-45)
  })
})
