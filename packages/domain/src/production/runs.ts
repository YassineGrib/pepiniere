import { ValidationError } from "../errors.ts"
import {
  AmbiguousNumberError,
  entryQtyToMilli,
  parseUserQuantity,
  roundHalfAwayFromZero,
  type BaseUnit,
} from "../stock/scaled.ts"
import { UNIT_DIMENSION, type Unit } from "../units.ts"

export const RUN_TYPES = ["sieving", "mixing"] as const
export type RunType = (typeof RUN_TYPES)[number]

export const RUN_STATUSES = ["pending_approval", "posted", "cancelled"] as const
export type RunStatus = (typeof RUN_STATUSES)[number]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

function validateQtyText(text: string): { error?: string; valueMilli?: bigint } {
  const trimmed = text.trim()
  if (!trimmed) {
    return { error: "errors.field.required" }
  }
  try {
    const milli = parseUserQuantity(trimmed, 3)
    if (milli <= 0n) {
      return { error: "errors.field.range", valueMilli: milli }
    }
    return { valueMilli: milli }
  } catch (err) {
    if (err instanceof AmbiguousNumberError) {
      return { error: "errors.field.ambiguousNumber" }
    }
    if (err instanceof RangeError) {
      if (err.message.startsWith("Too many decimal places")) {
        return { error: "errors.field.decimals" }
      }
      return { error: "errors.field.number" }
    }
    return { error: "errors.field.number" }
  }
}

function isValidIsoDate(value: string): boolean {
  if (!DATE_ISO.test(value)) return false
  const [yearStr, monthStr, dayStr] = value.split("-")
  const year = Number(yearStr)
  const month = Number(monthStr)
  const day = Number(dayStr)
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

export type MaterialLookupItem = {
  id?: string
  baseUnit: BaseUnit
}

export type MaterialLookup =
  | Map<string, MaterialLookupItem>
  | Record<string, MaterialLookupItem>
  | readonly (MaterialLookupItem & { id: string })[]

export function findMaterial(
  materials: MaterialLookup,
  id: string
): MaterialLookupItem | undefined {
  if (materials instanceof Map) {
    return materials.get(id) ?? materials.get(id.toLowerCase())
  }
  if (Array.isArray(materials)) {
    return materials.find((m) => m.id?.toLowerCase() === id.toLowerCase())
  }
  if (typeof materials === "object" && materials !== null) {
    const record = materials as Record<string, MaterialLookupItem>
    return record[id] ?? record[id.toLowerCase()]
  }
  return undefined
}

/**
 * Computes run output unit cost in micro-centimes per base unit.
 * Formula: roundHalfAwayFromZero(totalValueCentimes * 10^9, outputQtyMilli).
 */
export function runOutputCostMicro(
  totalValueCentimes: bigint,
  outputQtyMilli: bigint
): bigint {
  if (outputQtyMilli <= 0n) {
    throw new RangeError("Output quantity must be greater than zero")
  }
  return roundHalfAwayFromZero(totalValueCentimes * 1_000_000_000n, outputQtyMilli)
}

export type RecipeIngredientItem = {
  materialId: string
  quantityG: number
}

export type ExpectedIngredient = {
  materialId: string
  expectedMilli: bigint
}

/**
 * Scales recipe items proportionally to the batch size, rounding half-up at milli scale.
 * Σ recipe items g = recipe size.
 * expected_i = roundHalfAwayFromZero(quantityG_i * 1000 * batchSizeMilli, recipeSizeG * 1000).
 */
export function expectedIngredients(
  recipeItems: readonly RecipeIngredientItem[],
  batchSizeMilli: bigint
): ExpectedIngredient[] {
  if (recipeItems.length === 0 || batchSizeMilli <= 0n) {
    return recipeItems.map((item) => ({
      materialId: item.materialId,
      expectedMilli: 0n,
    }))
  }

  const recipeSizeG = recipeItems.reduce(
    (sum, item) => sum + BigInt(Math.round(item.quantityG)),
    0n
  )
  if (recipeSizeG === 0n) {
    return recipeItems.map((item) => ({
      materialId: item.materialId,
      expectedMilli: 0n,
    }))
  }

  const den = recipeSizeG * 1000n

  return recipeItems.map((item) => {
    const num = BigInt(Math.round(item.quantityG)) * 1000n * batchSizeMilli
    const expectedMilli = roundHalfAwayFromZero(num, den)
    return {
      materialId: item.materialId,
      expectedMilli,
    }
  })
}

export type OverConsumptionInputLine = {
  materialId?: string
  qtyMilli?: bigint
  actualMilli?: bigint
  expectedMilli?: bigint | null
}

/**
 * Returns true if the sum of actual quantities for any material in the recipe
 * exceeds that material's expected quantity.
 * Extra materials not in the recipe (expectedMilli null/undefined) are allowed
 * and do not count as over-consumption.
 */
export function isOverConsumption(
  inputs: readonly OverConsumptionInputLine[]
): boolean {
  const actualByMaterial = new Map<string, bigint>()
  const expectedByMaterial = new Map<string, bigint>()

  for (let i = 0; i < inputs.length; i++) {
    const line = inputs[i]!
    const actual = line.actualMilli ?? line.qtyMilli ?? 0n
    const key = line.materialId ? line.materialId.toLowerCase() : `__line_${i}`

    actualByMaterial.set(key, (actualByMaterial.get(key) ?? 0n) + actual)

    if (line.expectedMilli !== undefined && line.expectedMilli !== null) {
      expectedByMaterial.set(key, line.expectedMilli)
    }
  }

  for (const [key, expected] of expectedByMaterial) {
    const actual = actualByMaterial.get(key) ?? 0n
    if (actual > expected) {
      return true
    }
  }

  return false
}

export type SievingRunInputLine = {
  materialId?: unknown
  locationId?: unknown
  lotId?: unknown
  qty?: unknown
  quantity?: unknown
  unit?: unknown
  qtyMilli?: unknown
}

export type SievingRunInput = {
  runDate?: unknown
  inputs?: unknown
  outputMaterialId?: unknown
  outputLocationId?: unknown
  usableQty?: unknown
  usableQuantity?: unknown
  usableUnit?: unknown
  usableQtyMilli?: unknown
  outputQty?: unknown
  outputQtyMilli?: unknown
  notes?: unknown
}

export type SievingRunValues = {
  runDate: string
  inputs: {
    materialId: string
    locationId: string
    lotId: string | null
    qtyMilli: bigint
  }[]
  outputMaterialId: string
  outputLocationId: string
  usableQtyMilli: bigint
  wasteQtyMilli: bigint
  notes: string | null
}

/**
 * Normalizes and validates a sieving run.
 * Rules:
 * - output material != every input material (errors.production.sameMaterial)
 * - usable <= sum(inputs) (errors.production.outputExceedsInput)
 * - same dimension across inputs and output
 * - field error keys: inputs.<i>.<field> for run lines, plain field names otherwise
 */
export function normalizeSievingRun(
  input: unknown,
  materials: MaterialLookup
): SievingRunValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  // 1. runDate
  let runDate = ""
  if (isBlank(source.runDate)) {
    fieldErrors.runDate = "errors.field.required"
  } else {
    const str = String(source.runDate).trim()
    if (!isValidIsoDate(str)) {
      fieldErrors.runDate = "errors.field.date"
    } else {
      runDate = str
    }
  }

  // 2. notes
  let notes: string | null = null
  if (!isBlank(source.notes)) {
    const str = String(source.notes).trim()
    if (str.length > 500) {
      fieldErrors.notes = "errors.field.range"
    } else {
      notes = str || null
    }
  }

  // 3. outputMaterialId
  let outputMaterialId: string | null = null
  let outputMaterial: MaterialLookupItem | undefined
  if (isBlank(source.outputMaterialId)) {
    fieldErrors.outputMaterialId = "errors.field.required"
  } else if (
    typeof source.outputMaterialId === "string" &&
    UUID.test(source.outputMaterialId.trim())
  ) {
    outputMaterialId = source.outputMaterialId.trim().toLowerCase()
    outputMaterial = findMaterial(materials, outputMaterialId)
    if (!outputMaterial) {
      fieldErrors.outputMaterialId = "errors.field.reference"
    }
  } else {
    fieldErrors.outputMaterialId = "errors.field.reference"
  }

  // 4. outputLocationId
  let outputLocationId: string | null = null
  if (isBlank(source.outputLocationId)) {
    fieldErrors.outputLocationId = "errors.field.required"
  } else if (
    typeof source.outputLocationId === "string" &&
    UUID.test(source.outputLocationId.trim())
  ) {
    outputLocationId = source.outputLocationId.trim().toLowerCase()
  } else {
    fieldErrors.outputLocationId = "errors.field.reference"
  }

  // 5. inputs lines
  const rawInputs = source.inputs
  const parsedInputs: {
    materialId: string
    locationId: string
    lotId: string | null
    qtyMilli: bigint
  }[] = []
  let totalInputMilli = 0n

  if (!Array.isArray(rawInputs) || rawInputs.length === 0) {
    fieldErrors.inputs = "errors.field.required"
  } else {
    for (let i = 0; i < rawInputs.length; i++) {
      const line = rawInputs[i]
      if (typeof line !== "object" || line === null || Array.isArray(line)) {
        fieldErrors[`inputs.${i}.materialId`] = "errors.field.required"
        continue
      }
      const lineObj = line as Record<string, unknown>

      // Line materialId
      let lineMatId: string | null = null
      let lineMat: MaterialLookupItem | undefined
      if (isBlank(lineObj.materialId)) {
        fieldErrors[`inputs.${i}.materialId`] = "errors.field.required"
      } else if (
        typeof lineObj.materialId === "string" &&
        UUID.test(lineObj.materialId.trim())
      ) {
        lineMatId = lineObj.materialId.trim().toLowerCase()
        lineMat = findMaterial(materials, lineMatId)
        if (!lineMat) {
          fieldErrors[`inputs.${i}.materialId`] = "errors.field.reference"
        }
      } else {
        fieldErrors[`inputs.${i}.materialId`] = "errors.field.reference"
      }

      // Check sameMaterial: output material != every input material
      if (outputMaterialId && lineMatId && outputMaterialId === lineMatId) {
        fieldErrors.outputMaterialId = "errors.production.sameMaterial"
      }

      // Line locationId
      let lineLocId: string | null = null
      if (isBlank(lineObj.locationId)) {
        fieldErrors[`inputs.${i}.locationId`] = "errors.field.required"
      } else if (
        typeof lineObj.locationId === "string" &&
        UUID.test(lineObj.locationId.trim())
      ) {
        lineLocId = lineObj.locationId.trim().toLowerCase()
      } else {
        fieldErrors[`inputs.${i}.locationId`] = "errors.field.reference"
      }

      // Line lotId (optional)
      let lineLotId: string | null = null
      if (!isBlank(lineObj.lotId)) {
        if (
          typeof lineObj.lotId === "string" &&
          UUID.test(lineObj.lotId.trim())
        ) {
          lineLotId = lineObj.lotId.trim().toLowerCase()
        } else {
          fieldErrors[`inputs.${i}.lotId`] = "errors.field.reference"
        }
      }

      // Check dimension compatibility if material is found
      if (outputMaterial && lineMat) {
        if (UNIT_DIMENSION[lineMat.baseUnit] !== UNIT_DIMENSION[outputMaterial.baseUnit]) {
          fieldErrors[`inputs.${i}.materialId`] = "errors.stock.unitMismatch"
          fieldErrors.outputMaterialId = "errors.stock.unitMismatch"
        }
      }

      // Line quantity
      const hasQtyMilli = !isBlank(lineObj.qtyMilli)
      const rawQty = lineObj.qty ?? lineObj.quantity
      const hasQty = !isBlank(rawQty)
      let lineQtyMilli = 0n

      if (!hasQty && !hasQtyMilli) {
        fieldErrors[`inputs.${i}.qty`] = "errors.field.required"
      } else if (hasQtyMilli) {
        try {
          const v =
            typeof lineObj.qtyMilli === "bigint"
              ? lineObj.qtyMilli
              : BigInt(String(lineObj.qtyMilli).trim())
          if (v <= 0n) {
            fieldErrors[`inputs.${i}.qty`] = "errors.field.range"
          } else {
            lineQtyMilli = v
          }
        } catch {
          fieldErrors[`inputs.${i}.qty`] = "errors.field.number"
        }
      } else if (lineMat) {
        const rawUnit = (lineObj.unit as Unit) ?? lineMat.baseUnit
        try {
          lineQtyMilli = entryQtyToMilli(String(rawQty), rawUnit, lineMat.baseUnit)
          if (lineQtyMilli <= 0n) {
            fieldErrors[`inputs.${i}.qty`] = "errors.field.range"
          }
        } catch (error) {
          if (error instanceof ValidationError) {
            for (const [k, v] of Object.entries(error.fieldErrors)) {
              fieldErrors[`inputs.${i}.${k}`] = v
            }
          } else {
            fieldErrors[`inputs.${i}.qty`] = "errors.field.number"
          }
        }
      } else {
        // Material is missing or unknown: validate the qty text format directly
        const check = validateQtyText(String(rawQty))
        if (check.error) {
          fieldErrors[`inputs.${i}.qty`] = check.error
        }
      }

      if (lineMatId && lineLocId && lineQtyMilli > 0n) {
        parsedInputs.push({
          materialId: lineMatId,
          locationId: lineLocId,
          lotId: lineLotId,
          qtyMilli: lineQtyMilli,
        })
        totalInputMilli += lineQtyMilli
      }
    }
  }

  // 6. Usable quantity parsing
  const rawUsable =
    source.usableQty ??
    source.usableQuantity ??
    source.outputQty
  const hasUsableQtyMilli = !isBlank(source.usableQtyMilli ?? source.outputQtyMilli)
  const hasUsableQty = !isBlank(rawUsable)
  let usableQtyMilli = 0n

  if (!hasUsableQty && !hasUsableQtyMilli) {
    fieldErrors.usableQty = "errors.field.required"
  } else if (hasUsableQtyMilli) {
    const rawVal = source.usableQtyMilli ?? source.outputQtyMilli
    try {
      const v =
        typeof rawVal === "bigint" ? rawVal : BigInt(String(rawVal).trim())
      if (v <= 0n) {
        fieldErrors.usableQty = "errors.field.range"
      } else {
        usableQtyMilli = v
      }
    } catch {
      fieldErrors.usableQty = "errors.field.number"
    }
  } else if (outputMaterial) {
    const rawUnit =
      (source.usableUnit as Unit) ??
      (source.outputUnit as Unit) ??
      (source.unit as Unit) ??
      outputMaterial.baseUnit
    try {
      usableQtyMilli = entryQtyToMilli(
        String(rawUsable),
        rawUnit,
        outputMaterial.baseUnit
      )
      if (usableQtyMilli <= 0n) {
        fieldErrors.usableQty = "errors.field.range"
      }
    } catch (error) {
      if (error instanceof ValidationError) {
        for (const [k, v] of Object.entries(error.fieldErrors)) {
          fieldErrors[k === "qty" ? "usableQty" : k] = v
        }
      } else {
        fieldErrors.usableQty = "errors.field.number"
      }
    }
  } else {
    // Output material is missing or unknown: validate the usable qty text format directly
    const check = validateQtyText(String(rawUsable))
    if (check.error) {
      fieldErrors.usableQty = check.error
    }
  }

  // 7. Check usable <= sum(inputs)
  if (usableQtyMilli > 0n && totalInputMilli > 0n && usableQtyMilli > totalInputMilli) {
    fieldErrors.usableQty = "errors.production.outputExceedsInput"
  }

  if (
    Object.keys(fieldErrors).length > 0 ||
    !runDate ||
    !outputMaterialId ||
    !outputLocationId
  ) {
    throw new ValidationError(fieldErrors)
  }

  const wasteQtyMilli = totalInputMilli - usableQtyMilli

  return {
    runDate,
    inputs: parsedInputs,
    outputMaterialId,
    outputLocationId,
    usableQtyMilli,
    wasteQtyMilli,
    notes,
  }
}

export type RecipeLike = {
  id?: string
  status?: string
  expectedLossPct?: number | null
  items: readonly RecipeIngredientItem[]
}

export type MixingRunInputLine = {
  materialId?: unknown
  locationId?: unknown
  lotId?: unknown
  qty?: unknown
  quantity?: unknown
  unit?: unknown
  qtyMilli?: unknown
  expectedMilli?: unknown
}

export type MixingRunInput = {
  runDate?: unknown
  recipeId?: unknown
  batchSize?: unknown
  batchSizeKg?: unknown
  batchSizeUnit?: unknown
  batchSizeMilli?: unknown
  inputs?: unknown
  outputMaterialId?: unknown
  outputLocationId?: unknown
  outputQty?: unknown
  outputQtyMilli?: unknown
  outputUnit?: unknown
  notes?: unknown
}

export type MixingRunValues = {
  runDate: string
  recipeId: string
  batchSizeMilli: bigint
  inputs: {
    materialId: string
    locationId: string
    lotId: string | null
    qtyMilli: bigint
    expectedMilli: bigint | null
  }[]
  outputMaterialId: string
  outputLocationId: string
  outputQtyMilli: bigint
  wasteQtyMilli: bigint
  notes: string | null
  isOverConsumption: boolean
}

/**
 * Normalizes and validates a mixing run.
 * Rules:
 * - recipe approved else errors.production.recipeNotApproved
 * - inputs prefilled with expectedMilli and scaled from batch size
 * - default mixing output = sum(actual inputs) * (1 - expectedLossPct/100), half-up at milli
 * - output material != every input material (errors.production.sameMaterial)
 * - outputQty <= sum(actual inputs) (errors.production.outputExceedsInput)
 * - field error keys: inputs.<i>.<field> for run lines, plain field names otherwise
 */
export function normalizeMixingRun(
  input: unknown,
  materials: MaterialLookup,
  recipe: RecipeLike | null
): MixingRunValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  // 1. Recipe validation
  let recipeId: string | null = null
  if (!recipe) {
    fieldErrors.recipeId = "errors.field.required"
  } else {
    if (recipe.status && recipe.status !== "approved") {
      fieldErrors.recipeId = "errors.production.recipeNotApproved"
    }
    if (recipe.items.length === 0) {
      fieldErrors.recipeId = "errors.production.recipeNotApproved"
    }
    if (!isBlank(source.recipeId)) {
      if (
        typeof source.recipeId === "string" &&
        UUID.test(source.recipeId.trim())
      ) {
        recipeId = source.recipeId.trim().toLowerCase()
      } else {
        fieldErrors.recipeId = "errors.field.reference"
      }
    } else if (recipe.id) {
      recipeId = recipe.id
    }
  }

  // 2. runDate
  let runDate = ""
  if (isBlank(source.runDate)) {
    fieldErrors.runDate = "errors.field.required"
  } else {
    const str = String(source.runDate).trim()
    if (!isValidIsoDate(str)) {
      fieldErrors.runDate = "errors.field.date"
    } else {
      runDate = str
    }
  }

  // 3. notes
  let notes: string | null = null
  if (!isBlank(source.notes)) {
    const str = String(source.notes).trim()
    if (str.length > 500) {
      fieldErrors.notes = "errors.field.range"
    } else {
      notes = str || null
    }
  }

  // 4. batchSize parsing (mass, default kg -> baseUnit g)
  let batchSizeMilli = 0n
  const rawBatchSize = source.batchSize ?? source.batchSizeKg
  const hasBatchSizeMilli = !isBlank(source.batchSizeMilli)
  const hasBatchSize = !isBlank(rawBatchSize)

  if (!hasBatchSize && !hasBatchSizeMilli) {
    fieldErrors.batchSize = "errors.field.required"
  } else if (hasBatchSizeMilli) {
    try {
      const v =
        typeof source.batchSizeMilli === "bigint"
          ? source.batchSizeMilli
          : BigInt(String(source.batchSizeMilli).trim())
      if (v <= 0n) {
        fieldErrors.batchSize = "errors.field.range"
      } else {
        batchSizeMilli = v
      }
    } catch {
      fieldErrors.batchSize = "errors.field.number"
    }
  } else {
    const unit = (source.batchSizeUnit as Unit) ?? (source.unit as Unit) ?? "kg"
    try {
      batchSizeMilli = entryQtyToMilli(String(rawBatchSize), unit, "g")
      if (batchSizeMilli <= 0n) {
        fieldErrors.batchSize = "errors.field.range"
      }
    } catch (error) {
      if (error instanceof ValidationError) {
        fieldErrors.batchSize = error.fieldErrors.qty ?? "errors.field.number"
      } else {
        fieldErrors.batchSize = "errors.field.number"
      }
    }
  }

  // 5. Compute expected ingredients from recipe and batchSizeMilli
  const expectedMap = new Map<string, bigint>()
  if (recipe && recipe.items.length > 0 && batchSizeMilli > 0n) {
    const scaled = expectedIngredients(recipe.items, batchSizeMilli)
    for (const item of scaled) {
      expectedMap.set(item.materialId.toLowerCase(), item.expectedMilli)
    }
  }

  // 6. outputMaterialId & outputLocationId
  let outputMaterialId: string | null = null
  let outputMaterial: MaterialLookupItem | undefined
  if (isBlank(source.outputMaterialId)) {
    fieldErrors.outputMaterialId = "errors.field.required"
  } else if (
    typeof source.outputMaterialId === "string" &&
    UUID.test(source.outputMaterialId.trim())
  ) {
    outputMaterialId = source.outputMaterialId.trim().toLowerCase()
    outputMaterial = findMaterial(materials, outputMaterialId)
    if (!outputMaterial) {
      fieldErrors.outputMaterialId = "errors.field.reference"
    }
  } else {
    fieldErrors.outputMaterialId = "errors.field.reference"
  }

  let outputLocationId: string | null = null
  if (isBlank(source.outputLocationId)) {
    fieldErrors.outputLocationId = "errors.field.required"
  } else if (
    typeof source.outputLocationId === "string" &&
    UUID.test(source.outputLocationId.trim())
  ) {
    outputLocationId = source.outputLocationId.trim().toLowerCase()
  } else {
    fieldErrors.outputLocationId = "errors.field.reference"
  }

  // 7. Inputs
  const rawInputs = source.inputs
  const parsedInputs: {
    materialId: string
    locationId: string
    lotId: string | null
    qtyMilli: bigint
    expectedMilli: bigint | null
  }[] = []
  let totalInputMilli = 0n

  if (!Array.isArray(rawInputs) || rawInputs.length === 0) {
    fieldErrors.inputs = "errors.field.required"
  } else {
    for (let i = 0; i < rawInputs.length; i++) {
      const line = rawInputs[i]
      if (typeof line !== "object" || line === null || Array.isArray(line)) {
        fieldErrors[`inputs.${i}.materialId`] = "errors.field.required"
        continue
      }
      const lineObj = line as Record<string, unknown>

      // Line materialId
      let lineMatId: string | null = null
      let lineMat: MaterialLookupItem | undefined
      if (isBlank(lineObj.materialId)) {
        fieldErrors[`inputs.${i}.materialId`] = "errors.field.required"
      } else if (
        typeof lineObj.materialId === "string" &&
        UUID.test(lineObj.materialId.trim())
      ) {
        lineMatId = lineObj.materialId.trim().toLowerCase()
        lineMat = findMaterial(materials, lineMatId)
        if (!lineMat) {
          fieldErrors[`inputs.${i}.materialId`] = "errors.field.reference"
        }
      } else {
        fieldErrors[`inputs.${i}.materialId`] = "errors.field.reference"
      }

      // Check sameMaterial: output != input
      if (outputMaterialId && lineMatId && outputMaterialId === lineMatId) {
        fieldErrors.outputMaterialId = "errors.production.sameMaterial"
      }

      // Line locationId
      let lineLocId: string | null = null
      if (isBlank(lineObj.locationId)) {
        fieldErrors[`inputs.${i}.locationId`] = "errors.field.required"
      } else if (
        typeof lineObj.locationId === "string" &&
        UUID.test(lineObj.locationId.trim())
      ) {
        lineLocId = lineObj.locationId.trim().toLowerCase()
      } else {
        fieldErrors[`inputs.${i}.locationId`] = "errors.field.reference"
      }

      // Line lotId (optional)
      let lineLotId: string | null = null
      if (!isBlank(lineObj.lotId)) {
        if (
          typeof lineObj.lotId === "string" &&
          UUID.test(lineObj.lotId.trim())
        ) {
          lineLotId = lineObj.lotId.trim().toLowerCase()
        } else {
          fieldErrors[`inputs.${i}.lotId`] = "errors.field.reference"
        }
      }

      // Line quantity
      const hasQtyMilli = !isBlank(lineObj.qtyMilli)
      const rawQty = lineObj.qty ?? lineObj.quantity
      const hasQty = !isBlank(rawQty)
      let lineQtyMilli = 0n

      if (!hasQty && !hasQtyMilli) {
        fieldErrors[`inputs.${i}.qty`] = "errors.field.required"
      } else if (hasQtyMilli) {
        try {
          const v =
            typeof lineObj.qtyMilli === "bigint"
              ? lineObj.qtyMilli
              : BigInt(String(lineObj.qtyMilli).trim())
          if (v <= 0n) {
            fieldErrors[`inputs.${i}.qty`] = "errors.field.range"
          } else {
            lineQtyMilli = v
          }
        } catch {
          fieldErrors[`inputs.${i}.qty`] = "errors.field.number"
        }
      } else if (lineMat) {
        const rawUnit = (lineObj.unit as Unit) ?? lineMat.baseUnit
        try {
          lineQtyMilli = entryQtyToMilli(String(rawQty), rawUnit, lineMat.baseUnit)
          if (lineQtyMilli <= 0n) {
            fieldErrors[`inputs.${i}.qty`] = "errors.field.range"
          }
        } catch (error) {
          if (error instanceof ValidationError) {
            for (const [k, v] of Object.entries(error.fieldErrors)) {
              fieldErrors[`inputs.${i}.${k}`] = v
            }
          } else {
            fieldErrors[`inputs.${i}.qty`] = "errors.field.number"
          }
        }
      } else {
        // Material is missing or unknown: validate the qty text format directly
        const check = validateQtyText(String(rawQty))
        if (check.error) {
          fieldErrors[`inputs.${i}.qty`] = check.error
        }
      }

      const expectedMilli =
        lineMatId && expectedMap.has(lineMatId)
          ? (expectedMap.get(lineMatId) ?? null)
          : null

      if (lineMatId && lineLocId && lineQtyMilli > 0n) {
        parsedInputs.push({
          materialId: lineMatId,
          locationId: lineLocId,
          lotId: lineLotId,
          qtyMilli: lineQtyMilli,
          expectedMilli,
        })
        totalInputMilli += lineQtyMilli
      }
    }
  }

  // 8. Output quantity
  const hasOutputQtyMilli = !isBlank(source.outputQtyMilli)
  const hasOutputQty = !isBlank(source.outputQty)
  let outputQtyMilli = 0n

  if (hasOutputQtyMilli) {
    try {
      const v =
        typeof source.outputQtyMilli === "bigint"
          ? source.outputQtyMilli
          : BigInt(String(source.outputQtyMilli).trim())
      if (v <= 0n) {
        fieldErrors.outputQty = "errors.field.range"
      } else {
        outputQtyMilli = v
      }
    } catch {
      fieldErrors.outputQty = "errors.field.number"
    }
  } else if (hasOutputQty && outputMaterial) {
    const rawUnit =
      (source.outputUnit as Unit) ??
      (source.unit as Unit) ??
      outputMaterial.baseUnit
    try {
      outputQtyMilli = entryQtyToMilli(
        String(source.outputQty),
        rawUnit,
        outputMaterial.baseUnit
      )
      if (outputQtyMilli <= 0n) {
        fieldErrors.outputQty = "errors.field.range"
      }
    } catch (error) {
      if (error instanceof ValidationError) {
        for (const [k, v] of Object.entries(error.fieldErrors)) {
          fieldErrors[k === "qty" ? "outputQty" : k] = v
        }
      } else {
        fieldErrors.outputQty = "errors.field.number"
      }
    }
  } else if (hasOutputQty) {
    // Output material is missing or unknown: validate outputQty text format directly
    const check = validateQtyText(String(source.outputQty))
    if (check.error) {
      fieldErrors.outputQty = check.error
    }
  } else if (totalInputMilli > 0n) {
    // Default mixing output = Σ actual inputs × (1 − expectedLossPct/100), half-up at milli
    const lossPct = recipe?.expectedLossPct ?? 0
    if (lossPct > 0) {
      const lossBps = BigInt(Math.round(lossPct * 100))
      outputQtyMilli = roundHalfAwayFromZero(
        totalInputMilli * (10_000n - lossBps),
        10_000n
      )
    } else {
      outputQtyMilli = totalInputMilli
    }
  }

  if (outputQtyMilli > 0n && totalInputMilli > 0n && outputQtyMilli > totalInputMilli) {
    fieldErrors.outputQty = "errors.production.outputExceedsInput"
  }

  if (
    Object.keys(fieldErrors).length > 0 ||
    !runDate ||
    !recipeId ||
    !outputMaterialId ||
    !outputLocationId
  ) {
    throw new ValidationError(fieldErrors)
  }

  const wasteQtyMilli = totalInputMilli - outputQtyMilli
  const overConsumed = isOverConsumption(parsedInputs)

  return {
    runDate,
    recipeId,
    batchSizeMilli,
    inputs: parsedInputs,
    outputMaterialId,
    outputLocationId,
    outputQtyMilli,
    wasteQtyMilli,
    notes,
    isOverConsumption: overConsumed,
  }
}
