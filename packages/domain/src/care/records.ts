import { CARE_STEP_TYPES, type CareStepType } from "../care-programs.ts"
import { isValidIsoDate } from "../dates.ts"
import { ValidationError } from "../errors.ts"
import {
  AmbiguousNumberError,
  entryQtyToMilli,
  parseUserQuantity,
  type BaseUnit,
} from "../stock/scaled.ts"
import { UNIT_DIMENSION, type Unit } from "../units.ts"

export const CARE_WAGE_TASK_MAP = {
  irrigation: "irrigation",
  fertilization: "treatment",
  treatment: "treatment",
  weeding: "weeding",
  root_pruning: "misc",
} as const

export type CareWageTask = (typeof CARE_WAGE_TASK_MAP)[CareStepType]

/**
 * Maps a care step type to its corresponding wage task category.
 * irrigation → irrigation
 * fertilization → treatment
 * treatment → treatment
 * weeding → weeding
 * root_pruning → misc
 */
export function careWageTask(type: CareStepType | string): CareWageTask {
  if (type in CARE_WAGE_TASK_MAP) {
    return CARE_WAGE_TASK_MAP[type as CareStepType]
  }
  throw new RangeError(`Unknown care step type "${type}"`)
}

export type BatchSachetsInput = {
  batchId: string
  sachets: number
}

export type BatchShare = {
  batchId: string
  shareMicro: bigint
}

const TOTAL_MICRO = 1_000_000n

/**
 * Splits shares among batches proportionally to their sachet count.
 * Returns micro shares (millionths) summing to exactly 1 000 000 using the
 * largest remainder method (Hare-Niemeyer). Ties are broken by earlier index.
 *
 * Rules:
 * - [600, 400] → [600000n, 400000n]
 * - [1, 1, 1] → [333334n, 333333n, 333333n]
 * - All zero sachets → equal split among batches
 */
export function splitShares(
  sachetsByBatch: ReadonlyArray<BatchSachetsInput>
): BatchShare[] {
  const n = sachetsByBatch.length
  if (n === 0) return []
  if (n === 1) {
    const first = sachetsByBatch[0]
    return first ? [{ batchId: first.batchId, shareMicro: TOTAL_MICRO }] : []
  }

  let totalSachets = 0
  for (const item of sachetsByBatch) {
    if (item.sachets > 0) {
      totalSachets += item.sachets
    }
  }

  if (totalSachets === 0) {
    const bigN = BigInt(n)
    const baseShare = TOTAL_MICRO / bigN
    const remainder = Number(TOTAL_MICRO % bigN)
    return sachetsByBatch.map((item, index) => ({
      batchId: item.batchId,
      shareMicro: baseShare + (index < remainder ? 1n : 0n),
    }))
  }

  const totalBig = BigInt(totalSachets)
  type Intermediate = {
    index: number
    batchId: string
    base: bigint
    rem: bigint
  }

  const items: Intermediate[] = []
  let sumBase = 0n

  for (let i = 0; i < n; i++) {
    const item = sachetsByBatch[i]
    if (!item) continue
    const s = item.sachets > 0 ? BigInt(item.sachets) : 0n
    const numerator = s * TOTAL_MICRO
    const base = numerator / totalBig
    const rem = numerator % totalBig
    sumBase += base
    items.push({
      index: i,
      batchId: item.batchId,
      base,
      rem,
    })
  }

  const deficit = Number(TOTAL_MICRO - sumBase)

  const sorted = [...items].sort((a, b) => {
    if (b.rem !== a.rem) {
      return b.rem > a.rem ? 1 : -1
    }
    return a.index - b.index
  })

  const bonusIndices = new Set<number>()
  for (let i = 0; i < deficit && i < sorted.length; i++) {
    const entry = sorted[i]
    if (entry) {
      bonusIndices.add(entry.index)
    }
  }

  return items.map((item) => ({
    batchId: item.batchId,
    shareMicro: item.base + (bonusIndices.has(item.index) ? 1n : 0n),
  }))
}

export type CareRecordMaterialLine = {
  materialId: string
  locationId: string
  lotId: string | null
  qtyMilli: bigint
  unit: Unit
}

export type CareRecordMaterialRef = {
  baseUnit?: BaseUnit
  tracksLots?: boolean
}

export type CareRecordRefs = {
  materials?:
    | ReadonlyMap<string, CareRecordMaterialRef>
    | Record<string, CareRecordMaterialRef>
}

export type CareRecordValues = {
  recordDate: string
  type: CareStepType
  batchIds: string[]
  taskIds: string[]
  waterLitresMilli: bigint | null
  materials: CareRecordMaterialLine[]
  labor: unknown | null
  notes: string | null
  idempotencyKey: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const VALID_UNITS: readonly Unit[] = ["g", "kg", "t", "ml", "l", "unit"] as const

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

function findMaterialRef(
  materials:
    | ReadonlyMap<string, CareRecordMaterialRef>
    | Record<string, CareRecordMaterialRef>,
  id: string
): CareRecordMaterialRef | undefined {
  if (materials instanceof Map) {
    return materials.get(id) ?? materials.get(id.toLowerCase())
  }
  if (typeof materials === "object" && materials !== null) {
    const rec = materials as Record<string, CareRecordMaterialRef>
    return rec[id] ?? rec[id.toLowerCase()]
  }
  return undefined
}

/**
 * Normalizes and validates a care record input.
 * Collects all errors and throws a single ValidationError.
 *
 * Rules:
 * - recordDate: required ISO date YYYY-MM-DD
 * - type: required in CARE_STEP_TYPES
 * - batchIds: uuid[] 1..200 unique
 * - taskIds: uuid[] unique (optional, defaults to [])
 * - waterLitres: optional user quantity ≥ 0 (3 decimals, stored as milli-litres bigint)
 * - materials: array of lines [{ materialId, locationId, lotId?, qty, unit }]
 * - labor: optional (pass-through for the wage engine)
 * - notes: optional string ≤ 500 characters
 * - idempotencyKey: required string ≤ 100 characters
 */
export function normalizeCareRecord(
  input: unknown,
  refs?: CareRecordRefs
): CareRecordValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  // 1. recordDate
  let recordDate = ""
  if (isBlank(source.recordDate)) {
    fieldErrors.recordDate = "errors.field.required"
  } else {
    const str = String(source.recordDate).trim()
    if (!isValidIsoDate(str)) {
      fieldErrors.recordDate = "errors.field.date"
    } else {
      recordDate = str
    }
  }

  // 2. type
  let type: CareStepType = "irrigation"
  if (isBlank(source.type)) {
    fieldErrors.type = "errors.field.required"
  } else if (
    typeof source.type !== "string" ||
    !CARE_STEP_TYPES.includes(source.type as CareStepType)
  ) {
    fieldErrors.type = "errors.field.choice"
  } else {
    type = source.type as CareStepType
  }

  // 3. batchIds: 1..200 unique UUIDs
  const batchIds: string[] = []
  if (source.batchIds === undefined || source.batchIds === null) {
    fieldErrors.batchIds = "errors.field.required"
  } else if (!Array.isArray(source.batchIds)) {
    fieldErrors.batchIds = "errors.field.required"
  } else if (source.batchIds.length === 0) {
    fieldErrors.batchIds = "errors.field.required"
  } else if (source.batchIds.length > 200) {
    fieldErrors.batchIds = "errors.field.range"
  } else {
    const seenBatches = new Set<string>()
    let hasDuplicateBatch = false
    for (let i = 0; i < source.batchIds.length; i++) {
      const raw = source.batchIds[i]
      if (isBlank(raw)) {
        fieldErrors[`batchIds.${i}`] = "errors.field.required"
        continue
      }
      const str = String(raw).trim()
      if (!UUID.test(str)) {
        fieldErrors[`batchIds.${i}`] = "errors.field.reference"
        continue
      }
      const id = str.toLowerCase()
      if (seenBatches.has(id)) {
        hasDuplicateBatch = true
        fieldErrors[`batchIds.${i}`] = "errors.field.duplicate"
      } else {
        seenBatches.add(id)
        batchIds.push(id)
      }
    }
    if (hasDuplicateBatch) {
      fieldErrors.batchIds = "errors.field.duplicate"
    }
  }

  // 4. taskIds: optional array of unique UUIDs
  const taskIds: string[] = []
  if (source.taskIds !== undefined && source.taskIds !== null) {
    if (!Array.isArray(source.taskIds)) {
      fieldErrors.taskIds = "errors.validation"
    } else {
      const seenTasks = new Set<string>()
      let hasDuplicateTask = false
      for (let i = 0; i < source.taskIds.length; i++) {
        const raw = source.taskIds[i]
        if (isBlank(raw)) {
          fieldErrors[`taskIds.${i}`] = "errors.field.required"
          continue
        }
        const str = String(raw).trim()
        if (!UUID.test(str)) {
          fieldErrors[`taskIds.${i}`] = "errors.field.reference"
          continue
        }
        const id = str.toLowerCase()
        if (seenTasks.has(id)) {
          hasDuplicateTask = true
          fieldErrors[`taskIds.${i}`] = "errors.field.duplicate"
        } else {
          seenTasks.add(id)
          taskIds.push(id)
        }
      }
      if (hasDuplicateTask) {
        fieldErrors.taskIds = "errors.field.duplicate"
      }
    }
  }

  // 5. waterLitres: optional user quantity ≥ 0 (3 decimals; stored as milli-litres bigint)
  let waterLitresMilli: bigint | null = null
  const rawWater = source.waterLitres ?? source.waterLitresMilli
  if (!isBlank(rawWater)) {
    if (typeof rawWater === "bigint") {
      if (rawWater < 0n) {
        fieldErrors.waterLitres = "errors.field.range"
      } else {
        waterLitresMilli = rawWater
      }
    } else {
      const text =
        typeof rawWater === "number" ? String(rawWater) : String(rawWater).trim()
      try {
        const milli = parseUserQuantity(text, 3)
        if (milli < 0n) {
          fieldErrors.waterLitres = "errors.field.range"
        } else {
          waterLitresMilli = milli
        }
      } catch (err) {
        if (err instanceof AmbiguousNumberError) {
          fieldErrors.waterLitres = "errors.field.ambiguousNumber"
        } else if (
          err instanceof RangeError &&
          err.message.startsWith("Too many decimal places")
        ) {
          fieldErrors.waterLitres = "errors.field.decimals"
        } else {
          fieldErrors.waterLitres = "errors.field.number"
        }
      }
    }
  }

  // 6. materials: optional array of lines [{ materialId, locationId, lotId?, qty, unit }]
  const materials: CareRecordMaterialLine[] = []
  const rawMaterials = source.materials
  if (rawMaterials !== undefined && rawMaterials !== null) {
    if (!Array.isArray(rawMaterials)) {
      fieldErrors.materials = "errors.validation"
    } else {
      for (let i = 0; i < rawMaterials.length; i++) {
        const rawLine = rawMaterials[i]
        if (
          typeof rawLine !== "object" ||
          rawLine === null ||
          Array.isArray(rawLine)
        ) {
          fieldErrors[`materials.${i}.form`] = "errors.validation"
          continue
        }
        const line = rawLine as Record<string, unknown>

        // materialId
        let lineMatId: string | null = null
        if (isBlank(line.materialId)) {
          fieldErrors[`materials.${i}.materialId`] = "errors.field.required"
        } else if (
          typeof line.materialId === "string" &&
          UUID.test(line.materialId.trim())
        ) {
          lineMatId = line.materialId.trim().toLowerCase()
        } else {
          fieldErrors[`materials.${i}.materialId`] = "errors.field.reference"
        }

        // locationId
        let lineLocId: string | null = null
        if (isBlank(line.locationId)) {
          fieldErrors[`materials.${i}.locationId`] = "errors.field.required"
        } else if (
          typeof line.locationId === "string" &&
          UUID.test(line.locationId.trim())
        ) {
          lineLocId = line.locationId.trim().toLowerCase()
        } else {
          fieldErrors[`materials.${i}.locationId`] = "errors.field.reference"
        }

        const matRef =
          lineMatId && refs?.materials
            ? findMaterialRef(refs.materials, lineMatId)
            : undefined

        if (refs?.materials && lineMatId && !matRef) {
          fieldErrors[`materials.${i}.materialId`] = "errors.field.reference"
        }

        // lotId
        let lineLotId: string | null = null
        if (!isBlank(line.lotId)) {
          if (
            typeof line.lotId === "string" &&
            UUID.test(line.lotId.trim())
          ) {
            lineLotId = line.lotId.trim().toLowerCase()
          } else {
            fieldErrors[`materials.${i}.lotId`] = "errors.field.reference"
          }
        } else if (matRef?.tracksLots) {
          fieldErrors[`materials.${i}.lotId`] = "errors.stock.lotRequired"
        }

        // unit
        let lineUnit: Unit | null = null
        const rawUnit = line.unit
        if (isBlank(rawUnit)) {
          fieldErrors[`materials.${i}.unit`] = "errors.field.required"
        } else if (
          typeof rawUnit !== "string" ||
          !VALID_UNITS.includes(rawUnit as Unit)
        ) {
          fieldErrors[`materials.${i}.unit`] = "errors.field.choice"
        } else {
          lineUnit = rawUnit as Unit
        }

        if (lineUnit && matRef?.baseUnit) {
          if (UNIT_DIMENSION[lineUnit] !== UNIT_DIMENSION[matRef.baseUnit]) {
            fieldErrors[`materials.${i}.unit`] = "errors.stock.unitMismatch"
          }
        }

        // qty
        const rawQty = line.qty ?? line.quantity
        const hasQty = !isBlank(rawQty)
        const hasQtyMilli = !isBlank(line.qtyMilli)
        let lineQtyMilli: bigint | null = null

        if (!hasQty && !hasQtyMilli) {
          fieldErrors[`materials.${i}.qty`] = "errors.field.required"
        } else if (hasQtyMilli) {
          try {
            const v =
              typeof line.qtyMilli === "bigint"
                ? line.qtyMilli
                : BigInt(String(line.qtyMilli).trim())
            if (v <= 0n) {
              fieldErrors[`materials.${i}.qty`] = "errors.field.range"
            } else {
              lineQtyMilli = v
            }
          } catch {
            fieldErrors[`materials.${i}.qty`] = "errors.field.number"
          }
        } else if (lineUnit) {
          const baseUnit: BaseUnit =
            matRef?.baseUnit ??
            (UNIT_DIMENSION[lineUnit] === "mass"
              ? "g"
              : UNIT_DIMENSION[lineUnit] === "volume"
                ? "ml"
                : "unit")
          try {
            const v = entryQtyToMilli(String(rawQty), lineUnit, baseUnit)
            if (v <= 0n) {
              fieldErrors[`materials.${i}.qty`] = "errors.field.range"
            } else {
              lineQtyMilli = v
            }
          } catch (error) {
            if (error instanceof ValidationError) {
              if (error.fieldErrors.qty) {
                fieldErrors[`materials.${i}.qty`] = error.fieldErrors.qty
              }
              if (error.fieldErrors.unit) {
                fieldErrors[`materials.${i}.unit`] = error.fieldErrors.unit
              }
            } else {
              fieldErrors[`materials.${i}.qty`] = "errors.field.number"
            }
          }
        } else {
          try {
            const text =
              typeof rawQty === "number" ? String(rawQty) : String(rawQty).trim()
            const v = parseUserQuantity(text, 3)
            if (v <= 0n) {
              fieldErrors[`materials.${i}.qty`] = "errors.field.range"
            }
          } catch (err) {
            if (err instanceof AmbiguousNumberError) {
              fieldErrors[`materials.${i}.qty`] = "errors.field.ambiguousNumber"
            } else if (
              err instanceof RangeError &&
              err.message.startsWith("Too many decimal places")
            ) {
              fieldErrors[`materials.${i}.qty`] = "errors.field.decimals"
            } else {
              fieldErrors[`materials.${i}.qty`] = "errors.field.number"
            }
          }
        }

        if (lineMatId && lineLocId && lineUnit && lineQtyMilli !== null) {
          materials.push({
            materialId: lineMatId,
            locationId: lineLocId,
            lotId: lineLotId,
            qtyMilli: lineQtyMilli,
            unit: lineUnit,
          })
        }
      }
    }
  }

  // 7. labor: optional pass-through for the wage engine
  const labor = source.labor !== undefined ? source.labor : null

  // 8. notes: optional string ≤ 500
  let notes: string | null = null
  if (!isBlank(source.notes)) {
    const str = String(source.notes).trim()
    if (str.length > 500) {
      fieldErrors.notes = "errors.field.range"
    } else {
      notes = str || null
    }
  }

  // 9. idempotencyKey: required string ≤ 100
  let idempotencyKey = ""
  if (isBlank(source.idempotencyKey)) {
    fieldErrors.idempotencyKey = "errors.field.required"
  } else {
    const str = String(source.idempotencyKey).trim()
    if (!str) {
      fieldErrors.idempotencyKey = "errors.field.required"
    } else if (str.length > 100) {
      fieldErrors.idempotencyKey = "errors.field.range"
    } else {
      idempotencyKey = str
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    recordDate,
    type,
    batchIds,
    taskIds,
    waterLitresMilli,
    materials,
    labor,
    notes,
    idempotencyKey,
  }
}
