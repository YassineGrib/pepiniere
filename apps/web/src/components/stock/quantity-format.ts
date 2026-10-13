import {
  costMicroToEntryPrice,
  formatDZD,
  parseScaled,
  COST_SCALE,
  type Unit,
} from "@workspace/domain"
import { intlLocale, type Locale, type MessageKey } from "@workspace/i18n"

export type QuantityDisplay = {
  value: string
  unit: string
  formatted: string
}

/**
 * Formats a number with locale thousands grouping and locale decimal comma,
 * trimming trailing zeros up to 3 decimals.
 */
export function formatStockNumber(val: number, locale: Locale): string {
  const rounded = Number(val.toFixed(3))
  return new Intl.NumberFormat(intlLocale(locale), {
    useGrouping: true,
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
 * as DZD per display unit: mass → per kg (or per t when weight_unit = ton),
 * volume → per l, count → per unit, e.g. "4 000,00 DA/kg".
 */
export function formatUnitCost(
  rawUnitCost: string | number | bigint | null | undefined,
  baseUnit: string,
  locale: Locale,
  weightUnit: "ton" | "kg" = "ton"
): string {
  if (rawUnitCost === null || rawUnitCost === undefined || rawUnitCost === "") {
    return "—"
  }

  let costMicro: bigint
  try {
    costMicro = parseScaled(String(rawUnitCost).trim(), COST_SCALE)
  } catch {
    return String(rawUnitCost)
  }

  let entryUnit: Unit
  let unitSuffix: string

  const isAr = locale === "ar"

  switch (baseUnit) {
    case "g": {
      if (weightUnit === "ton") {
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
