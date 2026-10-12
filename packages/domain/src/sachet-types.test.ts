import { describe, expect, test } from "vitest"

import { ConflictError, ValidationError } from "./errors.ts"
import { normalizeSachetType } from "./sachet-types.ts"

function fieldErrorsOf(input: unknown) {
  try {
    normalizeSachetType(input)
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected a ValidationError")
}

const base = { code: "S-01", name: "Petit", reusable: false }

describe("normalizeSachetType", () => {
  test("parses French decimals and blanks", () => {
    expect(
      normalizeSachetType({
        code: " s-01 ",
        name: " Petit ",
        fillWeightKg: "1,2",
        unitPriceDzd: "3,50",
        lengthCm: "",
        widthCm: "10",
        thicknessMicron: "80",
        emptyWeightG: "",
        drainHoles: 6,
        reusable: false,
      })
    ).toEqual({
      code: "S-01",
      name: "Petit",
      lengthCm: null,
      widthCm: 10,
      thicknessMicron: 80,
      fillWeightG: 1200,
      emptyWeightG: null,
      drainHoles: 6,
      reusable: false,
      unitPrice: 350n,
    })
  })

  test("requires a name and a code", () => {
    expect(fieldErrorsOf({ ...base, name: "  " })).toMatchObject({ name: "errors.field.required" })
    expect(fieldErrorsOf({ ...base, code: "" })).toMatchObject({ code: "errors.field.required" })
  })

  test("rejects out-of-range lengths", () => {
    expect(fieldErrorsOf({ ...base, lengthCm: 5000 })).toMatchObject({ lengthCm: "errors.field.range" })
  })

  test("integer fields reject decimals", () => {
    expect(fieldErrorsOf({ ...base, thicknessMicron: "80.5" })).toMatchObject({
      thicknessMicron: "errors.field.number",
    })
  })

  test("rejects malformed prices", () => {
    expect(fieldErrorsOf({ ...base, unitPriceDzd: "abc" })).toMatchObject({ unitPriceDzd: "errors.field.money" })
  })

  test("rejects non-numeric weights", () => {
    expect(fieldErrorsOf({ ...base, fillWeightKg: "un kilo" })).toMatchObject({ fillWeightKg: "errors.field.number" })
  })
})

describe("errors", () => {
  test("domain errors carry an i18n key", () => {
    expect(new ConflictError("errors.sachetType.duplicateCode").key).toBe("errors.sachetType.duplicateCode")
    expect(new ValidationError({ a: "errors.field.required" }).key).toBe("errors.validation")
  })
})

describe("review fixes", () => {
  test("price above the storage limit is a range error, not a crash", () => {
    expect(fieldErrorsOf({ ...base, unitPriceDzd: "999999999999999999" })).toMatchObject({
      unitPriceDzd: "errors.field.range",
    })
  })
})
