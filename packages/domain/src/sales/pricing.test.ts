import { describe, expect, test } from "vitest"
import { ValidationError } from "../errors.ts"
import {
  PricingPermissionError,
  ageInMonths,
  checkLinePrice,
  lookupListPrice,
  type PriceRow,
} from "./pricing.ts"

describe("pricing domain", () => {
  test("age in whole months", () => {
    expect(ageInMonths("2026-10-06", "2026-12-01")).toBe(1)
    expect(ageInMonths("2026-10-06", "2026-12-06")).toBe(2)
    expect(ageInMonths("2026-01-31", "2026-02-28")).toBe(0)
    expect(ageInMonths("2026-12-01", "2026-10-06")).toBe(0)
  })

  test("exact age row wins, null age is the fallback", () => {
    const rows: PriceRow[] = [
      {
        segment: "administration",
        speciesId: "pin-alep",
        ageMonths: null,
        unitPrice: 4_500n,
      },
      {
        segment: "administration",
        speciesId: "pin-alep",
        ageMonths: 2,
        unitPrice: 5_000n,
      },
    ]

    expect(
      lookupListPrice(rows, {
        segment: "administration",
        speciesId: "pin-alep",
        ageMonths: 2,
      }),
    ).toBe(5_000n)

    expect(
      lookupListPrice(rows, {
        segment: "administration",
        speciesId: "pin-alep",
        ageMonths: 1,
      }),
    ).toBe(4_500n)

    expect(
      lookupListPrice(rows, {
        segment: "contractor",
        speciesId: "pin-alep",
        ageMonths: 2,
      }),
    ).toBeNull()
  })

  test("list price is the default", () => {
    const result = checkLinePrice(
      {
        listPrice: 4_500n,
        unitPrice: null,
        priceNote: null,
        canManagePricing: false,
      },
      0,
    )

    expect(result).toEqual({
      unitPrice: 4_500n,
      priceNote: null,
    })
  })

  test("discount needs pricing.manage and a note", () => {
    // 4 000n without permission → PricingPermissionError
    expect(() =>
      checkLinePrice(
        {
          listPrice: 4_500n,
          unitPrice: 4_000n,
          priceNote: null,
          canManagePricing: false,
        },
        0,
      ),
    ).toThrowError(PricingPermissionError)

    // With permission no note → errors.sales.priceNoteRequired
    try {
      checkLinePrice(
        {
          listPrice: 4_500n,
          unitPrice: 4_000n,
          priceNote: "",
          canManagePricing: true,
        },
        0,
      )
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors["lines.0.priceNote"]).toBe(
        "errors.sales.priceNoteRequired",
      )
    }

    // With "remise quantité" → ok
    const accepted = checkLinePrice(
      {
        listPrice: 4_500n,
        unitPrice: 4_000n,
        priceNote: "remise quantité",
        canManagePricing: true,
      },
      0,
    )
    expect(accepted).toEqual({
      unitPrice: 4_000n,
      priceNote: "remise quantité",
    })
  })

  test("no list price needs pricing.manage", () => {
    // Without permission → errors.sales.noListPrice
    try {
      checkLinePrice(
        {
          listPrice: null,
          unitPrice: null,
          priceNote: null,
          canManagePricing: false,
        },
        0,
      )
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors["lines.0.unitPrice"]).toBe(
        "errors.sales.noListPrice",
      )
    }

    try {
      checkLinePrice(
        {
          listPrice: null,
          unitPrice: 3_000n,
          priceNote: null,
          canManagePricing: false,
        },
        0,
      )
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors["lines.0.unitPrice"]).toBe(
        "errors.sales.noListPrice",
      )
    }

    // With permission 3 000n accepted without note
    const accepted = checkLinePrice(
      {
        listPrice: null,
        unitPrice: 3_000n,
        priceNote: null,
        canManagePricing: true,
      },
      0,
    )
    expect(accepted).toEqual({
      unitPrice: 3_000n,
      priceNote: null,
    })
  })
})
