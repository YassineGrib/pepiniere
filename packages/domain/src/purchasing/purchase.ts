import { ValidationError } from "../errors.ts"
import { parseDZD } from "../money.ts"
import {
  entryPriceToCostMicro,
  entryQtyToMilli,
  type BaseUnit,
} from "../stock/scaled.ts"
import { UNIT_DIMENSION, type Unit } from "../units.ts"

export type PurchaseItemValues = {
  materialId: string
  qtyMilli: bigint
  entryUnit: Unit
  unitPrice: bigint // centimes per entry unit
  unitCostMicro: bigint // micro-centimes per base unit
}

export type PurchaseValues = {
  supplierId: string
  orderedAt: string // YYYY-MM-DD
  supplierInvoiceRef: string | null
  transportCost: bigint // centimes
  notes: string | null
  items: PurchaseItemValues[]
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isBlank(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === "string" && value.trim() === "")
}

function isValidCalendarDate(str: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str)) return false
  const parts = str.split("-")
  const yStr = parts[0]
  const mStr = parts[1]
  const dStr = parts[2]
  if (!yStr || !mStr || !dStr) return false
  const y = Number(yStr)
  const m = Number(mStr)
  const d = Number(dStr)
  if (y < 1000 || y > 9999 || m < 1 || m > 12 || d < 1 || d > 31) return false
  const date = new Date(Date.UTC(y, m - 1, d))
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  )
}

/**
 * Normalizes and validates raw purchase input against material definitions.
 * Collects all errors and throws a single ValidationError.
 */
export function normalizePurchase(
  input: unknown,
  materials: ReadonlyMap<string, { baseUnit: BaseUnit }>
): PurchaseValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  // 1. supplierId: required UUID
  let supplierId: string | null = null
  if (isBlank(source.supplierId)) {
    fieldErrors.supplierId = "errors.field.required"
  } else if (typeof source.supplierId === "string" && UUID.test(source.supplierId.trim())) {
    supplierId = source.supplierId.trim().toLowerCase()
  } else {
    fieldErrors.supplierId = "errors.field.reference"
  }

  // 2. orderedAt: "YYYY-MM-DD" required (valid calendar date)
  let orderedAt: string | null = null
  if (isBlank(source.orderedAt)) {
    fieldErrors.orderedAt = "errors.field.required"
  } else {
    const trimmed = typeof source.orderedAt === "string" ? source.orderedAt.trim() : ""
    if (isValidCalendarDate(trimmed)) {
      orderedAt = trimmed
    } else {
      fieldErrors.orderedAt = "errors.field.date"
    }
  }

  // 3. supplierInvoiceRef: <= 60 chars
  let supplierInvoiceRef: string | null = null
  if (!isBlank(source.supplierInvoiceRef)) {
    const trimmed = String(source.supplierInvoiceRef).trim()
    if (trimmed.length > 60) {
      fieldErrors.supplierInvoiceRef = "errors.field.range"
    } else if (trimmed.length > 0) {
      supplierInvoiceRef = trimmed
    }
  }

  // 4. transportCost: DZD string >= 0 (default 0)
  let transportCost = 0n
  if (!isBlank(source.transportCost)) {
    if (typeof source.transportCost === "bigint") {
      if (source.transportCost < 0n) {
        fieldErrors.transportCost = "errors.field.range"
      } else {
        transportCost = source.transportCost
      }
    } else {
      const trimmed = String(source.transportCost).trim()
      if (trimmed.includes(".") && trimmed.includes(",")) {
        fieldErrors.transportCost = "errors.field.number"
      } else {
        try {
          const parsed = parseDZD(trimmed)
          if (parsed < 0n) {
            fieldErrors.transportCost = "errors.field.range"
          } else {
            transportCost = parsed
          }
        } catch {
          fieldErrors.transportCost = "errors.field.money"
        }
      }
    }
  }

  // 5. notes: <= 500 chars
  let notes: string | null = null
  if (!isBlank(source.notes)) {
    const trimmed = String(source.notes).trim()
    if (trimmed.length > 500) {
      fieldErrors.notes = "errors.field.range"
    } else if (trimmed.length > 0) {
      notes = trimmed
    }
  }

  // 6. items: 1..100
  const items: PurchaseItemValues[] = []
  if (!Array.isArray(source.items) || source.items.length === 0) {
    fieldErrors.items = "errors.purchase.noItems"
  } else if (source.items.length > 100) {
    fieldErrors.items = "errors.field.range"
  }

  if (Array.isArray(source.items) && source.items.length > 0) {
    for (let i = 0; i < source.items.length; i++) {
      const rawItem = source.items[i]
      if (typeof rawItem !== "object" || rawItem === null || Array.isArray(rawItem)) {
        fieldErrors[`items.${i}.form`] = "errors.validation"
        continue
      }
      const itemSource = rawItem as Record<string, unknown>

      // materialId: required, valid UUID, present in materials map
      let itemMaterialId: string | null = null
      let materialInfo: { baseUnit: BaseUnit } | null = null

      if (isBlank(itemSource.materialId)) {
        fieldErrors[`items.${i}.materialId`] = "errors.field.required"
      } else {
        const trimmed = typeof itemSource.materialId === "string" ? itemSource.materialId.trim().toLowerCase() : ""
        if (!UUID.test(trimmed)) {
          fieldErrors[`items.${i}.materialId`] = "errors.field.reference"
        } else {
          const found = materials.get(trimmed)
          if (!found) {
            fieldErrors[`items.${i}.materialId`] = "errors.field.reference"
          } else {
            itemMaterialId = trimmed
            materialInfo = found
          }
        }
      }

      // entryUnit
      let itemEntryUnit: Unit | null = null
      const rawUnit = itemSource.entryUnit ?? itemSource.unit
      if (rawUnit === undefined) {
        if (materialInfo) {
          itemEntryUnit = materialInfo.baseUnit
        } else {
          fieldErrors[`items.${i}.entryUnit`] = "errors.field.required"
        }
      } else if (isBlank(rawUnit)) {
        fieldErrors[`items.${i}.entryUnit`] = "errors.field.required"
      } else {
        const unitCandidate = String(rawUnit).trim() as Unit
        if (!(unitCandidate in UNIT_DIMENSION)) {
          fieldErrors[`items.${i}.entryUnit`] = "errors.field.choice"
        } else {
          itemEntryUnit = unitCandidate
        }
      }

      // qty
      let itemQtyMilli: bigint | null = null
      if (isBlank(itemSource.qty)) {
        fieldErrors[`items.${i}.qty`] = "errors.field.required"
      } else if (materialInfo && itemEntryUnit) {
        try {
          const parsedQtyMilli = entryQtyToMilli(String(itemSource.qty), itemEntryUnit, materialInfo.baseUnit)
          if (parsedQtyMilli <= 0n) {
            fieldErrors[`items.${i}.qty`] = "errors.field.range"
          } else {
            itemQtyMilli = parsedQtyMilli
          }
        } catch (error) {
          if (error instanceof ValidationError) {
            if (error.fieldErrors.qty) {
              fieldErrors[`items.${i}.qty`] = error.fieldErrors.qty
            }
            if (error.fieldErrors.unit) {
              fieldErrors[`items.${i}.entryUnit`] = error.fieldErrors.unit
            }
          } else {
            fieldErrors[`items.${i}.qty`] = "errors.field.number"
          }
        }
      } else {
        const rawStr = String(itemSource.qty).trim()
        if (rawStr.includes(".") && rawStr.includes(",")) {
          fieldErrors[`items.${i}.qty`] = "errors.field.number"
        } else {
          const num = Number(rawStr.replace(/[\s\u00A0\u202F]/g, "").replace(",", "."))
          if (Number.isNaN(num)) {
            fieldErrors[`items.${i}.qty`] = "errors.field.number"
          } else if (num <= 0) {
            fieldErrors[`items.${i}.qty`] = "errors.field.range"
          }
        }
      }

      // unitPrice
      let itemUnitPriceCentimes: bigint | null = null
      let itemUnitCostMicro: bigint | null = null
      let priceStr = ""

      if (isBlank(itemSource.unitPrice)) {
        fieldErrors[`items.${i}.unitPrice`] = "errors.field.required"
      } else {
        priceStr = String(itemSource.unitPrice).trim()
        if (priceStr.includes(".") && priceStr.includes(",")) {
          fieldErrors[`items.${i}.unitPrice`] = "errors.field.number"
        } else {
          try {
            const parsed = parseDZD(priceStr)
            if (parsed < 0n) {
              fieldErrors[`items.${i}.unitPrice`] = "errors.field.range"
            } else {
              itemUnitPriceCentimes = parsed
            }
          } catch {
            fieldErrors[`items.${i}.unitPrice`] = "errors.field.money"
          }
        }
      }

      if (materialInfo && itemEntryUnit && itemUnitPriceCentimes !== null) {
        if (UNIT_DIMENSION[itemEntryUnit] === UNIT_DIMENSION[materialInfo.baseUnit]) {
          try {
            itemUnitCostMicro = entryPriceToCostMicro(priceStr, itemEntryUnit, materialInfo.baseUnit)
          } catch (error) {
            if (error instanceof ValidationError) {
              if (error.fieldErrors.unitPrice && error.fieldErrors.unitPrice !== "errors.stock.unitMismatch") {
                fieldErrors[`items.${i}.unitPrice`] = error.fieldErrors.unitPrice
              }
            }
          }
        }
      }

      if (
        itemMaterialId !== null &&
        itemQtyMilli !== null &&
        itemEntryUnit !== null &&
        itemUnitPriceCentimes !== null &&
        itemUnitCostMicro !== null
      ) {
        items.push({
          materialId: itemMaterialId,
          qtyMilli: itemQtyMilli,
          entryUnit: itemEntryUnit,
          unitPrice: itemUnitPriceCentimes,
          unitCostMicro: itemUnitCostMicro,
        })
      }
    }
  }

  if (Object.keys(fieldErrors).length > 0 || supplierId === null || orderedAt === null) {
    throw new ValidationError(fieldErrors)
  }

  return {
    supplierId,
    orderedAt,
    supplierInvoiceRef,
    transportCost,
    notes,
    items,
  }
}
