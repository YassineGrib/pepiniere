import { ValidationError } from "../errors.ts"
import { entryQtyToMilli, roundHalfAwayFromZero } from "../stock/scaled.ts"
import { UNIT_DIMENSION, type Unit } from "../units.ts"

export const OPERATION_TYPES = ["filling", "sowing"] as const
export type OperationType = (typeof OPERATION_TYPES)[number]

export const OPERATION_STATUSES = ["posted", "cancelled"] as const
export type OperationStatus = (typeof OPERATION_STATUSES)[number]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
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

export type SachetTypeLike = {
  fillWeightG?: number | null
}

export type FillingInput = {
  opDate?: unknown
  goodSachets?: unknown
  damagedSachets?: unknown
  bagMaterialId?: unknown
  bagLocationId?: unknown
  substrateMaterialId?: unknown
  substrateLocationId?: unknown
  substrateKg?: unknown
  substrateQty?: unknown
  substrateUnit?: unknown
  substrateQtyMilli?: unknown
}

export type FillingValues = {
  opDate: string
  goodSachets: number
  damagedSachets: number
  bagMaterialId: string
  bagLocationId: string
  substrateMaterialId: string
  substrateLocationId: string
  substrateQtyMilli: bigint
}

/**
 * Normalizes and validates a filling operation.
 * Rules:
 * - goodSachets and damagedSachets non-negative integers, at least one > 0 (errors.production.nothingFilled)
 * - substrate default = goodSachets * fillWeightG * 1000 milli
 * - actual substrate kg optional (user parser, mass only)
 * - bag material + location and substrate material + location required (UUID)
 */
export function normalizeFilling(
  input: unknown,
  sachetType: SachetTypeLike
): FillingValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  // 1. opDate
  let opDate = ""
  if (isBlank(source.opDate)) {
    fieldErrors.opDate = "errors.field.required"
  } else {
    const str = String(source.opDate).trim()
    if (!isValidIsoDate(str)) {
      fieldErrors.opDate = "errors.field.date"
    } else {
      opDate = str
    }
  }

  // 2. goodSachets
  let goodSachets = 0
  if (!isBlank(source.goodSachets)) {
    const num = Number(source.goodSachets)
    if (!Number.isInteger(num)) {
      fieldErrors.goodSachets = "errors.field.number"
    } else if (num < 0) {
      fieldErrors.goodSachets = "errors.field.range"
    } else {
      goodSachets = num
    }
  }

  // 3. damagedSachets
  let damagedSachets = 0
  if (!isBlank(source.damagedSachets)) {
    const num = Number(source.damagedSachets)
    if (!Number.isInteger(num)) {
      fieldErrors.damagedSachets = "errors.field.number"
    } else if (num < 0) {
      fieldErrors.damagedSachets = "errors.field.range"
    } else {
      damagedSachets = num
    }
  }

  // At least one of goodSachets or damagedSachets must be > 0
  if (
    goodSachets === 0 &&
    damagedSachets === 0 &&
    !fieldErrors.goodSachets &&
    !fieldErrors.damagedSachets
  ) {
    fieldErrors.goodSachets = "errors.production.nothingFilled"
  }

  // 4. bagMaterialId
  let bagMaterialId = ""
  if (isBlank(source.bagMaterialId)) {
    fieldErrors.bagMaterialId = "errors.field.required"
  } else if (
    typeof source.bagMaterialId === "string" &&
    UUID.test(source.bagMaterialId.trim())
  ) {
    bagMaterialId = source.bagMaterialId.trim().toLowerCase()
  } else {
    fieldErrors.bagMaterialId = "errors.field.reference"
  }

  // 5. bagLocationId
  let bagLocationId = ""
  if (isBlank(source.bagLocationId)) {
    fieldErrors.bagLocationId = "errors.field.required"
  } else if (
    typeof source.bagLocationId === "string" &&
    UUID.test(source.bagLocationId.trim())
  ) {
    bagLocationId = source.bagLocationId.trim().toLowerCase()
  } else {
    fieldErrors.bagLocationId = "errors.field.reference"
  }

  // 6. substrateMaterialId
  let substrateMaterialId = ""
  if (isBlank(source.substrateMaterialId)) {
    fieldErrors.substrateMaterialId = "errors.field.required"
  } else if (
    typeof source.substrateMaterialId === "string" &&
    UUID.test(source.substrateMaterialId.trim())
  ) {
    substrateMaterialId = source.substrateMaterialId.trim().toLowerCase()
  } else {
    fieldErrors.substrateMaterialId = "errors.field.reference"
  }

  // 7. substrateLocationId
  let substrateLocationId = ""
  if (isBlank(source.substrateLocationId)) {
    fieldErrors.substrateLocationId = "errors.field.required"
  } else if (
    typeof source.substrateLocationId === "string" &&
    UUID.test(source.substrateLocationId.trim())
  ) {
    substrateLocationId = source.substrateLocationId.trim().toLowerCase()
  } else {
    fieldErrors.substrateLocationId = "errors.field.reference"
  }

  // 8. Substrate quantity
  let substrateQtyMilli = 0n
  const rawSubstrate = source.substrateKg ?? source.substrateQty
  const hasSubstrateQtyMilli = !isBlank(source.substrateQtyMilli)
  const hasSubstrate = !isBlank(rawSubstrate)

  if (hasSubstrateQtyMilli) {
    try {
      const v =
        typeof source.substrateQtyMilli === "bigint"
          ? source.substrateQtyMilli
          : BigInt(String(source.substrateQtyMilli).trim())
      if (v <= 0n) {
        fieldErrors.substrateKg = "errors.field.range"
      } else {
        substrateQtyMilli = v
      }
    } catch {
      fieldErrors.substrateKg = "errors.field.number"
    }
  } else if (hasSubstrate) {
    const rawUnit =
      (source.substrateUnit as Unit) ??
      (source.unit as Unit) ??
      "kg"
    if (UNIT_DIMENSION[rawUnit] !== "mass") {
      fieldErrors.substrateKg = "errors.stock.unitMismatch"
    } else {
      try {
        substrateQtyMilli = entryQtyToMilli(String(rawSubstrate), rawUnit, "g")
        if (substrateQtyMilli <= 0n) {
          fieldErrors.substrateKg = "errors.field.range"
        }
      } catch (error) {
        if (error instanceof ValidationError) {
          fieldErrors.substrateKg = error.fieldErrors.qty ?? "errors.field.number"
        } else {
          fieldErrors.substrateKg = "errors.field.number"
        }
      }
    }
  } else {
    // Default = goodSachets * fillWeightG * 1000 milli
    if (sachetType.fillWeightG != null && sachetType.fillWeightG > 0) {
      substrateQtyMilli =
        BigInt(goodSachets) * BigInt(Math.round(sachetType.fillWeightG)) * 1000n
    } else if (goodSachets > 0) {
      fieldErrors.substrateKg = "errors.field.required"
    }
  }

  if (
    Object.keys(fieldErrors).length > 0 ||
    !opDate ||
    !bagMaterialId ||
    !bagLocationId ||
    !substrateMaterialId ||
    !substrateLocationId
  ) {
    throw new ValidationError(fieldErrors)
  }

  return {
    opDate,
    goodSachets,
    damagedSachets,
    bagMaterialId,
    bagLocationId,
    substrateMaterialId,
    substrateLocationId,
    substrateQtyMilli,
  }
}

export type SeedProfileLike = {
  seedsPerKg?: number | null
  seedsPerSachet?: number | null
  germinationDays?: number | null
}

export type SowingInput = {
  opDate?: unknown
  seedLotId?: unknown
  seedLocationId?: unknown
  sachetsSown?: unknown
  seedsPerSachet?: unknown
  seedGrams?: unknown
  seedQty?: unknown
  seedUnit?: unknown
  seedQtyMilli?: unknown
  resowing?: unknown
}

export type SowingValues = {
  opDate: string
  seedLotId: string
  seedLocationId: string
  sachetsSown: number
  seedsPerSachet: number
  seedsUsed: number
  seedQtyMilli: bigint
  resowing: boolean
}

/**
 * Normalizes and validates a sowing operation.
 * Rules:
 * - sachetsSown integer > 0
 * - seedsPerSachet integer 1..20, default from profile
 * - seedsUsed = sachets * seedsPerSachet
 * - seedQtyMilli = roundHalfAwayFromZero(seedsUsed * 10^6, seedsPerKg) when profile has seedsPerKg,
 *   else user's seedGrams is required (errors.production.seedProfileMissing)
 * - resowing boolean default false
 */
export function normalizeSowing(
  input: unknown,
  seedProfile: SeedProfileLike | null
): SowingValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  // 1. opDate
  let opDate = ""
  if (isBlank(source.opDate)) {
    fieldErrors.opDate = "errors.field.required"
  } else {
    const str = String(source.opDate).trim()
    if (!isValidIsoDate(str)) {
      fieldErrors.opDate = "errors.field.date"
    } else {
      opDate = str
    }
  }

  // 2. seedLotId: required UUID
  let seedLotId = ""
  if (isBlank(source.seedLotId)) {
    fieldErrors.seedLotId = "errors.field.required"
  } else if (
    typeof source.seedLotId === "string" &&
    UUID.test(source.seedLotId.trim())
  ) {
    seedLotId = source.seedLotId.trim().toLowerCase()
  } else {
    fieldErrors.seedLotId = "errors.field.reference"
  }

  // 3. seedLocationId: required UUID
  let seedLocationId = ""
  if (isBlank(source.seedLocationId)) {
    fieldErrors.seedLocationId = "errors.field.required"
  } else if (
    typeof source.seedLocationId === "string" &&
    UUID.test(source.seedLocationId.trim())
  ) {
    seedLocationId = source.seedLocationId.trim().toLowerCase()
  } else {
    fieldErrors.seedLocationId = "errors.field.reference"
  }

  // 4. sachetsSown: integer > 0
  let sachetsSown = 0
  if (isBlank(source.sachetsSown)) {
    fieldErrors.sachetsSown = "errors.field.required"
  } else {
    const num = Number(source.sachetsSown)
    if (!Number.isInteger(num)) {
      fieldErrors.sachetsSown = "errors.field.number"
    } else if (num <= 0) {
      fieldErrors.sachetsSown = "errors.field.range"
    } else {
      sachetsSown = num
    }
  }

  // 5. seedsPerSachet: integer 1..20, default from seedProfile
  let seedsPerSachet = seedProfile?.seedsPerSachet ?? 1
  if (!isBlank(source.seedsPerSachet)) {
    const num = Number(source.seedsPerSachet)
    if (!Number.isInteger(num)) {
      fieldErrors.seedsPerSachet = "errors.field.number"
    } else if (num < 1 || num > 20) {
      fieldErrors.seedsPerSachet = "errors.field.range"
    } else {
      seedsPerSachet = num
    }
  }

  // 6. resowing: boolean default false
  let resowing = false
  if (typeof source.resowing === "boolean") {
    resowing = source.resowing
  } else if (typeof source.resowing === "string") {
    resowing = source.resowing.trim().toLowerCase() === "true"
  }

  const seedsUsed = sachetsSown * seedsPerSachet

  // 7. seedQtyMilli calculation / validation
  let seedQtyMilli = 0n
  const rawSeedGrams = source.seedGrams ?? source.seedQty
  const hasSeedQtyMilli = !isBlank(source.seedQtyMilli)
  const hasUserSeedGrams = !isBlank(rawSeedGrams)

  if (hasSeedQtyMilli) {
    try {
      const v =
        typeof source.seedQtyMilli === "bigint"
          ? source.seedQtyMilli
          : BigInt(String(source.seedQtyMilli).trim())
      if (v <= 0n) {
        fieldErrors.seedGrams = "errors.field.range"
      } else {
        seedQtyMilli = v
      }
    } catch {
      fieldErrors.seedGrams = "errors.field.number"
    }
  } else if (hasUserSeedGrams) {
    const rawUnit = (source.seedUnit as Unit) ?? "g"
    if (UNIT_DIMENSION[rawUnit] !== "mass") {
      fieldErrors.seedGrams = "errors.stock.unitMismatch"
    } else {
      try {
        seedQtyMilli = entryQtyToMilli(String(rawSeedGrams), rawUnit, "g")
        if (seedQtyMilli <= 0n) {
          fieldErrors.seedGrams = "errors.field.range"
        }
      } catch (error) {
        if (error instanceof ValidationError) {
          fieldErrors.seedGrams = error.fieldErrors.qty ?? "errors.field.number"
        } else {
          fieldErrors.seedGrams = "errors.field.number"
        }
      }
    }
  } else if (seedProfile?.seedsPerKg != null && seedProfile.seedsPerKg > 0) {
    seedQtyMilli = roundHalfAwayFromZero(
      BigInt(seedsUsed) * 1_000_000n,
      BigInt(seedProfile.seedsPerKg)
    )
  } else {
    fieldErrors.seedGrams = "errors.production.seedProfileMissing"
  }

  if (
    Object.keys(fieldErrors).length > 0 ||
    !opDate ||
    !seedLotId ||
    !seedLocationId ||
    sachetsSown <= 0
  ) {
    throw new ValidationError(fieldErrors)
  }

  return {
    opDate,
    seedLotId,
    seedLocationId,
    sachetsSown,
    seedsPerSachet,
    seedsUsed,
    seedQtyMilli,
    resowing,
  }
}

/**
 * Checks whether sachetsSown exceeds available filled sachets.
 * Non-resowing sowing is limited to filledGood - sown.
 * Resowing is exempt from this limit.
 */
export function checkSowingLimit(params: {
  filledGood: number
  sown: number
  sachetsSown: number
  resowing: boolean
}): void {
  if (params.resowing) return
  const available = params.filledGood - params.sown
  if (params.sachetsSown > available) {
    throw new ValidationError(
      { sachetsSown: "errors.production.sowingExceedsFilled" },
      { available }
    )
  }
}
