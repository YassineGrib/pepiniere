import {
  costMicroToEntryPrice,
  entryQtyToMilli,
  formatDZD,
  formatScaled,
  parseScaled,
  COST_SCALE,
  QTY_SCALE,
  ValidationError
  
  
} from "@workspace/domain"
import type {BaseUnit, Unit} from "@workspace/domain";
import { intlLocale   } from "@workspace/i18n"
import type {Locale, MessageKey} from "@workspace/i18n";

export type QuantityDisplay = {
  value: string
  unit: string
  formatted: string
}

/**
 * Formats a number with locale thousands grouping (space) and decimal comma,
 * trimming trailing zeros up to 3 decimals using fr-DZ formatting.
 */
export function formatStockNumber(val: number, _locale?: Locale): string {
  const rounded = Number(val.toFixed(3))
  return new Intl.NumberFormat("fr-DZ", {
    useGrouping: true,
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  }).format(rounded)
}

/**
 * Formats a number for editable inputs: decimal comma, NO thousands grouping ("1500,5").
 */
export function formatStockInputNumber(val: number): string {
  const rounded = Number(val.toFixed(3))
  return new Intl.NumberFormat("fr-DZ", {
    useGrouping: false,
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  }).format(rounded)
}

/**
 * Formats a base-unit quantity (string, number, or bigint milli base units / scaled string)
 * for display:
 * - Mass (base g): follows policy display.weight_unit (default "ton")
 *   - when weight_unit = "ton": show tons (3 800 kg → "3,8 t"), values below 1 t in kg (300 kg → "300 kg")
 *   - when weight_unit = "kg": show kg (3 800 kg → "3 800 kg")
 * - Volume (base ml): shown in L with locale decimal comma
 * - Count (base unit): shown in units
 * Always groups thousands and uses the locale decimal comma.
 */
export function formatQuantity(
  rawQty: string | number | bigint,
  baseUnit: string,
  locale: Locale,
  weightUnit: "ton" | "kg" = "ton",
  options?: { signed?: boolean }
): string {
  const str = String(rawQty).trim().replace(/\s/g, "").replace(",", ".")
  const num = Number(str)

  if (Number.isNaN(num)) {
    return String(rawQty)
  }

  let displayVal: number
  let unitLabel: string

  const isAr = locale === "ar"

  switch (baseUnit) {
    case "g": {
      const kg = num / 1_000
      if (weightUnit === "ton") {
        if (Math.abs(kg) >= 1_000) {
          displayVal = kg / 1_000
          unitLabel = isAr ? "طن" : "t"
        } else {
          displayVal = kg
          unitLabel = isAr ? "كغ" : "kg"
        }
      } else {
        displayVal = kg
        unitLabel = isAr ? "كغ" : "kg"
      }
      break
    }
    case "ml": {
      displayVal = num / 1_000
      unitLabel = isAr ? "ل" : "L"
      break
    }
    case "unit":
    default: {
      displayVal = num
      unitLabel = isAr ? "وحدة" : Math.abs(num) > 1 ? "unités" : "unité"
      break
    }
  }

  const rounded = Number(displayVal.toFixed(3))
  const sign = options?.signed && rounded > 0 ? "+" : ""
  const formattedNumber = `${sign}${formatStockNumber(rounded, locale)}`

  return `${formattedNumber} ${unitLabel}`
}

export function formatStockPrice(
  centimes: string | bigint | number | null | undefined,
  locale: Locale
): string {
  if (centimes === null || centimes === undefined || centimes === "") {
    return "—"
  }
  try {
    const val = typeof centimes === "bigint" ? centimes : BigInt(String(centimes).trim())
    return formatDZD(val, intlLocale(locale))
  } catch {
    return String(centimes)
  }
}

/**
 * Formats raw unit cost (stored in costMicro millionths of a centime per base unit)
 * as DZD per display unit: mass → per kg (or per t when weight_unit = ton and quantity is in t),
 * volume → per l, count → per unit, e.g. "4 000,00 DA/kg".
 */
export function formatUnitCost(
  rawUnitCost: string | number | bigint | null | undefined,
  baseUnit: string,
  locale: Locale,
  weightUnit: "ton" | "kg" = "ton",
  rawQty?: string | number | bigint | null
): string {
  if (rawUnitCost === null || rawUnitCost === undefined || rawUnitCost === "") {
    return "—"
  }

  let costMicro: bigint
  try {
    if (typeof rawUnitCost === "bigint") {
      costMicro = rawUnitCost
    } else {
      const trimmed = String(rawUnitCost).trim()
      if (!trimmed.includes(".") && !trimmed.includes(",")) {
        costMicro = BigInt(trimmed)
      } else {
        costMicro = parseScaled(trimmed, COST_SCALE)
      }
    }
  } catch {
    return String(rawUnitCost)
  }

  let entryUnit: Unit
  let unitSuffix: string

  const isAr = locale === "ar"

  switch (baseUnit) {
    case "g": {
      let isTon = weightUnit === "ton"
      if (rawQty !== undefined && rawQty !== null) {
        const str = String(rawQty).trim().replace(/\s/g, "").replace(",", ".")
        const num = Number(str)
        if (!Number.isNaN(num)) {
          const kg = num / 1_000
          isTon = weightUnit === "ton" && Math.abs(kg) >= 1_000
        }
      }
      if (isTon) {
        entryUnit = "t"
        unitSuffix = isAr ? "/طن" : "/t"
      } else {
        entryUnit = "kg"
        unitSuffix = isAr ? "/كغ" : "/kg"
      }
      break
    }
    case "ml": {
      entryUnit = "l"
      unitSuffix = isAr ? "/ل" : "/l"
      break
    }
    case "unit":
    default: {
      entryUnit = "unit"
      unitSuffix = isAr ? "/وحدة" : "/unit"
      break
    }
  }

  const centimes = costMicroToEntryPrice(costMicro, entryUnit)
  const priceFormatted = formatDZD(centimes, intlLocale(locale))

  return `${priceFormatted}${unitSuffix}`
}

/**
 * Formats errors.stock.insufficient error message by interpolating available quantity.
 */
export function interpolateStockError(
  errorKey: string,
  params: Record<string, string | number> | undefined,
  baseUnit: string | undefined,
  locale: Locale,
  t: (key: MessageKey, params?: Record<string, string | number>) => string,
  weightUnit: "ton" | "kg" = "ton"
): string {
  if (errorKey === "errors.stock.insufficient") {
    const availableRaw = params?.available ?? "0"
    const formatted = formatQuantity(availableRaw, baseUnit ?? "g", locale, weightUnit)
    return t("errors.stock.insufficient", { available: formatted })
  }
  return t(errorKey as MessageKey)
}

/**
 * Returns the display unit for a stock line based on material base unit,
 * system quantity, and display weight policy.
 */
export function getLineDisplayUnit(
  baseUnit: string,
  systemQty: string | number | bigint,
  weightUnit: "ton" | "kg" = "ton"
): Unit {
  if (baseUnit === "g") {
    if (weightUnit === "ton") {
      const str = String(systemQty).trim().replace(/\s/g, "").replace(",", ".")
      const num = Number(str)
      if (!Number.isNaN(num) && Math.abs(num / 1_000) >= 1_000) {
        return "t"
      }
    }
    return "kg"
  }
  if (baseUnit === "ml") {
    return "l"
  }
  return "unit"
}

/**
 * Returns the localized unit label for display.
 */
export function getUnitLabel(unit: Unit, locale: Locale): string {
  const isAr = locale === "ar"
  switch (unit) {
    case "g":
      return isAr ? "غ" : "g"
    case "kg":
      return isAr ? "كغ" : "kg"
    case "t":
      return isAr ? "طن" : "t"
    case "ml":
      return isAr ? "مل" : "ml"
    case "l":
      return isAr ? "ل" : "L"
    case "unit":
      return isAr ? "وحدة" : "unités"
  }
}

/**
 * Formats difference in base units into display unit string with sign and locale formatting.
 */
export function formatLineDifference(
  rawDiffBase: string | number | bigint | null | undefined,
  displayUnit: Unit,
  locale: Locale
): string {
  if (rawDiffBase === null || rawDiffBase === undefined || rawDiffBase === "") {
    return "—"
  }
  const str = String(rawDiffBase).trim().replace(/\s/g, "").replace(",", ".")
  const num = Number(str)
  if (Number.isNaN(num)) {
    return String(rawDiffBase)
  }

  let displayVal: number
  switch (displayUnit) {
    case "t":
      displayVal = num / 1_000_000
      break
    case "kg":
    case "l":
      displayVal = num / 1_000
      break
    case "g":
    case "ml":
    case "unit":
    default:
      displayVal = num
      break
  }

  const rounded = Number(displayVal.toFixed(3))
  const sign = rounded > 0 ? "+" : ""
  const formattedNumber = `${sign}${formatStockNumber(rounded, locale)}`
  return `${formattedNumber} ${getUnitLabel(displayUnit, locale)}`
}

/**
 * Converts a base unit quantity into a numeric string suitable for input default value.
 */
export function baseQtyToDisplayValue(
  rawBaseQty: string | number | bigint | null | undefined,
  displayUnit: Unit
): string {
  if (rawBaseQty === null || rawBaseQty === undefined || rawBaseQty === "") {
    return ""
  }
  const str = String(rawBaseQty).trim().replace(/\s/g, "").replace(",", ".")
  const num = Number(str)
  if (Number.isNaN(num)) {
    return ""
  }

  let displayVal: number
  switch (displayUnit) {
    case "t":
      displayVal = num / 1_000_000
      break
    case "kg":
    case "l":
      displayVal = num / 1_000
      break
    case "g":
    case "ml":
    case "unit":
    default:
      displayVal = num
      break
  }

  const rounded = Number(displayVal.toFixed(3))
  return formatStockInputNumber(rounded)
}

/**
 * Validates and converts user input string (in displayUnit) to a base unit scaled string
 * for storage (e.g. "1500.000").
 */
export function entryDisplayQtyToBaseString(
  inputValue: string,
  displayUnit: Unit,
  baseUnit: BaseUnit
): string {
  const milli = entryQtyToMilli(inputValue, displayUnit, baseUnit)
  if (milli < 0n) {
    throw new ValidationError({ counted: "errors.field.range" })
  }
  return formatScaled(milli, QTY_SCALE)
}
