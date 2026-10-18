import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import {
  daysInclusive,
  monthsInPeriod,
  normalizeReportFilter,
  periodPreset,
} from "./filters.ts"

describe("filters", () => {
  test("default period is the current month to date", () => {
    const filter = normalizeReportFilter({}, "2026-12-20")
    expect(filter).toEqual({
      from: "2026-12-01",
      to: "2026-12-20",
      speciesId: null,
      batchId: null,
      customerId: null,
      employeeId: null,
      materialId: null,
      supplierId: null,
    })

    const nullFilter = normalizeReportFilter(null, "2026-12-20")
    expect(nullFilter).toEqual({
      from: "2026-12-01",
      to: "2026-12-20",
      speciesId: null,
      batchId: null,
      customerId: null,
      employeeId: null,
      materialId: null,
      supplierId: null,
    })
  })

  test("a full year is accepted", () => {
    const filter = normalizeReportFilter(
      { from: "2026-01-01", to: "2026-12-31" },
      "2026-12-20",
    )
    expect(filter.from).toBe("2026-01-01")
    expect(filter.to).toBe("2026-12-31")
    expect(daysInclusive(filter.from, filter.to)).toBe(365)
  })

  test("periods over 366 days are refused", () => {
    try {
      normalizeReportFilter(
        { from: "2025-12-01", to: "2026-12-31" },
        "2026-12-20",
      )
      expect.fail("should have thrown")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const valErr = err as ValidationError
      expect(valErr.fieldErrors.to).toBe("errors.reports.periodTooLong")
      expect(valErr.params).toEqual({ max: 366 })
    }
  })

  test("from after to is refused", () => {
    try {
      normalizeReportFilter(
        { from: "2026-12-21", to: "2026-12-20" },
        "2026-12-20",
      )
      expect.fail("should have thrown")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const valErr = err as ValidationError
      expect(valErr.fieldErrors.to).toBe("errors.field.range")
    }
  })

  test("bad dates and ids are refused", () => {
    expect(() =>
      normalizeReportFilter({ from: "2026-02-30" }, "2026-12-20"),
    ).toThrow(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ from: "errors.field.date" }),
      }),
    )

    expect(() =>
      normalizeReportFilter({ speciesId: "abc" }, "2026-12-20"),
    ).toThrow(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ speciesId: "errors.field.reference" }),
      }),
    )

    const filter = normalizeReportFilter(
      {
        speciesId: "",
        batchId: null,
        customerId: "   ",
        employeeId: null,
        materialId: "",
        supplierId: null,
      },
      "2026-12-20",
    )
    expect(filter.speciesId).toBeNull()
    expect(filter.batchId).toBeNull()
    expect(filter.customerId).toBeNull()
    expect(filter.employeeId).toBeNull()
    expect(filter.materialId).toBeNull()
    expect(filter.supplierId).toBeNull()
  })

  test("presets", () => {
    expect(periodPreset("this_month", "2026-12-20")).toEqual({
      from: "2026-12-01",
      to: "2026-12-20",
    })
    expect(periodPreset("last_month", "2026-12-20")).toEqual({
      from: "2026-11-01",
      to: "2026-11-30",
    })
    expect(periodPreset("this_year", "2026-12-20")).toEqual({
      from: "2026-01-01",
      to: "2026-12-20",
    })
    expect(periodPreset("last_12_months", "2026-12-20")).toEqual({
      from: "2025-12-21",
      to: "2026-12-20",
    })
    expect(periodPreset("last_month", "2026-03-31")).toEqual({
      from: "2026-02-01",
      to: "2026-02-28",
    })
  })

  test("months in period", () => {
    expect(monthsInPeriod("2026-11-15", "2027-01-03")).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
    ])
  })
})
