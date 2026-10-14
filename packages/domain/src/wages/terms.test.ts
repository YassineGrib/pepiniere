import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import {
  normalizeEmployee,
  normalizeTerms,
  termsOn,
  type TermsLike,
} from "./terms.ts"

describe("terms & employees", () => {
  test("terms in force on the last day apply", () => {
    const history: TermsLike[] = [
      {
        payType: "monthly",
        monthlySalaryCentimes: 2_500_000n,
        effectiveFrom: "2026-09-01",
      },
      {
        payType: "monthly",
        monthlySalaryCentimes: 3_000_000n,
        effectiveFrom: "2026-10-15",
      },
    ]

    // On the 14th, the old terms still apply
    expect(termsOn(history, "2026-10-14")?.monthlySalaryCentimes).toBe(2_500_000n)

    // On the month's last day (2026-10-31), the raise on the 15th applies
    expect(termsOn(history, "2026-10-31")?.monthlySalaryCentimes).toBe(3_000_000n)

    // Worker switched to contract before the month's last day
    const historyWithContract: TermsLike[] = [
      ...history,
      {
        payType: "contract",
        monthlySalaryCentimes: null,
        effectiveFrom: "2026-10-25",
      },
    ]
    const lastDayTerms = termsOn(historyWithContract, "2026-10-31")
    expect(lastDayTerms?.payType).toBe("contract")
  })

  test("termsOn returns null when date is before all effective terms", () => {
    const history: TermsLike[] = [
      {
        payType: "monthly",
        monthlySalaryCentimes: 3_000_000n,
        effectiveFrom: "2026-10-01",
      },
    ]
    expect(termsOn(history, "2026-09-30")).toBeNull()
    expect(termsOn([], "2026-10-01")).toBeNull()
  })

  test("normalizeEmployee validates name, phone, notes and active", () => {
    const valid = normalizeEmployee({
      name: "  Mohamed Benali  ",
      phone: "+213 555 12 34 56",
      notes: "Chef d'équipe",
      active: true,
    })
    expect(valid).toEqual({
      name: "Mohamed Benali",
      phone: "+213 555 12 34 56",
      notes: "Chef d'équipe",
      active: true,
    })

    // Active defaults to true, optional fields normalize to null
    const minimal = normalizeEmployee({ name: "Kamel" })
    expect(minimal).toEqual({
      name: "Kamel",
      phone: null,
      notes: null,
      active: true,
    })

    // Missing name
    expect(() => normalizeEmployee({ name: "   " })).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ name: "errors.field.required" }),
      })
    )

    // Name too long (> 120)
    expect(() => normalizeEmployee({ name: "A".repeat(121) })).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ name: "errors.field.range" }),
      })
    )

    // Phone too long (> 40)
    expect(() => normalizeEmployee({ name: "Ali", phone: "1".repeat(41) })).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ phone: "errors.field.range" }),
      })
    )

    // Notes too long (> 500)
    expect(() => normalizeEmployee({ name: "Ali", notes: "N".repeat(501) })).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ notes: "errors.field.range" }),
      })
    )

    // Non-object input
    expect(() => normalizeEmployee(null)).toThrow(ValidationError)
  })

  test("normalizeTerms handles monthly with positive salary and enforces ISO date", () => {
    const term = normalizeTerms({
      payType: "monthly",
      monthlySalaryDzd: "30 000",
      effectiveFrom: "2026-10-01",
    })
    expect(term).toEqual({
      payType: "monthly",
      monthlySalaryCentimes: 3_000_000n,
      effectiveFrom: "2026-10-01",
    })

    // Also supports monthlySalary field name
    const term2 = normalizeTerms({
      payType: "monthly",
      monthlySalary: "25000.50",
      effectiveFrom: "2026-10-01",
    })
    expect(term2.monthlySalaryCentimes).toBe(2_500_050n)

    // Monthly requires salary
    expect(() =>
      normalizeTerms({
        payType: "monthly",
        effectiveFrom: "2026-10-01",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ monthlySalary: "errors.field.required" }),
      })
    )

    // Monthly rejects zero or negative salary
    expect(() =>
      normalizeTerms({
        payType: "monthly",
        monthlySalary: "0",
        effectiveFrom: "2026-10-01",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ monthlySalary: "errors.field.range" }),
      })
    )

    // Monthly rejects invalid money format
    expect(() =>
      normalizeTerms({
        payType: "monthly",
        monthlySalary: "abc",
        effectiveFrom: "2026-10-01",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ monthlySalary: "errors.field.money" }),
      })
    )
  })

  test("normalizeTerms forbids salary on contract and piece pay types", () => {
    const contract = normalizeTerms({
      payType: "contract",
      effectiveFrom: "2026-10-01",
    })
    expect(contract).toEqual({
      payType: "contract",
      monthlySalaryCentimes: null,
      effectiveFrom: "2026-10-01",
    })

    const piece = normalizeTerms({
      payType: "piece",
      effectiveFrom: "2026-10-01",
    })
    expect(piece).toEqual({
      payType: "piece",
      monthlySalaryCentimes: null,
      effectiveFrom: "2026-10-01",
    })

    // Contract with salary throws range error
    expect(() =>
      normalizeTerms({
        payType: "contract",
        monthlySalary: "30000",
        effectiveFrom: "2026-10-01",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ monthlySalary: "errors.field.range" }),
      })
    )

    // Piece with salary throws range error
    expect(() =>
      normalizeTerms({
        payType: "piece",
        monthlySalary: "30000",
        effectiveFrom: "2026-10-01",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ monthlySalary: "errors.field.range" }),
      })
    )
  })

  test("normalizeTerms validates payType and effectiveFrom date format", () => {
    expect(() =>
      normalizeTerms({
        payType: "hourly",
        effectiveFrom: "2026-10-01",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ payType: "errors.field.choice" }),
      })
    )

    expect(() =>
      normalizeTerms({
        payType: "monthly",
        monthlySalary: "30000",
        effectiveFrom: "invalid-date",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ effectiveFrom: "errors.field.date" }),
      })
    )

    expect(() =>
      normalizeTerms({
        payType: "monthly",
        monthlySalary: "30000",
        effectiveFrom: "2027-02-29", // Not a leap year
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ effectiveFrom: "errors.field.date" }),
      })
    )
  })
})
