import { ValidationError } from "./errors.ts"
import { isBlank, isParseError, parseOptionalNumber } from "./catalogs/parse.ts"
import { fromBase, toBase } from "./units.ts"

export const RECIPE_STATUSES = ["draft", "approved", "archived"] as const
export type RecipeStatus = (typeof RECIPE_STATUSES)[number]

export const FERTILIZER_STAGES = ["during_mixing", "after_mixing", "none"] as const
export type FertilizerStage = (typeof FERTILIZER_STAGES)[number]

export type RecipeItemValues = {
  materialId: string
  quantityG: number
  position: number
}

export type RecipeValues = {
  name: string
  fertilizerStage: (typeof FERTILIZER_STAGES)[number]
  expectedLossPct: number | null
  speciesId: string | null
  notes: string | null
  items: RecipeItemValues[]
}

export const RECIPE_FIELDS = [
  "name",
  "fertilizerStage",
  "expectedLossPct",
  "speciesId",
  "notes",
  "items.materialId",
  "items.quantityKg",
] as const

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function normalizeRecipe(input: unknown): RecipeValues {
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

  // fertilizerStage: required enum → errors.field.required / errors.field.choice
  let fertilizerStage: (typeof FERTILIZER_STAGES)[number] = "none"
  if (isBlank(source.fertilizerStage)) {
    fieldErrors.fertilizerStage = "errors.field.required"
  } else if (
    typeof source.fertilizerStage !== "string" ||
    !FERTILIZER_STAGES.includes(source.fertilizerStage as (typeof FERTILIZER_STAGES)[number])
  ) {
    fieldErrors.fertilizerStage = "errors.field.choice"
  } else {
    fertilizerStage = source.fertilizerStage as (typeof FERTILIZER_STAGES)[number]
  }

  // expectedLossPct: optional number 0..50 (French comma ok) → errors.field.number / errors.field.range
  let expectedLossPct: number | null = null
  if (!isBlank(source.expectedLossPct)) {
    const parsed = parseOptionalNumber(source.expectedLossPct, { min: 0, max: 50, decimals: 2 })
    if (isParseError(parsed)) {
      fieldErrors.expectedLossPct = parsed.error
    } else {
      expectedLossPct = parsed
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

  // items: must be an array; 0 items → fieldErrors.items = "errors.recipe.noItems"; more than 30 → fieldErrors.items = "errors.field.range"
  const items: RecipeItemValues[] = []
  if (!Array.isArray(source.items)) {
    fieldErrors.items = "errors.recipe.noItems"
  } else {
    if (source.items.length === 0) {
      fieldErrors.items = "errors.recipe.noItems"
    } else if (source.items.length > 30) {
      fieldErrors.items = "errors.field.range"
    }

    const seenMaterials = new Set<string>()
    for (let i = 0; i < source.items.length; i++) {
      const rawItem = source.items[i]
      const item =
        typeof rawItem === "object" && rawItem !== null && !Array.isArray(rawItem)
          ? (rawItem as Record<string, unknown>)
          : {}

      let itemMaterialId: string | null = null
      let itemQuantityG: number | null = null

      // materialId validation
      if (isBlank(item.materialId)) {
        fieldErrors[`items.${i}.materialId`] = "errors.field.required"
      } else if (typeof item.materialId !== "string" || !UUID.test(item.materialId.trim())) {
        fieldErrors[`items.${i}.materialId`] = "errors.field.reference"
      } else {
        const normId = item.materialId.trim().toLowerCase()
        if (seenMaterials.has(normId)) {
          fieldErrors[`items.${i}.materialId`] = "errors.recipe.duplicateMaterial"
        } else {
          seenMaterials.add(normId)
          itemMaterialId = normId
        }
      }

      // quantityKg validation
      if (isBlank(item.quantityKg)) {
        fieldErrors[`items.${i}.quantityKg`] = "errors.field.required"
      } else {
        const parsedKg = parseOptionalNumber(item.quantityKg, { min: 0, max: 100000, decimals: 6 })
        if (isParseError(parsedKg)) {
          fieldErrors[`items.${i}.quantityKg`] = parsedKg.error
        } else if (parsedKg === null) {
          fieldErrors[`items.${i}.quantityKg`] = "errors.field.required"
        } else if (parsedKg <= 0) {
          fieldErrors[`items.${i}.quantityKg`] = "errors.field.range"
        } else {
          itemQuantityG = toBase(parsedKg, "kg")
        }
      }

      if (itemMaterialId !== null && itemQuantityG !== null) {
        items.push({
          materialId: itemMaterialId,
          quantityG: itemQuantityG,
          position: i,
        })
      }
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    name,
    fertilizerStage,
    expectedLossPct,
    speciesId,
    notes,
    items,
  }
}

export function batchSizeKg(items: { quantityG: number }[]): number {
  const sumG = items.reduce((acc, it) => acc + it.quantityG, 0)
  return fromBase(sumG, "kg")
}

export function canEdit(status: RecipeStatus): boolean {
  return status === "draft"
}
