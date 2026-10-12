import { describe, expect, test } from "vitest"

import { ValidationError } from "./errors.ts"
import {
  batchSizeKg,
  canEdit,
  FERTILIZER_STAGES,
  normalizeRecipe,
  RECIPE_STATUSES,
} from "./recipes.ts"

function fieldErrorsOf(input: unknown) {
  try {
    normalizeRecipe(input)
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected a ValidationError")
}

const SPECIES_ID = "0b7f5a52-6a6a-4c6e-9c3f-1f2a3b4c5d6e"
const MATERIAL_A = "11111111-1111-4111-8111-111111111111"
const MATERIAL_B = "22222222-2222-4222-8222-222222222222"

const validRecipe = {
  name: "Mélange Standard",
  fertilizerStage: "during_mixing",
  expectedLossPct: "5",
  speciesId: SPECIES_ID,
  notes: "Mélange de base pour feuillus",
  items: [
    { materialId: MATERIAL_A, quantityKg: "10" },
    { materialId: MATERIAL_B, quantityKg: "5" },
  ],
}

describe("normalizeRecipe", () => {
  test("parses valid recipe with French decimals and converts kg to g", () => {
    const result = normalizeRecipe({
      ...validRecipe,
      expectedLossPct: "5,5",
      items: [{ materialId: MATERIAL_A, quantityKg: "12,5" }],
    })
    expect(result).toEqual({
      name: "Mélange Standard",
      fertilizerStage: "during_mixing",
      expectedLossPct: 5.5,
      speciesId: SPECIES_ID,
      notes: "Mélange de base pour feuillus",
      items: [
        {
          materialId: MATERIAL_A,
          quantityG: 12500,
          position: 0,
        },
      ],
    })
  })

  test("blank speciesId, notes, and expectedLossPct become null", () => {
    const result = normalizeRecipe({
      name: "  Mélange Simple  ",
      fertilizerStage: "none",
      expectedLossPct: "  ",
      speciesId: "",
      notes: null,
      items: [{ materialId: MATERIAL_A, quantityKg: 10 }],
    })
    expect(result.name).toBe("Mélange Simple")
    expect(result.expectedLossPct).toBeNull()
    expect(result.speciesId).toBeNull()
    expect(result.notes).toBeNull()
  })

  test("lowercases valid speciesId UUID", () => {
    const result = normalizeRecipe({
      ...validRecipe,
      speciesId: SPECIES_ID.toUpperCase(),
    })
    expect(result.speciesId).toBe(SPECIES_ID)
  })

  test("requires recipe name and bounds length to 80 chars", () => {
    expect(fieldErrorsOf({ ...validRecipe, name: "" })).toMatchObject({
      name: "errors.field.required",
    })
    expect(fieldErrorsOf({ ...validRecipe, name: "   " })).toMatchObject({
      name: "errors.field.required",
    })
    expect(fieldErrorsOf({ ...validRecipe, name: "a".repeat(81) })).toMatchObject({
      name: "errors.field.range",
    })
  })

  test("validates fertilizerStage enum", () => {
    expect(fieldErrorsOf({ ...validRecipe, fertilizerStage: "magic" })).toMatchObject({
      fertilizerStage: "errors.field.choice",
    })
    expect(fieldErrorsOf({ ...validRecipe, fertilizerStage: "" })).toMatchObject({
      fertilizerStage: "errors.field.required",
    })
  })

  test("validates expectedLossPct rules", () => {
    expect(fieldErrorsOf({ ...validRecipe, expectedLossPct: "abc" })).toMatchObject({
      expectedLossPct: "errors.field.number",
    })
    expect(fieldErrorsOf({ ...validRecipe, expectedLossPct: "51" })).toMatchObject({
      expectedLossPct: "errors.field.range",
    })
    expect(fieldErrorsOf({ ...validRecipe, expectedLossPct: "5,555" })).toMatchObject({
      expectedLossPct: "errors.field.decimals",
    })
  })

  test("validates speciesId reference", () => {
    expect(fieldErrorsOf({ ...validRecipe, speciesId: "x" })).toMatchObject({
      speciesId: "errors.field.reference",
    })
  })

  test("validates notes range max 500 chars", () => {
    expect(fieldErrorsOf({ ...validRecipe, notes: "x".repeat(501) })).toMatchObject({
      notes: "errors.field.range",
    })
  })

  test("rejects recipe with no items", () => {
    expect(fieldErrorsOf({ ...validRecipe, items: [] })).toMatchObject({
      items: "errors.recipe.noItems",
    })
    expect(fieldErrorsOf({ ...validRecipe, items: undefined })).toMatchObject({
      items: "errors.recipe.noItems",
    })
    expect(fieldErrorsOf({ ...validRecipe, items: "not-an-array" })).toMatchObject({
      items: "errors.recipe.noItems",
    })
  })

  test("rejects recipe with more than 30 items", () => {
    const items = Array.from({ length: 31 }, (_, i) => ({
      materialId: `33333333-3333-4333-8333-${i.toString(16).padStart(12, "0")}`,
      quantityKg: "1",
    }))
    expect(fieldErrorsOf({ ...validRecipe, items })).toMatchObject({
      items: "errors.field.range",
    })
  })

  test("detects duplicate material on second occurrence", () => {
    const errors = fieldErrorsOf({
      ...validRecipe,
      items: [
        { materialId: MATERIAL_A, quantityKg: 5 },
        { materialId: MATERIAL_A.toUpperCase(), quantityKg: 10 },
      ],
    })
    expect(errors).toMatchObject({
      "items.1.materialId": "errors.recipe.duplicateMaterial",
    })
    expect(errors["items.0.materialId"]).toBeUndefined()
  })

  test("validates item materialId", () => {
    expect(
      fieldErrorsOf({
        ...validRecipe,
        items: [{ materialId: "x", quantityKg: 10 }],
      })
    ).toMatchObject({
      "items.0.materialId": "errors.field.reference",
    })
    expect(
      fieldErrorsOf({
        ...validRecipe,
        items: [{ materialId: "", quantityKg: 10 }],
      })
    ).toMatchObject({
      "items.0.materialId": "errors.field.required",
    })
  })

  test("validates item quantityKg rules", () => {
    expect(
      fieldErrorsOf({
        ...validRecipe,
        items: [{ materialId: MATERIAL_A, quantityKg: "0" }],
      })
    ).toMatchObject({
      "items.0.quantityKg": "errors.field.range",
    })
    expect(
      fieldErrorsOf({
        ...validRecipe,
        items: [{ materialId: MATERIAL_A, quantityKg: "abc" }],
      })
    ).toMatchObject({
      "items.0.quantityKg": "errors.field.number",
    })
    expect(
      fieldErrorsOf({
        ...validRecipe,
        items: [{ materialId: MATERIAL_A, quantityKg: "" }],
      })
    ).toMatchObject({
      "items.0.quantityKg": "errors.field.required",
    })
    expect(
      fieldErrorsOf({
        ...validRecipe,
        items: [{ materialId: MATERIAL_A, quantityKg: 100001 }],
      })
    ).toMatchObject({
      "items.0.quantityKg": "errors.field.range",
    })
    expect(
      fieldErrorsOf({
        ...validRecipe,
        items: [{ materialId: MATERIAL_A, quantityKg: "1,1234567" }],
      })
    ).toMatchObject({
      "items.0.quantityKg": "errors.field.decimals",
    })
  })

  test("accepts minimum precision quantityKg 0,000001 as quantityG 0.001", () => {
    const result = normalizeRecipe({
      ...validRecipe,
      items: [{ materialId: MATERIAL_A, quantityKg: "0,000001" }],
    })
    expect(result.items[0]?.quantityG).toBe(0.001)
  })

  test("collects all field errors at once", () => {
    const errors = fieldErrorsOf({
      ...validRecipe,
      name: "   ",
      items: [{ materialId: MATERIAL_A, quantityKg: "0" }],
    })
    expect(errors).toMatchObject({
      name: "errors.field.required",
      "items.0.quantityKg": "errors.field.range",
    })
  })

  test("rejects non-object input with form error", () => {
    expect(() => normalizeRecipe("invalid")).toThrow(ValidationError)
    try {
      normalizeRecipe(null)
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError)
      expect((error as ValidationError).fieldErrors).toEqual({ form: "errors.validation" })
    }
    try {
      normalizeRecipe([validRecipe])
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError)
      expect((error as ValidationError).fieldErrors).toEqual({ form: "errors.validation" })
    }
  })
})

describe("batchSizeKg", () => {
  test("sums quantities in kg rounded to 3 decimals", () => {
    expect(batchSizeKg([{ quantityG: 12500 }, { quantityG: 2500.5 }])).toBe(15.001)
    expect(batchSizeKg([])).toBe(0)
  })
})

describe("canEdit", () => {
  test("returns true only for draft status", () => {
    expect(canEdit("draft")).toBe(true)
    expect(canEdit("approved")).toBe(false)
    expect(canEdit("archived")).toBe(false)
  })
})

describe("constants", () => {
  test("exports expected statuses and stages", () => {
    expect(RECIPE_STATUSES).toEqual(["draft", "approved", "archived"])
    expect(FERTILIZER_STAGES).toEqual(["during_mixing", "after_mixing", "none"])
  })
})
