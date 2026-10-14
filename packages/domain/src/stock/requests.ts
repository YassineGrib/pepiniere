import { ValidationError } from "../errors.ts"
import { type Unit } from "../units.ts"
import {
  entryPriceToCostMicro,
  entryQtyToMilli,
  type BaseUnit,
} from "./scaled.ts"

export const STOCK_MOVEMENT_KINDS = [
  "opening",
  "receipt",
  "issue",
  "transfer",
  "adjustment",
  "scrap",
  "production_out",
  "production_in",
] as const

export type StockMovementKind = (typeof STOCK_MOVEMENT_KINDS)[number]

export const SCRAP_REASONS = ["damaged", "expired", "other"] as const
export type ScrapReason = (typeof SCRAP_REASONS)[number]

export const STOCK_ERRORS = [
  "errors.stock.costRequired",
  "errors.stock.expiryRequired",
  "errors.stock.insufficient",
  "errors.stock.lotCodeNotAllowed",
  "errors.stock.lotCodeTaken",
  "errors.stock.lotMismatch",
  "errors.stock.lotRequired",
  "errors.stock.sameLocation",
  "errors.stock.unitMismatch",
  "errors.stock.alreadyReversed",
  "errors.stock.notFound",
  "errors.stock.reverseFromSource",
] as const
export type StockError = (typeof STOCK_ERRORS)[number]

export type NewLotValues = {
  lotCode: string | null
  expiryDate: string | null
  germinationPct: number | null
  supplierId?: string | null
}

export type StockLineValues = {
  materialId: string
  locationId: string
  toLocationId: string | null
  lotId: string | null
  newLot: NewLotValues | null
  qtyMilli: bigint
  costMicro: bigint | null
  reason: string | null
}

export type MaterialStockPolicy = {
  baseUnit: BaseUnit
  tracksLots: boolean
  tracksExpiry: boolean
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_ISO = /^\d{4}-\d{2}-\d{2}$/

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === "string" && value.trim() === "")
}

/**
 * Checks whether an on-hand balance after a movement violates the negative stock policy.
 * - policy = false: any balance < 0 throws errors.stock.insufficient.
 * - policy = "with_permission": balance < 0 is allowed only if canGoNegative is true.
 * - balance >= 0 is always permitted.
 */
export function checkNegative(
  onHandAfterMilli: bigint,
  policy: false | "with_permission",
  canGoNegative: boolean
): void {
  if (onHandAfterMilli >= 0n) return
  if (policy === false || !canGoNegative) {
    throw new ValidationError({ qty: "errors.stock.insufficient" })
  }
}

/**
 * Normalizes and validates a single stock movement line according to movement kind and material rules.
 * Collects all errors and throws one ValidationError.
 */
export function normalizeStockLine(
  kind: StockMovementKind,
  input: unknown,
  material: MaterialStockPolicy
): StockLineValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  // 1. materialId: required UUID
  let materialId: string | null = null
  if (isBlank(source.materialId)) {
    fieldErrors.materialId = "errors.field.required"
  } else if (typeof source.materialId === "string" && UUID.test(source.materialId.trim())) {
    materialId = source.materialId.trim().toLowerCase()
  } else {
    fieldErrors.materialId = "errors.field.reference"
  }

  // 2. locationId: required UUID
  let locationId: string | null = null
  if (isBlank(source.locationId)) {
    fieldErrors.locationId = "errors.field.required"
  } else if (typeof source.locationId === "string" && UUID.test(source.locationId.trim())) {
    locationId = source.locationId.trim().toLowerCase()
  } else {
    fieldErrors.locationId = "errors.field.reference"
  }

  // 3. toLocationId: required UUID only for transfer
  let toLocationId: string | null = null
  if (kind === "transfer") {
    if (isBlank(source.toLocationId)) {
      fieldErrors.toLocationId = "errors.field.required"
    } else if (typeof source.toLocationId === "string" && UUID.test(source.toLocationId.trim())) {
      toLocationId = source.toLocationId.trim().toLowerCase()
      if (locationId && toLocationId === locationId) {
        fieldErrors.toLocationId = "errors.stock.sameLocation"
      }
    } else {
      fieldErrors.toLocationId = "errors.field.reference"
    }
  }

  // 4. lotId: optional / required depending on kind and material.tracksLots
  let lotId: string | null = null
  if (!isBlank(source.lotId)) {
    if (typeof source.lotId === "string" && UUID.test(source.lotId.trim())) {
      lotId = source.lotId.trim().toLowerCase()
    } else {
      fieldErrors.lotId = "errors.field.reference"
    }
  }

  if (
    kind === "issue" ||
    kind === "transfer" ||
    kind === "scrap" ||
    kind === "production_out"
  ) {
    if (material.tracksLots && !lotId && !fieldErrors.lotId) {
      fieldErrors.lotId = "errors.stock.lotRequired"
    }
  }

  // 5. Quantity parsing: accepts qty+unit (UI strings) or qtyMilli (internal callers)
  const rawUnit = (source.unit as Unit) ?? material.baseUnit
  const rawQty = source.qty ?? source.quantity
  const hasQty = !isBlank(rawQty)
  const hasQtyMilli = !isBlank(source.qtyMilli)
  let qtyMilli = 0n

  const applyQtyRules = (milli: bigint): void => {
    if (
      kind === "issue" ||
      kind === "transfer" ||
      kind === "scrap" ||
      kind === "production_out"
    ) {
      if (milli <= 0n) {
        fieldErrors.qty = "errors.field.range"
      } else {
        qtyMilli = -milli
      }
    } else if (
      kind === "opening" ||
      kind === "receipt" ||
      kind === "production_in"
    ) {
      if (milli <= 0n) {
        fieldErrors.qty = "errors.field.range"
      } else {
        qtyMilli = milli
      }
    } else if (kind === "adjustment") {
      if (milli === 0n) {
        fieldErrors.qty = "errors.field.range"
      } else {
        qtyMilli = milli
        if (!lotId && !fieldErrors.lotId) {
          if (material.tracksLots || qtyMilli > 0n) {
            fieldErrors.lotId = "errors.stock.lotRequired"
          }
        }
      }
    }
  }

  if (!hasQty && !hasQtyMilli) {
    fieldErrors.qty = "errors.field.required"
  } else if (hasQtyMilli) {
    try {
      const v =
        typeof source.qtyMilli === "bigint"
          ? source.qtyMilli
          : BigInt(String(source.qtyMilli).trim())
      applyQtyRules(v)
    } catch {
      fieldErrors.qty = "errors.field.number"
    }
  } else {
    try {
      const parsedQtyMilli = entryQtyToMilli(String(rawQty), rawUnit, material.baseUnit)
      applyQtyRules(parsedQtyMilli)
    } catch (error) {
      if (error instanceof ValidationError) {
        Object.assign(fieldErrors, error.fieldErrors)
      } else {
        fieldErrors.qty = "errors.field.number"
      }
    }
  }

  // 6. Cost parsing (required for opening and production_in): accepts unitPrice (UI string) or costMicro (internal callers)
  let costMicro: bigint | null = null
  const hasUnitPrice = !isBlank(source.unitPrice)
  const hasCostMicro = !isBlank(source.costMicro)

  if (!hasUnitPrice && !hasCostMicro) {
    if (kind === "opening") {
      fieldErrors.unitPrice = "errors.stock.costRequired"
    } else if (kind === "production_in") {
      fieldErrors.costMicro = "errors.stock.costRequired"
    }
  } else if (hasCostMicro) {
    try {
      const v =
        typeof source.costMicro === "bigint"
          ? source.costMicro
          : BigInt(String(source.costMicro).trim())
      if (v < 0n) {
        if (kind === "production_in") {
          fieldErrors.costMicro = "errors.field.range"
        } else {
          fieldErrors.unitPrice = "errors.field.range"
        }
      } else {
        costMicro = v
      }
    } catch {
      if (kind === "production_in") {
        fieldErrors.costMicro = "errors.field.number"
      } else {
        fieldErrors.unitPrice = "errors.field.number"
      }
    }
  } else if (hasUnitPrice) {
    try {
      costMicro = entryPriceToCostMicro(String(source.unitPrice), rawUnit, material.baseUnit)
    } catch (error) {
      if (error instanceof ValidationError) {
        for (const [k, v] of Object.entries(error.fieldErrors)) {
          fieldErrors[k === "cost" ? "unitPrice" : k] = v
        }
      } else {
        fieldErrors.unitPrice = "errors.field.money"
      }
    }
  }

  // 7. New lot fields (for opening, receipt, and production_in)
  let newLot: NewLotValues | null = null
  const rawSupplierId =
    (typeof source.newLot === "object" && source.newLot !== null
      ? (source.newLot as Record<string, unknown>).supplierId
      : undefined) ?? source.supplierId

  if (kind !== "receipt" && !isBlank(rawSupplierId)) {
    fieldErrors.supplierId = "errors.field.reference"
  }

  if (kind === "opening" || kind === "receipt" || kind === "production_in") {
    const newLotObj = (
      typeof source.newLot === "object" && source.newLot !== null ? source.newLot : source
    ) as Record<string, unknown>

    let lotCode: string | null = null
    const rawLotCode = newLotObj.lotCode ?? source.lotCode
    if (isBlank(rawLotCode)) {
      if (material.tracksLots && kind !== "production_in") {
        fieldErrors.lotCode = "errors.field.required"
      }
    } else {
      if (!material.tracksLots) {
        fieldErrors.lotCode = "errors.stock.lotCodeNotAllowed"
      } else {
        const trimmedCode = String(rawLotCode).trim()
        if (trimmedCode.length > 80) {
          fieldErrors.lotCode = "errors.field.range"
        } else {
          lotCode = trimmedCode
        }
      }
    }

    let expiryDate: string | null = null
    const rawExpiry = newLotObj.expiryDate ?? source.expiryDate
    if (isBlank(rawExpiry)) {
      if (material.tracksExpiry && kind !== "production_in") {
        fieldErrors.expiryDate = "errors.stock.expiryRequired"
      }
    } else {
      const trimmedExpiry = String(rawExpiry).trim()
      if (DATE_ISO.test(trimmedExpiry)) {
        expiryDate = trimmedExpiry
      } else {
        fieldErrors.expiryDate = "errors.field.date"
      }
    }

    let germinationPct: number | null = null
    const rawGerm = newLotObj.germinationPct ?? source.germinationPct
    if (!isBlank(rawGerm)) {
      const num = Number(rawGerm)
      if (Number.isNaN(num) || num < 0 || num > 100) {
        fieldErrors.germinationPct = "errors.field.range"
      } else {
        germinationPct = Math.round(num * 100) / 100
      }
    }

    let supplierId: string | null = null
    if (kind === "receipt" && !isBlank(rawSupplierId)) {
      if (typeof rawSupplierId === "string" && UUID.test(rawSupplierId.trim())) {
        supplierId = rawSupplierId.trim().toLowerCase()
      } else {
        fieldErrors.supplierId = "errors.field.reference"
      }
    }

    newLot = { lotCode, expiryDate, germinationPct, supplierId }
  }

  // 8. Reason
  let reason: string | null = null
  if (kind === "scrap") {
    if (isBlank(source.reason)) {
      fieldErrors.reason = "errors.field.required"
    } else {
      const r = String(source.reason).trim()
      if (SCRAP_REASONS.includes(r as ScrapReason)) {
        reason = r
      } else {
        fieldErrors.reason = "errors.field.choice"
      }
    }
  } else if (kind === "adjustment") {
    if (isBlank(source.reason)) {
      fieldErrors.reason = "errors.field.required"
    } else {
      const r = String(source.reason).trim()
      if (r.length > 500) {
        fieldErrors.reason = "errors.field.range"
      } else {
        reason = r
      }
    }
  } else if (!isBlank(source.reason)) {
    const r = String(source.reason).trim()
    reason = r.length > 500 ? r.slice(0, 500) : r
  }

  if (Object.keys(fieldErrors).length > 0 || !materialId || !locationId) {
    throw new ValidationError(fieldErrors)
  }

  return {
    materialId,
    locationId,
    toLocationId,
    lotId,
    newLot,
    qtyMilli,
    costMicro,
    reason,
  }
}
