import { z } from "zod"

import { ValidationError } from "./errors.ts"
import { parseDZD } from "./money.ts"
import { toBase } from "./units.ts"

const field = z.union([z.string(), z.number()]).optional().nullable()

/** Shape of the sachet-type form (values as typed by the user: strings with French commas allowed). */
export const sachetTypeInputSchema = z.object({
  code: z.string(),
  name: z.string(),
  lengthCm: field,
  widthCm: field,
  thicknessMicron: field,
  fillWeightKg: field,
  emptyWeightG: field,
  drainHoles: field,
  reusable: z.boolean(),
  unitPriceDzd: field,
})

export type SachetTypeInput = z.input<typeof sachetTypeInputSchema>

/** Normalised values ready to store (spec §6: mass in g, money in centimes). */
export type SachetTypeValues = {
  code: string
  name: string
  lengthCm: number | null
  widthCm: number | null
  thicknessMicron: number | null
  fillWeightG: number | null
  emptyWeightG: number | null
  drainHoles: number | null
  reusable: boolean
  unitPrice: bigint | null
}

type NumberRule = { integer?: boolean; min?: number; max: number }

/** 10 billion DZD: far above any sachet price, far below the bigint column limit. */
const MAX_PRICE_CENTIMES = 1_000_000_000_000n

const NUMBER = /^\d+(?:[.,]\d+)?$/

/** Returns null for blank, a number when valid, or an error key. */
function parseOptionalNumber(raw: unknown, rule: NumberRule): number | null | { error: string } {
  if (raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "")) return null
  const text = String(raw).trim()
  if (!NUMBER.test(text)) return { error: "errors.field.number" }
  const value = Number(text.replace(",", "."))
  if (rule.integer && !Number.isInteger(value)) return { error: "errors.field.number" }
  if (value < (rule.min ?? 0) || value > rule.max) return { error: "errors.field.range" }
  return value
}

export function normalizeSachetType(input: unknown): SachetTypeValues {
  const parsed = sachetTypeInputSchema.safeParse(input)
  if (!parsed.success) throw new ValidationError({ form: "errors.validation" })
  const data = parsed.data
  const errors: Record<string, string> = {}

  const code = data.code.trim().toUpperCase()
  const name = data.name.trim()
  if (!code) errors.code = "errors.field.required"
  else if (code.length > 20) errors.code = "errors.field.range"
  if (!name) errors.name = "errors.field.required"
  else if (name.length > 80) errors.name = "errors.field.range"

  const numbers = {
    lengthCm: parseOptionalNumber(data.lengthCm, { max: 1000 }),
    widthCm: parseOptionalNumber(data.widthCm, { max: 1000 }),
    thicknessMicron: parseOptionalNumber(data.thicknessMicron, { integer: true, max: 2000 }),
    fillWeightKg: parseOptionalNumber(data.fillWeightKg, { max: 1000 }),
    emptyWeightG: parseOptionalNumber(data.emptyWeightG, { max: 100_000 }),
    drainHoles: parseOptionalNumber(data.drainHoles, { integer: true, max: 50 }),
  }
  for (const [key, result] of Object.entries(numbers)) {
    if (result && typeof result === "object") errors[key] = result.error
  }

  let unitPrice: bigint | null = null
  const priceText = data.unitPriceDzd == null ? "" : String(data.unitPriceDzd).trim()
  if (priceText) {
    try {
      unitPrice = parseDZD(priceText)
      if (unitPrice > MAX_PRICE_CENTIMES) errors.unitPriceDzd = "errors.field.range"
    } catch {
      errors.unitPriceDzd = "errors.field.money"
    }
  }

  if (Object.keys(errors).length > 0) throw new ValidationError(errors)

  const value = (result: number | null | { error: string }) => (typeof result === "number" ? result : null)
  const fillKg = value(numbers.fillWeightKg)
  return {
    code,
    name,
    lengthCm: value(numbers.lengthCm),
    widthCm: value(numbers.widthCm),
    thicknessMicron: value(numbers.thicknessMicron),
    fillWeightG: fillKg === null ? null : toBase(fillKg, "kg"),
    emptyWeightG: value(numbers.emptyWeightG),
    drainHoles: value(numbers.drainHoles),
    reusable: data.reusable,
    unitPrice,
  }
}
