import { ValidationError } from "../errors.ts"
import { parseDZD } from "../money.ts"
import { UNIT_DIMENSION, type Unit } from "../units.ts"

export const QTY_SCALE = 3
export const COST_SCALE = 6

export type BaseUnit = "g" | "ml" | "unit"

const BASE_FACTOR: Record<Unit, number> = {
  g: 1,
  kg: 1_000,
  t: 1_000_000,
  ml: 1,
  l: 1_000,
  unit: 1,
}

/**
 * Rounds numerator / denominator half away from zero.
 * Works for both positive and negative numerators.
 */
export function roundHalfAwayFromZero(num: bigint, den: bigint): bigint {
  if (den === 0n) throw new RangeError("Division by zero")
  const sign = (num < 0n ? -1n : 1n) * (den < 0n ? -1n : 1n)
  const absNum = num < 0n ? -num : num
  const absDen = den < 0n ? -den : den
  const half = absDen / 2n
  return ((absNum + half) / absDen) * sign
}

/**
 * Thrown when a user-entered quantity is ambiguous between thousands separator and decimal
 * (e.g. "1.500" where users in Algeria often write thousands with a dot).
 */
export class AmbiguousNumberError extends RangeError {
  constructor(message = "Ambiguous number format") {
    super(message)
    this.name = "AmbiguousNumberError"
  }
}

/**
 * Parses numeric text (e.g. "123.456", "123,456", "-50.000") into a bigint with the given scale.
 * Throws RangeError if format is invalid or if there are more decimal places than scale.
 */
export function parseScaled(text: string, scale: number): bigint {
  const trimmed = text.trim()
  if (trimmed.includes(".") && trimmed.includes(",")) {
    throw new RangeError(`Invalid scaled number: "${text}"`)
  }
  const clean = trimmed.replace(/[\s\u00A0\u202F]/g, "").replace(",", ".")
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(clean)
  if (!match) throw new RangeError(`Invalid scaled number: "${text}"`)
  const sign = match[1]
  const whole = match[2]
  const fraction = match[3] ?? ""
  if (!whole) {
    throw new RangeError(`Invalid scaled number: "${text}"`)
  }
  if (fraction.length > scale) {
    throw new RangeError(`Too many decimal places in "${text}" for scale ${scale}`)
  }
  const scaledWhole = BigInt(whole) * 10n ** BigInt(scale)
  const scaledFraction = BigInt(fraction.padEnd(scale, "0"))
  const abs = scaledWhole + scaledFraction
  return sign ? -abs : abs
}

/**
 * Parses user-typed numeric quantity with safety check for ambiguous separator usage.
 * A value whose only separator is a single "." followed by exactly 3 digits
 * (regex /^-?\d+\.\d{3}$/ after removing spaces) is ambiguous (1000x silent error
 * risk in Algeria) and throws AmbiguousNumberError.
 */
export function parseUserQuantity(text: string, scale: number): bigint {
  const trimmed = text.trim()
  if (trimmed.includes(".") && trimmed.includes(",")) {
    throw new RangeError(`Invalid scaled number: "${text}"`)
  }
  const clean = trimmed.replace(/[\s\u00A0\u202F]/g, "")
  if (/^[+-]?\d+\.\d{3}$/.test(clean)) {
    throw new AmbiguousNumberError(`Ambiguous quantity: "${text}"`)
  }
  const normalized = clean.startsWith("+") ? clean.slice(1) : clean
  return parseScaled(normalized, scale)
}

/**
 * Formats a bigint scaled integer into a decimal string with fixed decimal places.
 */
export function formatScaled(value: bigint, scale: number): string {
  const sign = value < 0n ? "-" : ""
  const abs = value < 0n ? -value : value
  if (scale === 0) return `${sign}${abs}`
  const factor = 10n ** BigInt(scale)
  const whole = abs / factor
  const frac = (abs % factor).toString().padStart(scale, "0")
  return `${sign}${whole}.${frac}`
}

/**
 * Computes movement value in centimes from qtyMilli and costMicro.
 * Formula: roundHalfAwayFromZero(qtyMilli * costMicro / 10^9).
 */
export function movementValue(qtyMilli: bigint, costMicro: bigint): bigint {
  return roundHalfAwayFromZero(qtyMilli * costMicro, 1_000_000_000n)
}

/**
 * Converts user input quantity to milli base units (qtyMilli).
 * Validates unit dimension against material baseUnit (cross-dimension -> errors.stock.unitMismatch).
 * Accepts French comma or dot. At most 3 decimals in entry value (else errors.field.decimals).
 * Rejects ambiguous input where only separator is a single dot followed by 3 digits (errors.field.ambiguousNumber).
 */
export function entryQtyToMilli(value: string, unit: Unit, baseUnit: BaseUnit): bigint {
  if (UNIT_DIMENSION[unit] !== UNIT_DIMENSION[baseUnit]) {
    throw new ValidationError({ qty: "errors.stock.unitMismatch", unit: "errors.stock.unitMismatch" })
  }
  const trimmed = value.trim()
  if (!trimmed) {
    throw new ValidationError({ qty: "errors.field.required" })
  }
  let entryMilli: bigint
  try {
    entryMilli = parseUserQuantity(trimmed, QTY_SCALE)
  } catch (err) {
    if (err instanceof AmbiguousNumberError) {
      throw new ValidationError({ qty: "errors.field.ambiguousNumber" })
    }
    if (err instanceof RangeError) {
      if (err.message.startsWith("Too many decimal places")) {
        throw new ValidationError({ qty: "errors.field.decimals" })
      }
      throw new ValidationError({ qty: "errors.field.number" })
    }
    throw err
  }
  const factor = BigInt(BASE_FACTOR[unit])
  return entryMilli * factor
}

/**
 * Converts price in DZD per entry unit to costMicro per base unit.
 */
export function entryPriceToCostMicro(priceDzd: string, unit: Unit, baseUnit: BaseUnit): bigint {
  if (UNIT_DIMENSION[unit] !== UNIT_DIMENSION[baseUnit]) {
    throw new ValidationError({ unitPrice: "errors.stock.unitMismatch", unit: "errors.stock.unitMismatch" })
  }
  const trimmed = priceDzd.trim()
  if (trimmed.includes(".") && trimmed.includes(",")) {
    throw new ValidationError({ unitPrice: "errors.field.number" })
  }
  let centimesPerEntryUnit: bigint
  try {
    centimesPerEntryUnit = parseDZD(trimmed)
  } catch {
    throw new ValidationError({ unitPrice: "errors.field.money" })
  }
  if (centimesPerEntryUnit < 0n) {
    throw new ValidationError({ unitPrice: "errors.field.range" })
  }
  const factor = BigInt(BASE_FACTOR[unit])
  return roundHalfAwayFromZero(centimesPerEntryUnit * 1_000_000n, factor)
}

/**
 * Converts costMicro per base unit to entry price in centimes per entry unit (half-up).
 */
export function costMicroToEntryPrice(costMicro: bigint, unit: Unit, _baseUnit?: BaseUnit): bigint {
  const factor = BigInt(BASE_FACTOR[unit])
  return roundHalfAwayFromZero(costMicro * factor, 1_000_000n)
}
