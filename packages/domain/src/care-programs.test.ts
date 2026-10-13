import { describe, expect, test } from "vitest"

import { ValidationError } from "./errors.ts"
import { normalizeCareProgram } from "./care-programs.ts"

function fieldErrorsOf(input: unknown) {
  try {
    normalizeCareProgram(input)
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected a ValidationError")
}

const SPECIES_ID = "0b7f5a52-6a6a-4c6e-9c3f-1f2a3b4c5d6e"
const MATERIAL_ID = "11111111-1111-4111-8111-111111111111"
const PROTOCOL_ID = "22222222-2222-4222-8222-222222222222"

const validProgram = {
  name: "Programme Cèdre",
  speciesId: SPECIES_ID,
  growthStage: "seedling",
  weatherDependent: false,
  notes: "Programme de soin pour cèdre de l'Atlas",
  steps: [
    {
      type: "irrigation",
      startDay: 0,
      endDay: 60,
      everyDays: 2,
      method: "sprinkler",
    },
    {
      type: "fertilization",
      startDay: 30,
      materialId: MATERIAL_ID,
      quantity: "2,5",
      quantityUnit: "g_per_l",
    },
    {
      type: "treatment",
      startDay: 45,
      treatmentProtocolId: PROTOCOL_ID,
    },
  ],
}

describe("normalizeCareProgram", () => {
  test("parses valid program with 3 steps (irrigation, fertilization with French comma quantity, treatment)", () => {
    const result = normalizeCareProgram(validProgram)
    expect(result).toEqual({
      name: "Programme Cèdre",
      speciesId: SPECIES_ID,
      growthStage: "seedling",
      weatherDependent: false,
      notes: "Programme de soin pour cèdre de l'Atlas",
      steps: [
        {
          position: 0,
          type: "irrigation",
          startDay: 0,
          endDay: 60,
          everyDays: 2,
          method: "sprinkler",
          materialId: null,
          treatmentProtocolId: null,
          quantity: null,
          quantityUnit: null,
          notes: null,
        },
        {
          position: 1,
          type: "fertilization",
          startDay: 30,
          endDay: null,
          everyDays: null,
          method: null,
          materialId: MATERIAL_ID,
          treatmentProtocolId: null,
          quantity: 2.5,
          quantityUnit: "g_per_l",
          notes: null,
        },
        {
          position: 2,
          type: "treatment",
          startDay: 45,
          endDay: null,
          everyDays: null,
          method: null,
          materialId: null,
          treatmentProtocolId: PROTOCOL_ID,
          quantity: null,
          quantityUnit: null,
          notes: null,
        },
      ],
    })
  })

  test("blank speciesId, notes, and step notes become null", () => {
    const result = normalizeCareProgram({
      name: "  Programme Simple  ",
      growthStage: "germination",
      weatherDependent: false,
      speciesId: "",
      notes: null,
      steps: [
        {
          type: "weeding",
          startDay: 15,
          notes: "   ",
        },
      ],
    })
    expect(result.name).toBe("Programme Simple")
    expect(result.speciesId).toBeNull()
    expect(result.notes).toBeNull()
    expect(result.steps[0]?.notes).toBeNull()
    expect(result.steps[0]?.position).toBe(0)
  })

  test("lowercases valid UUIDs on speciesId, materialId, and treatmentProtocolId", () => {
    const result = normalizeCareProgram({
      ...validProgram,
      speciesId: SPECIES_ID.toUpperCase(),
      steps: [
        {
          type: "fertilization",
          startDay: 10,
          materialId: MATERIAL_ID.toUpperCase(),
          treatmentProtocolId: PROTOCOL_ID.toUpperCase(),
        },
      ],
    })
    expect(result.speciesId).toBe(SPECIES_ID.toLowerCase())
    expect(result.steps[0]?.materialId).toBe(MATERIAL_ID.toLowerCase())
    expect(result.steps[0]?.treatmentProtocolId).toBe(PROTOCOL_ID.toLowerCase())
  })

  test("type-dependent fields are required", () => {
    // Irrigation requires method
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          { type: "irrigation", startDay: 0 },
        ],
      })
    ).toMatchObject({
      "steps.0.method": "errors.field.required",
    })

    // Fertilization requires materialId
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          { type: "fertilization", startDay: 10 },
        ],
      })
    ).toMatchObject({
      "steps.0.materialId": "errors.field.required",
    })

    // Treatment requires treatmentProtocolId
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          { type: "treatment", startDay: 20 },
        ],
      })
    ).toMatchObject({
      "steps.0.treatmentProtocolId": "errors.field.required",
    })

    // Weeding and root_pruning do not require method, materialId, or treatmentProtocolId
    const result = normalizeCareProgram({
      ...validProgram,
      steps: [
        { type: "weeding", startDay: 15 },
        { type: "root_pruning", startDay: 45 },
      ],
    })
    expect(result.steps).toHaveLength(2)
    expect(result.steps[0]?.type).toBe("weeding")
    expect(result.steps[1]?.type).toBe("root_pruning")
  })

  test("method rules per step type", () => {
    // irrigation + foliar → choice error
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          {
            type: "irrigation",
            startDay: 0,
            method: "foliar",
          },
        ],
      })
    ).toMatchObject({
      "steps.0.method": "errors.field.choice",
    })

    // irrigation + other → ok
    const irrigationOther = normalizeCareProgram({
      ...validProgram,
      steps: [
        {
          type: "irrigation",
          startDay: 0,
          method: "other",
        },
      ],
    })
    expect(irrigationOther.steps[0]?.method).toBe("other")

    // fertilization + foliar → ok
    const fertFoliar = normalizeCareProgram({
      ...validProgram,
      steps: [
        {
          type: "fertilization",
          startDay: 10,
          materialId: MATERIAL_ID,
          method: "foliar",
        },
      ],
    })
    expect(fertFoliar.steps[0]?.method).toBe("foliar")

    // fertilization without method → ok
    const fertNoMethod = normalizeCareProgram({
      ...validProgram,
      steps: [
        {
          type: "fertilization",
          startDay: 10,
          materialId: MATERIAL_ID,
        },
      ],
    })
    expect(fertNoMethod.steps[0]?.method).toBeNull()
  })

  test("day range rules", () => {
    // endDay < startDay rejected with errors.care.endBeforeStart
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          {
            type: "irrigation",
            startDay: 30,
            endDay: 29,
            method: "sprinkler",
          },
        ],
      })
    ).toMatchObject({
      "steps.0.endDay": "errors.care.endBeforeStart",
    })

    // endDay = startDay allowed
    const equalDaysResult = normalizeCareProgram({
      ...validProgram,
      steps: [
        {
          type: "irrigation",
          startDay: 30,
          endDay: 30,
          method: "sprinkler",
        },
      ],
    })
    expect(equalDaysResult.steps[0]?.startDay).toBe(30)
    expect(equalDaysResult.steps[0]?.endDay).toBe(30)

    // startDay bounds 0..730
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [{ type: "irrigation", startDay: -1, method: "sprinkler" }],
      })
    ).toMatchObject({
      "steps.0.startDay": "errors.field.number",
    })
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [{ type: "irrigation", startDay: 731, method: "sprinkler" }],
      })
    ).toMatchObject({
      "steps.0.startDay": "errors.field.range",
    })
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [{ type: "irrigation", startDay: "10.5", method: "sprinkler" }],
      })
    ).toMatchObject({
      "steps.0.startDay": "errors.field.number",
    })

    // endDay bounds 0..730
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [{ type: "irrigation", startDay: 0, endDay: 731, method: "sprinkler" }],
      })
    ).toMatchObject({
      "steps.0.endDay": "errors.field.range",
    })

    // everyDays 0 rejected with errors.field.range
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [{ type: "irrigation", startDay: 0, everyDays: 0, method: "sprinkler" }],
      })
    ).toMatchObject({
      "steps.0.everyDays": "errors.field.range",
    })

    // everyDays > 365 rejected with errors.field.range
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [{ type: "irrigation", startDay: 0, everyDays: 366, method: "sprinkler" }],
      })
    ).toMatchObject({
      "steps.0.everyDays": "errors.field.range",
    })

    // everyDays non-integer rejected
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [{ type: "irrigation", startDay: 0, everyDays: "2.5", method: "sprinkler" }],
      })
    ).toMatchObject({
      "steps.0.everyDays": "errors.field.number",
    })

    // everyDays null / missing is allowed (one-off step)
    const oneOffResult = normalizeCareProgram({
      ...validProgram,
      steps: [
        {
          type: "irrigation",
          startDay: 10,
          method: "drip",
        },
      ],
    })
    expect(oneOffResult.steps[0]?.everyDays).toBeNull()
  })

  test("validates unit without quantity and quantity without unit", () => {
    // unit without quantity → errors.care.unitWithoutQuantity
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          {
            type: "irrigation",
            startDay: 0,
            method: "sprinkler",
            quantityUnit: "l_per_m2",
          },
        ],
      })
    ).toMatchObject({
      "steps.0.quantityUnit": "errors.care.unitWithoutQuantity",
    })

    // quantity without unit → errors.field.required on quantityUnit
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          {
            type: "fertilization",
            startDay: 10,
            materialId: MATERIAL_ID,
            quantity: 5,
          },
        ],
      })
    ).toMatchObject({
      "steps.0.quantityUnit": "errors.field.required",
    })
  })

  test("validates quantity precision and range", () => {
    // quantity with 4 decimals → errors.field.decimals
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          {
            type: "fertilization",
            startDay: 10,
            materialId: MATERIAL_ID,
            quantity: "1,2345",
            quantityUnit: "g_per_l",
          },
        ],
      })
    ).toMatchObject({
      "steps.0.quantity": "errors.field.decimals",
    })

    // quantity <= 0 → errors.field.range
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          {
            type: "fertilization",
            startDay: 10,
            materialId: MATERIAL_ID,
            quantity: 0,
            quantityUnit: "g_per_l",
          },
        ],
      })
    ).toMatchObject({
      "steps.0.quantity": "errors.field.range",
    })

    // quantity > 1 000 000 → errors.field.range
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          {
            type: "fertilization",
            startDay: 10,
            materialId: MATERIAL_ID,
            quantity: 1000001,
            quantityUnit: "g_per_l",
          },
        ],
      })
    ).toMatchObject({
      "steps.0.quantity": "errors.field.range",
    })

    // quantity non-number → errors.field.number
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          {
            type: "fertilization",
            startDay: 10,
            materialId: MATERIAL_ID,
            quantity: "abc",
            quantityUnit: "g_per_l",
          },
        ],
      })
    ).toMatchObject({
      "steps.0.quantity": "errors.field.number",
    })
  })

  test("validates steps array length (0 steps and >40 steps)", () => {
    // 0 steps → errors.care.noSteps
    expect(fieldErrorsOf({ ...validProgram, steps: [] })).toMatchObject({
      steps: "errors.care.noSteps",
    })
    expect(fieldErrorsOf({ ...validProgram, steps: undefined })).toMatchObject({
      steps: "errors.care.noSteps",
    })
    expect(fieldErrorsOf({ ...validProgram, steps: "not-an-array" })).toMatchObject({
      steps: "errors.care.noSteps",
    })

    // 41 steps → errors.field.range
    const fortyOneSteps = Array.from({ length: 41 }, (_, i) => ({
      type: "weeding",
      startDay: i,
    }))
    expect(fieldErrorsOf({ ...validProgram, steps: fortyOneSteps })).toMatchObject({
      steps: "errors.field.range",
    })
  })

  test("weatherDependent accepts true/false/\"true\"/\"on\", missing → false", () => {
    expect(normalizeCareProgram({ ...validProgram, weatherDependent: true }).weatherDependent).toBe(true)
    expect(normalizeCareProgram({ ...validProgram, weatherDependent: false }).weatherDependent).toBe(false)
    expect(normalizeCareProgram({ ...validProgram, weatherDependent: "true" }).weatherDependent).toBe(true)
    expect(normalizeCareProgram({ ...validProgram, weatherDependent: "false" }).weatherDependent).toBe(false)
    expect(normalizeCareProgram({ ...validProgram, weatherDependent: "on" }).weatherDependent).toBe(true)
    expect(normalizeCareProgram({ ...validProgram, weatherDependent: "off" }).weatherDependent).toBe(false)

    // missing or blank → false
    const withoutWeather = { ...validProgram }
    delete (withoutWeather as Record<string, unknown>).weatherDependent
    expect(normalizeCareProgram(withoutWeather).weatherDependent).toBe(false)
    expect(normalizeCareProgram({ ...validProgram, weatherDependent: null }).weatherDependent).toBe(false)
    expect(normalizeCareProgram({ ...validProgram, weatherDependent: "" }).weatherDependent).toBe(false)

    // invalid boolean representation
    expect(fieldErrorsOf({ ...validProgram, weatherDependent: "yes" })).toMatchObject({
      weatherDependent: "errors.validation",
    })
    expect(fieldErrorsOf({ ...validProgram, weatherDependent: 123 })).toMatchObject({
      weatherDependent: "errors.validation",
    })
  })

  test("enum smuggling is rejected with errors.field.choice", () => {
    // growthStage
    expect(fieldErrorsOf({ ...validProgram, growthStage: "magic_stage" })).toMatchObject({
      growthStage: "errors.field.choice",
    })
    expect(fieldErrorsOf({ ...validProgram, growthStage: "" })).toMatchObject({
      growthStage: "errors.field.required",
    })

    // step type
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [{ type: "unknown_type", startDay: 0 }],
      })
    ).toMatchObject({
      "steps.0.type": "errors.field.choice",
    })

    // method
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [{ type: "irrigation", startDay: 0, method: "drone_laser" }],
      })
    ).toMatchObject({
      "steps.0.method": "errors.field.choice",
    })

    // quantityUnit
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          {
            type: "fertilization",
            startDay: 10,
            materialId: MATERIAL_ID,
            quantity: 5,
            quantityUnit: "cubic_lightyears",
          },
        ],
      })
    ).toMatchObject({
      "steps.0.quantityUnit": "errors.field.choice",
    })
  })

  test("validates name, speciesId, notes and step notes bounds", () => {
    // name required and max 80
    expect(fieldErrorsOf({ ...validProgram, name: "" })).toMatchObject({
      name: "errors.field.required",
    })
    expect(fieldErrorsOf({ ...validProgram, name: "   " })).toMatchObject({
      name: "errors.field.required",
    })
    expect(fieldErrorsOf({ ...validProgram, name: "a".repeat(81) })).toMatchObject({
      name: "errors.field.range",
    })

    // speciesId must be UUID
    expect(fieldErrorsOf({ ...validProgram, speciesId: "not-a-uuid" })).toMatchObject({
      speciesId: "errors.field.reference",
    })

    // notes max 500
    expect(fieldErrorsOf({ ...validProgram, notes: "a".repeat(501) })).toMatchObject({
      notes: "errors.field.range",
    })

    // step notes max 200
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          {
            type: "weeding",
            startDay: 10,
            notes: "x".repeat(201),
          },
        ],
      })
    ).toMatchObject({
      "steps.0.notes": "errors.field.range",
    })

    // step reference formats
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          {
            type: "fertilization",
            startDay: 10,
            materialId: "invalid-uuid",
          },
        ],
      })
    ).toMatchObject({
      "steps.0.materialId": "errors.field.reference",
    })
    expect(
      fieldErrorsOf({
        ...validProgram,
        steps: [
          {
            type: "treatment",
            startDay: 10,
            treatmentProtocolId: "invalid-uuid",
          },
        ],
      })
    ).toMatchObject({
      "steps.0.treatmentProtocolId": "errors.field.reference",
    })
  })

  test("rejects non-object input with form error", () => {
    expect(() => normalizeCareProgram("invalid")).toThrow(ValidationError)
    try {
      normalizeCareProgram(null)
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError)
      expect((error as ValidationError).fieldErrors).toEqual({ form: "errors.validation" })
    }
    try {
      normalizeCareProgram([1, 2, 3])
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ValidationError)
      expect((error as ValidationError).fieldErrors).toEqual({ form: "errors.validation" })
    }
  })

  test("collects all field errors across program and steps at once", () => {
    const errors = fieldErrorsOf({
      name: "",
      growthStage: "invalid",
      steps: [
        {
          type: "irrigation",
          startDay: 50,
          endDay: 20,
          everyDays: 0,
        },
      ],
    })
    expect(errors).toMatchObject({
      name: "errors.field.required",
      growthStage: "errors.field.choice",
      "steps.0.method": "errors.field.required",
      "steps.0.endDay": "errors.care.endBeforeStart",
      "steps.0.everyDays": "errors.field.range",
    })
  })
})
