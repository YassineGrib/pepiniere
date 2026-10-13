import { parseDZD } from "../money.ts"

/** 10 billion DZD: far above any catalog price, far below the bigint column limit. */
export const MAX_PRICE_CENTIMES = 1_000_000_000_000n

export type NumberRule = { integer?: boolean; min?: number; max: number; decimals?: number }

/** Parsed value, null for blank, or an i18n error key. */
export type Parsed<T> = T | null | { error: string }

const NUMBER = /^\d+(?:[.,]\d+)?$/

export function isBlank(raw: unknown) {
  return raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "")
}

/** Accepts numbers or strings with a French decimal comma ("1,2"). */
export function parseOptionalNumber(raw: unknown, rule: NumberRule): Parsed<number> {
  if (isBlank(raw)) return null
  const text = String(raw).trim()
  if (!NUMBER.test(text)) return { error: "errors.field.number" }
  if (rule.decimals !== undefined) {
    const sep = text.includes(",") ? "," : text.includes(".") ? "." : null
    const fractionalDigits = sep ? text.length - text.indexOf(sep) - 1 : 0
    if (fractionalDigits > rule.decimals) return { error: "errors.field.decimals" }
  }
  const value = Number(text.replace(",", "."))
  if (rule.integer && !Number.isInteger(value)) return { error: "errors.field.number" }
  if (value < (rule.min ?? 0) || value > rule.max) return { error: "errors.field.range" }
  return value
}

/** DZD text ("3,50", "1 200,50") → centimes, with an upper bound. */
export function parseOptionalMoney(raw: unknown): Parsed<bigint> {
  if (isBlank(raw)) return null
  let centimes: bigint
  try {
    centimes = parseDZD(String(raw).trim())
  } catch {
    return { error: "errors.field.money" }
  }
  return centimes > MAX_PRICE_CENTIMES ? { error: "errors.field.range" } : centimes
}

export function isParseError(value: unknown): value is { error: string } {
  return typeof value === "object" && value !== null && "error" in value
}
