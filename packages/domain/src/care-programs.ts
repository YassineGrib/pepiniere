import { ValidationError } from "./errors.ts"
import { isBlank, isParseError, parseOptionalNumber } from "./catalogs/parse.ts"
import { GROWTH_STAGES, type GrowthStage } from "./catalogs/treatment-protocols.ts"

export { GROWTH_STAGES, type GrowthStage }

export const CARE_STEP_TYPES = [
  "irrigation",
  "fertilization",
  "treatment",
  "weeding",
  "root_pruning",
] as const
export type CareStepType = (typeof CARE_STEP_TYPES)[number]

export const CARE_METHODS = ["manual", "sprinkler", "drip", "foliar", "soil", "other"] as const
export type CareMethod = (typeof CARE_METHODS)[number]

export const IRRIGATION_METHODS = ["manual", "sprinkler", "drip", "other"] as const
export type IrrigationMethod = (typeof IRRIGATION_METHODS)[number]

export const CARE_QUANTITY_UNITS = [
  "l_per_m2",
  "ml_per_sachet",
  "g_per_sachet",
  "g_per_l",
  "ml_per_l",
  "minutes",
] as const
export type CareQuantityUnit = (typeof CARE_QUANTITY_UNITS)[number]

export type CareStepValues = {
  position: number
  type: CareStepType
  startDay: number
  endDay: number | null
  everyDays: number | null
  method: CareMethod | null
  materialId: string | null
  treatmentProtocolId: string | null
  quantity: number | null
  quantityUnit: CareQuantityUnit | null
  notes: string | null
}

export type CareProgramValues = {
  name: string
  speciesId: string | null
  growthStage: GrowthStage
  weatherDependent: boolean
  notes: string | null
  steps: CareStepValues[]
}

export const CARE_PROGRAM_FIELDS = [
  "name",
  "speciesId",
  "growthStage",
  "weatherDependent",
  "notes",
  "steps.type",
  "steps.startDay",
  "steps.endDay",
  "steps.everyDays",
  "steps.method",
  "steps.materialId",
  "steps.treatmentProtocolId",
  "steps.quantity",
  "steps.quantityUnit",
  "steps.notes",
] as const

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function normalizeCareProgram(input: unknown): CareProgramValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  // name: trimmed text, required, max 80 → errors.field.required / errors.field.range
  let name = ""
  if (isBlank(source.name)) {
    fieldErrors.name = "errors.field.required"
  } else if (typeof source.name !== "string" && typeof source.name !== "number") {
    fieldErrors.name = "errors.field.required"
  } else {
    const trimmed = String(source.name).trim()
    if (!trimmed) {
      fieldErrors.name = "errors.field.required"
    } else if (trimmed.length > 80) {
      fieldErrors.name = "errors.field.range"
    } else {
      name = trimmed
    }
  }

  // speciesId: optional uuid (blank → null; otherwise lowercase) → errors.field.reference if not a uuid
  let speciesId: string | null = null
  if (!isBlank(source.speciesId)) {
    if (typeof source.speciesId === "string" && UUID.test(source.speciesId.trim())) {
      speciesId = source.speciesId.trim().toLowerCase()
    } else {
      fieldErrors.speciesId = "errors.field.reference"
    }
  }

  // growthStage: required enum → errors.field.required / errors.field.choice
  let growthStage: GrowthStage = "germination"
  if (isBlank(source.growthStage)) {
    fieldErrors.growthStage = "errors.field.required"
  } else if (
    typeof source.growthStage !== "string" ||
    !GROWTH_STAGES.includes(source.growthStage as GrowthStage)
  ) {
    fieldErrors.growthStage = "errors.field.choice"
  } else {
    growthStage = source.growthStage as GrowthStage
  }

  // weatherDependent: boolean (default false, accepts true/false/"true"/"false"/"on"/"off", missing → false)
  let weatherDependent = false
  if (
    source.weatherDependent === true ||
    source.weatherDependent === "true" ||
    source.weatherDependent === "on"
  ) {
    weatherDependent = true
  } else if (
    source.weatherDependent === false ||
    source.weatherDependent === "false" ||
    source.weatherDependent === "off" ||
    isBlank(source.weatherDependent)
  ) {
    weatherDependent = false
  } else {
    fieldErrors.weatherDependent = "errors.validation"
  }

  // notes: optional text max 500 → errors.field.range
  let notes: string | null = null
  if (!isBlank(source.notes)) {
    if (typeof source.notes === "string" || typeof source.notes === "number") {
      const trimmed = String(source.notes).trim()
      if (trimmed.length > 500) {
        fieldErrors.notes = "errors.field.range"
      } else {
        notes = trimmed
      }
    } else {
      fieldErrors.notes = "errors.field.range"
    }
  }

  // steps: must be an array (1..40); 0 steps → fieldErrors.steps = "errors.care.noSteps"; > 40 → fieldErrors.steps = "errors.field.range"
  const steps: CareStepValues[] = []
  if (!Array.isArray(source.steps)) {
    fieldErrors.steps = "errors.care.noSteps"
  } else {
    if (source.steps.length === 0) {
      fieldErrors.steps = "errors.care.noSteps"
    } else if (source.steps.length > 40) {
      fieldErrors.steps = "errors.field.range"
    }

    for (let i = 0; i < source.steps.length; i++) {
      const rawStep = source.steps[i]
      const step =
        typeof rawStep === "object" && rawStep !== null && !Array.isArray(rawStep)
          ? (rawStep as Record<string, unknown>)
          : {}

      // type: required enum → errors.field.required / errors.field.choice
      let stepType: CareStepType | null = null
      if (isBlank(step.type)) {
        fieldErrors[`steps.${i}.type`] = "errors.field.required"
      } else if (
        typeof step.type !== "string" ||
        !CARE_STEP_TYPES.includes(step.type as CareStepType)
      ) {
        fieldErrors[`steps.${i}.type`] = "errors.field.choice"
      } else {
        stepType = step.type as CareStepType
      }

      // startDay: required integer 0..730 → errors.field.required / errors.field.number / errors.field.range
      let startDay: number | null = null
      if (isBlank(step.startDay)) {
        fieldErrors[`steps.${i}.startDay`] = "errors.field.required"
      } else {
        const parsed = parseOptionalNumber(step.startDay, { integer: true, min: 0, max: 730 })
        if (isParseError(parsed)) {
          fieldErrors[`steps.${i}.startDay`] = parsed.error
        } else if (parsed === null) {
          fieldErrors[`steps.${i}.startDay`] = "errors.field.required"
        } else {
          startDay = parsed
        }
      }

      // endDay: optional integer 0..730, must be ≥ startDay → errors.field.number / errors.field.range / errors.care.endBeforeStart
      let endDay: number | null = null
      if (!isBlank(step.endDay)) {
        const parsed = parseOptionalNumber(step.endDay, { integer: true, min: 0, max: 730 })
        if (isParseError(parsed)) {
          fieldErrors[`steps.${i}.endDay`] = parsed.error
        } else if (parsed !== null) {
          endDay = parsed
          if (startDay !== null && endDay < startDay) {
            fieldErrors[`steps.${i}.endDay`] = "errors.care.endBeforeStart"
          }
        }
      }

      // everyDays: optional integer 1..365 (null = one-off) → errors.field.number / errors.field.range
      let everyDays: number | null = null
      if (!isBlank(step.everyDays)) {
        const parsed = parseOptionalNumber(step.everyDays, { integer: true, min: 1, max: 365 })
        if (isParseError(parsed)) {
          fieldErrors[`steps.${i}.everyDays`] = parsed.error
        } else {
          everyDays = parsed
        }
      }

      // method: optional enum for other types, required and restricted for irrigation
      let method: CareMethod | null = null
      if (stepType === "irrigation") {
        if (isBlank(step.method)) {
          fieldErrors[`steps.${i}.method`] = "errors.field.required"
        } else if (
          typeof step.method !== "string" ||
          !IRRIGATION_METHODS.includes(step.method as IrrigationMethod)
        ) {
          fieldErrors[`steps.${i}.method`] = "errors.field.choice"
        } else {
          method = step.method as CareMethod
        }
      } else if (!isBlank(step.method)) {
        if (
          typeof step.method !== "string" ||
          !CARE_METHODS.includes(step.method as CareMethod)
        ) {
          fieldErrors[`steps.${i}.method`] = "errors.field.choice"
        } else {
          method = step.method as CareMethod
        }
      }

      // materialId: optional reference, required when type = fertilization → errors.field.required / errors.field.reference
      let materialId: string | null = null
      if (stepType === "fertilization" && isBlank(step.materialId)) {
        fieldErrors[`steps.${i}.materialId`] = "errors.field.required"
      } else if (!isBlank(step.materialId)) {
        if (typeof step.materialId !== "string" || !UUID.test(step.materialId.trim())) {
          fieldErrors[`steps.${i}.materialId`] = "errors.field.reference"
        } else {
          materialId = step.materialId.trim().toLowerCase()
        }
      }

      // treatmentProtocolId: optional reference, required when type = treatment → errors.field.required / errors.field.reference
      let treatmentProtocolId: string | null = null
      if (stepType === "treatment" && isBlank(step.treatmentProtocolId)) {
        fieldErrors[`steps.${i}.treatmentProtocolId`] = "errors.field.required"
      } else if (!isBlank(step.treatmentProtocolId)) {
        if (
          typeof step.treatmentProtocolId !== "string" ||
          !UUID.test(step.treatmentProtocolId.trim())
        ) {
          fieldErrors[`steps.${i}.treatmentProtocolId`] = "errors.field.reference"
        } else {
          treatmentProtocolId = step.treatmentProtocolId.trim().toLowerCase()
        }
      }

      // quantity: optional number >0 ≤1 000 000, decimals: 3 → errors.field.number / errors.field.range / errors.field.decimals
      let quantity: number | null = null
      if (!isBlank(step.quantity)) {
        const parsed = parseOptionalNumber(step.quantity, {
          min: 0,
          max: 1_000_000,
          decimals: 3,
        })
        if (isParseError(parsed)) {
          fieldErrors[`steps.${i}.quantity`] = parsed.error
        } else if (parsed === null) {
          // blank handled above
        } else if (parsed <= 0) {
          fieldErrors[`steps.${i}.quantity`] = "errors.field.range"
        } else {
          quantity = parsed
        }
      }

      // quantityUnit: enum, required when quantity is given; orphan forbidden → errors.field.required / errors.field.choice / errors.care.unitWithoutQuantity
      let quantityUnit: CareQuantityUnit | null = null
      if (isBlank(step.quantityUnit)) {
        if (!isBlank(step.quantity)) {
          fieldErrors[`steps.${i}.quantityUnit`] = "errors.field.required"
        }
      } else if (
        typeof step.quantityUnit !== "string" ||
        !CARE_QUANTITY_UNITS.includes(step.quantityUnit as CareQuantityUnit)
      ) {
        fieldErrors[`steps.${i}.quantityUnit`] = "errors.field.choice"
      } else if (isBlank(step.quantity)) {
        fieldErrors[`steps.${i}.quantityUnit`] = "errors.care.unitWithoutQuantity"
      } else {
        quantityUnit = step.quantityUnit as CareQuantityUnit
      }

      // notes: optional text max 200 → errors.field.range
      let stepNotes: string | null = null
      if (!isBlank(step.notes)) {
        if (typeof step.notes === "string" || typeof step.notes === "number") {
          const trimmed = String(step.notes).trim()
          if (trimmed.length > 200) {
            fieldErrors[`steps.${i}.notes`] = "errors.field.range"
          } else {
            stepNotes = trimmed
          }
        } else {
          fieldErrors[`steps.${i}.notes`] = "errors.field.range"
        }
      }

      steps.push({
        position: i,
        type: stepType ?? "irrigation",
        startDay: startDay ?? 0,
        endDay,
        everyDays,
        method,
        materialId,
        treatmentProtocolId,
        quantity,
        quantityUnit,
        notes: stepNotes,
      })
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    name,
    speciesId,
    growthStage,
    weatherDependent,
    notes,
    steps,
  }
}
