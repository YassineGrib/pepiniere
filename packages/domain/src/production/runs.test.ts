import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import {
  expectedIngredients,
  isOverConsumption,
  normalizeMixingRun,
  normalizeSievingRun,
  runOutputCostMicro,
  type MaterialLookupItem,
  type RecipeLike,
} from "./runs.ts"

function fieldErrorsOf(fn: () => unknown): Record<string, string> {
  try {
    fn()
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected ValidationError")
}

const MAT_RAW_SOIL = "11111111-1111-4111-8111-111111111111"
const MAT_SIEVED_SOIL = "22222222-2222-4222-8222-222222222222"
const MAT_SAND = "33333333-3333-4333-8333-333333333333"
const MAT_SUBSTRATE = "44444444-4444-4444-8444-444444444444"
const MAT_WATER = "55555555-5555-4555-8555-555555555555"

const LOC_DEPOT = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const RECIPE_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"

const materialsMap = new Map<string, MaterialLookupItem>([
  [MAT_RAW_SOIL, { id: MAT_RAW_SOIL, baseUnit: "g" }],
  [MAT_SIEVED_SOIL, { id: MAT_SIEVED_SOIL, baseUnit: "g" }],
  [MAT_SAND, { id: MAT_SAND, baseUnit: "g" }],
  [MAT_SUBSTRATE, { id: MAT_SUBSTRATE, baseUnit: "g" }],
  [MAT_WATER, { id: MAT_WATER, baseUnit: "ml" }],
])

describe("runOutputCostMicro", () => {
  test("sieving 1 000 kg at 0,5 centime/g (value 500 000 centimes), 850 kg usable → runOutputCostMicro = 588 235", () => {
    // 1 000 kg soil @ 0.5 centimes/g = 1 000 000 g * 0.5 = 500 000 centimes
    // 850 kg usable = 850 000 g = 850 000 000 milli-g
    const totalValueCentimes = 500_000n
    const outputQtyMilli = 850_000_000n // 850 kg

    const costMicro = runOutputCostMicro(totalValueCentimes, outputQtyMilli)
    expect(costMicro).toBe(588_235n)
  })

  test("rejects zero or negative output quantity", () => {
    expect(() => runOutputCostMicro(500_000n, 0n)).toThrow(RangeError)
    expect(() => runOutputCostMicro(500_000n, -100n)).toThrow(RangeError)
  })
})

describe("expectedIngredients", () => {
  test("recipe items 60 kg soil + 40 kg sand scaled to 250 kg → 150 000 000 and 100 000 000 milli", () => {
    const items = [
      { materialId: MAT_RAW_SOIL, quantityG: 60_000 },
      { materialId: MAT_SAND, quantityG: 40_000 },
    ]
    const batchSizeMilli = 250_000_000n // 250 kg

    const result = expectedIngredients(items, batchSizeMilli)
    expect(result).toEqual([
      { materialId: MAT_RAW_SOIL, expectedMilli: 150_000_000n },
      { materialId: MAT_SAND, expectedMilli: 100_000_000n },
    ])
  })

  test("returns empty or zeros when batch size or recipe is zero", () => {
    expect(expectedIngredients([], 250_000_000n)).toEqual([])
    expect(
      expectedIngredients([{ materialId: MAT_SAND, quantityG: 1000 }], 0n)
    ).toEqual([{ materialId: MAT_SAND, expectedMilli: 0n }])
  })
})

describe("isOverConsumption", () => {
  test("isOverConsumption true when any actual > expected", () => {
    // actual equal to expected -> false
    expect(
      isOverConsumption([
        { qtyMilli: 150_000_000n, expectedMilli: 150_000_000n },
        { qtyMilli: 100_000_000n, expectedMilli: 100_000_000n },
      ])
    ).toBe(false)

    // actual under expected -> false
    expect(
      isOverConsumption([
        { qtyMilli: 140_000_000n, expectedMilli: 150_000_000n },
        { qtyMilli: 90_000_000n, expectedMilli: 100_000_000n },
      ])
    ).toBe(false)

    // actual over expected on first ingredient -> true
    expect(
      isOverConsumption([
        { qtyMilli: 155_000_000n, expectedMilli: 150_000_000n },
        { qtyMilli: 100_000_000n, expectedMilli: 100_000_000n },
      ])
    ).toBe(true)

    // actual over expected on second ingredient -> true
    expect(
      isOverConsumption([
        { actualMilli: 150_000_000n, expectedMilli: 150_000_000n },
        { actualMilli: 101_000_000n, expectedMilli: 100_000_000n },
      ])
    ).toBe(true)
  })

  test("R1: sums actual quantity per material across all lines before comparing with expected", () => {
    // soil expected 150 kg, lines soil 140 kg @A + 140 kg @B → over-consumption true
    expect(
      isOverConsumption([
        { materialId: MAT_RAW_SOIL, qtyMilli: 140_000_000n, expectedMilli: 150_000_000n },
        { materialId: MAT_RAW_SOIL, qtyMilli: 140_000_000n, expectedMilli: 150_000_000n },
      ])
    ).toBe(true)

    // soil expected 150 kg, lines soil 70 kg @A + 70 kg @B = 140 kg <= 150 kg → false
    expect(
      isOverConsumption([
        { materialId: MAT_RAW_SOIL, qtyMilli: 70_000_000n, expectedMilli: 150_000_000n },
        { materialId: MAT_RAW_SOIL, qtyMilli: 70_000_000n, expectedMilli: 150_000_000n },
      ])
    ).toBe(false)

    // extra materials not in the recipe (expectedMilli null/undefined) are allowed and not over-consumption
    expect(
      isOverConsumption([
        { materialId: MAT_RAW_SOIL, qtyMilli: 140_000_000n, expectedMilli: 150_000_000n },
        { materialId: MAT_WATER, qtyMilli: 50_000_000n, expectedMilli: null },
      ])
    ).toBe(false)
  })
})

describe("normalizeSievingRun", () => {
  test("normalizes valid sieving run with user string quantities and calculates waste", () => {
    const input = {
      runDate: "2026-10-15",
      inputs: [
        {
          materialId: MAT_RAW_SOIL,
          locationId: LOC_DEPOT,
          qty: "1 000",
          unit: "kg",
        },
      ],
      outputMaterialId: MAT_SIEVED_SOIL,
      outputLocationId: LOC_DEPOT,
      usableQty: "850",
      usableUnit: "kg",
      notes: "Tamisage fin 2mm",
    }

    const res = normalizeSievingRun(input, materialsMap)
    expect(res).toEqual({
      runDate: "2026-10-15",
      inputs: [
        {
          materialId: MAT_RAW_SOIL,
          locationId: LOC_DEPOT,
          lotId: null,
          qtyMilli: 1_000_000_000n,
        },
      ],
      outputMaterialId: MAT_SIEVED_SOIL,
      outputLocationId: LOC_DEPOT,
      usableQtyMilli: 850_000_000n,
      wasteQtyMilli: 150_000_000n,
      notes: "Tamisage fin 2mm",
    })
  })

  test("rejects same output material as any input material", () => {
    const errors = fieldErrorsOf(() =>
      normalizeSievingRun(
        {
          runDate: "2026-10-15",
          inputs: [
            {
              materialId: MAT_RAW_SOIL,
              locationId: LOC_DEPOT,
              qtyMilli: 1_000_000_000n,
            },
          ],
          outputMaterialId: MAT_RAW_SOIL, // Same as input!
          outputLocationId: LOC_DEPOT,
          usableQtyMilli: 850_000_000n,
        },
        materialsMap
      )
    )
    expect(errors.outputMaterialId).toBe("errors.production.sameMaterial")
  })

  test("rejects usable quantity exceeding input quantity", () => {
    const errors = fieldErrorsOf(() =>
      normalizeSievingRun(
        {
          runDate: "2026-10-15",
          inputs: [
            {
              materialId: MAT_RAW_SOIL,
              locationId: LOC_DEPOT,
              qtyMilli: 1_000_000_000n,
            },
          ],
          outputMaterialId: MAT_SIEVED_SOIL,
          outputLocationId: LOC_DEPOT,
          usableQtyMilli: 1_200_000_000n, // Exceeds 1000 kg!
        },
        materialsMap
      )
    )
    expect(errors.usableQty).toBe("errors.production.outputExceedsInput")
  })

  test("rejects dimension mismatch between inputs and output", () => {
    const errors = fieldErrorsOf(() =>
      normalizeSievingRun(
        {
          runDate: "2026-10-15",
          inputs: [
            {
              materialId: MAT_WATER, // volume (ml)
              locationId: LOC_DEPOT,
              qtyMilli: 10_000n,
            },
          ],
          outputMaterialId: MAT_SIEVED_SOIL, // mass (g)
          outputLocationId: LOC_DEPOT,
          usableQtyMilli: 5_000n,
        },
        materialsMap
      )
    )
    expect(errors.outputMaterialId).toBe("errors.stock.unitMismatch")
    expect(errors["inputs.0.materialId"]).toBe("errors.stock.unitMismatch")
  })

  test("collects all validation errors at row level with inputs.<i>.<field> keys", () => {
    const errors = fieldErrorsOf(() =>
      normalizeSievingRun(
        {
          runDate: "invalid-date",
          inputs: [
            {
              materialId: "invalid-uuid",
              locationId: "",
              qty: "invalid",
            },
            {
              materialId: "",
              locationId: "invalid-uuid",
              qtyMilli: -50n,
            },
          ],
          outputMaterialId: "",
          outputLocationId: "",
          usableQty: "",
        },
        materialsMap
      )
    )

    expect(errors.runDate).toBe("errors.field.date")
    expect(errors.outputMaterialId).toBe("errors.field.required")
    expect(errors.outputLocationId).toBe("errors.field.required")
    expect(errors.usableQty).toBe("errors.field.required")
    expect(errors["inputs.0.materialId"]).toBe("errors.field.reference")
    expect(errors["inputs.0.locationId"]).toBe("errors.field.required")
    expect(errors["inputs.0.qty"]).toBe("errors.field.number")
    expect(errors["inputs.1.materialId"]).toBe("errors.field.required")
    expect(errors["inputs.1.locationId"]).toBe("errors.field.reference")
    expect(errors["inputs.1.qty"]).toBe("errors.field.range")
  })
})

describe("normalizeMixingRun", () => {
  const approvedRecipe: RecipeLike = {
    id: RECIPE_ID,
    status: "approved",
    expectedLossPct: 5,
    items: [
      { materialId: MAT_RAW_SOIL, quantityG: 60_000 },
      { materialId: MAT_SAND, quantityG: 40_000 },
    ],
  }

  test("normalizes valid mixing run: scales expected items, applies default loss, checks over-consumption", () => {
    // recipe items 60 kg soil + 40 kg sand scaled to 250 kg → 150 000 000 and 100 000 000 milli
    // actual inputs: 150 kg soil + 110 kg sand = 260 kg
    // expectedLossPct 5 → default output 260 kg × (1 - 0.05) = 247 kg (247 000 000 milli)
    const input = {
      runDate: "2026-10-15",
      recipeId: RECIPE_ID,
      batchSize: "250",
      batchSizeUnit: "kg",
      inputs: [
        {
          materialId: MAT_RAW_SOIL,
          locationId: LOC_DEPOT,
          qty: "150",
          unit: "kg",
        },
        {
          materialId: MAT_SAND,
          locationId: LOC_DEPOT,
          qty: "110",
          unit: "kg",
        },
      ],
      outputMaterialId: MAT_SUBSTRATE,
      outputLocationId: LOC_DEPOT,
    }

    const res = normalizeMixingRun(input, materialsMap, approvedRecipe)
    expect(res.batchSizeMilli).toBe(250_000_000n)
    expect(res.inputs).toEqual([
      {
        materialId: MAT_RAW_SOIL,
        locationId: LOC_DEPOT,
        lotId: null,
        qtyMilli: 150_000_000n,
        expectedMilli: 150_000_000n,
      },
      {
        materialId: MAT_SAND,
        locationId: LOC_DEPOT,
        lotId: null,
        qtyMilli: 110_000_000n,
        expectedMilli: 100_000_000n,
      },
    ])
    // Default output = 260 kg * 0.95 = 247 000 000 milli (not 237,5 kg from batch size)
    expect(res.outputQtyMilli).toBe(247_000_000n)
    expect(res.wasteQtyMilli).toBe(13_000_000n)
    expect(res.isOverConsumption).toBe(true)
  })

  test("R2: accepts batchSizeUnit as 't': batch size '0,26' t → expected quantities as for 260 kg", () => {
    // Recipe: 60 kg Soil + 40 kg Sand in 100 kg recipe.
    // batchSize "0,26", batchSizeUnit "t" = 260 kg = 260_000_000n milli-g.
    // Expected Soil = 60/100 * 260 = 156 kg = 156_000_000n milli-g.
    // Expected Sand = 40/100 * 260 = 104 kg = 104_000_000n milli-g.
    const input = {
      runDate: "2026-10-15",
      recipeId: RECIPE_ID,
      batchSize: "0,26",
      batchSizeUnit: "t",
      inputs: [
        {
          materialId: MAT_RAW_SOIL,
          locationId: LOC_DEPOT,
          qty: "156",
          unit: "kg",
        },
        {
          materialId: MAT_SAND,
          locationId: LOC_DEPOT,
          qty: "104",
          unit: "kg",
        },
      ],
      outputMaterialId: MAT_SUBSTRATE,
      outputLocationId: LOC_DEPOT,
    }

    const res = normalizeMixingRun(input, materialsMap, approvedRecipe)
    expect(res.batchSizeMilli).toBe(260_000_000n)
    expect(res.inputs[0]?.expectedMilli).toBe(156_000_000n)
    expect(res.inputs[1]?.expectedMilli).toBe(104_000_000n)
  })

  test("detects over-consumption when actual ingredient > expected", () => {
    const input = {
      runDate: "2026-10-15",
      recipeId: RECIPE_ID,
      batchSizeMilli: 250_000_000n,
      inputs: [
        {
          materialId: MAT_RAW_SOIL,
          locationId: LOC_DEPOT,
          qtyMilli: 155_000_000n, // Expected 150 000 000
        },
        {
          materialId: MAT_SAND,
          locationId: LOC_DEPOT,
          qtyMilli: 100_000_000n,
        },
      ],
      outputMaterialId: MAT_SUBSTRATE,
      outputLocationId: LOC_DEPOT,
    }

    const res = normalizeMixingRun(input, materialsMap, approvedRecipe)
    expect(res.isOverConsumption).toBe(true)
  })

  test("rejects unapproved recipe", () => {
    const draftRecipe: RecipeLike = {
      ...approvedRecipe,
      status: "draft",
    }

    const errors = fieldErrorsOf(() =>
      normalizeMixingRun(
        {
          runDate: "2026-10-15",
          recipeId: RECIPE_ID,
          batchSizeMilli: 250_000_000n,
          inputs: [],
          outputMaterialId: MAT_SUBSTRATE,
          outputLocationId: LOC_DEPOT,
        },
        materialsMap,
        draftRecipe
      )
    )
    expect(errors.recipeId).toBe("errors.production.recipeNotApproved")
  })

  test("rejects output quantity exceeding sum of actual inputs", () => {
    const errors = fieldErrorsOf(() =>
      normalizeMixingRun(
        {
          runDate: "2026-10-15",
          recipeId: RECIPE_ID,
          batchSizeMilli: 250_000_000n,
          inputs: [
            {
              materialId: MAT_RAW_SOIL,
              locationId: LOC_DEPOT,
              qtyMilli: 150_000_000n,
            },
            {
              materialId: MAT_SAND,
              locationId: LOC_DEPOT,
              qtyMilli: 100_000_000n,
            },
          ],
          outputMaterialId: MAT_SUBSTRATE,
          outputLocationId: LOC_DEPOT,
          outputQtyMilli: 260_000_000n, // 260 kg > 250 kg input!
        },
        materialsMap,
        approvedRecipe
      )
    )
    expect(errors.outputQty).toBe("errors.production.outputExceedsInput")
  })
})
