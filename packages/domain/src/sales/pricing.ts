import { ValidationError } from "../errors.ts"

export class PricingPermissionError extends Error {
  constructor(message = "pricing.manage required") {
    super(message)
    this.name = "PricingPermissionError"
  }
}

export type PriceRow = {
  segment: string
  speciesId: string
  ageMonths: number | null
  unitPrice: bigint
}

/**
 * Calculates batch age in whole months between first sowing date and a given date.
 * Formula: (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0), floored at 0.
 */
export function ageInMonths(firstSowingDate: string, onDate: string): number {
  const [y1Str, m1Str, d1Str] = firstSowingDate.split("-")
  const [y2Str, m2Str, d2Str] = onDate.split("-")
  const y1 = Number(y1Str)
  const m1 = Number(m1Str)
  const d1 = Number(d1Str)
  const y2 = Number(y2Str)
  const m2 = Number(m2Str)
  const d2 = Number(d2Str)

  const months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0)
  return Math.max(0, months)
}

/**
 * Looks up list price for customer segment × batch species × age in months.
 * Prefers exact age row first, falls back to ageMonths === null row.
 */
export function lookupListPrice(
  rows: readonly PriceRow[],
  key: { segment: string; speciesId: string; ageMonths: number },
): bigint | null {
  const matching = rows.filter(
    (r) => r.segment === key.segment && r.speciesId === key.speciesId,
  )
  const exact = matching.find((r) => r.ageMonths === key.ageMonths)
  if (exact) return exact.unitPrice
  const fallback = matching.find((r) => r.ageMonths === null)
  if (fallback) return fallback.unitPrice
  return null
}

/**
 * Validates line price against list price and user pricing permission.
 * - unitPrice null → defaults to listPrice
 * - listPrice null & !canManagePricing → ValidationError lines.i.unitPrice errors.sales.noListPrice
 * - unitPrice ≠ listPrice & !canManagePricing → throws PricingPermissionError
 * - unitPrice ≠ listPrice & note empty → lines.i.priceNote errors.sales.priceNoteRequired
 */
export function checkLinePrice(
  input: {
    listPrice: bigint | null
    unitPrice: bigint | null
    priceNote: string | null
    canManagePricing: boolean
  },
  index: number,
): { unitPrice: bigint; priceNote: string | null } {
  if (input.listPrice === null) {
    if (!input.canManagePricing || input.unitPrice === null) {
      throw new ValidationError({
        [`lines.${index}.unitPrice`]: "errors.sales.noListPrice",
      })
    }
    if (input.unitPrice < 0n) {
      throw new ValidationError({
        [`lines.${index}.unitPrice`]: "errors.field.range",
      })
    }
    const note = input.priceNote?.trim() ? input.priceNote.trim() : null
    if (note && note.length > 200) {
      throw new ValidationError({
        [`lines.${index}.priceNote`]: "errors.field.range",
      })
    }
    return { unitPrice: input.unitPrice, priceNote: note }
  }

  if (input.unitPrice === null) {
    return { unitPrice: input.listPrice, priceNote: null }
  }

  if (input.unitPrice < 0n) {
    throw new ValidationError({
      [`lines.${index}.unitPrice`]: "errors.field.range",
    })
  }

  if (input.unitPrice !== input.listPrice) {
    if (!input.canManagePricing) {
      throw new PricingPermissionError("pricing.manage required to change price")
    }
    const note = input.priceNote?.trim() ?? ""
    if (!note) {
      throw new ValidationError({
        [`lines.${index}.priceNote`]: "errors.sales.priceNoteRequired",
      })
    }
    if (note.length > 200) {
      throw new ValidationError({
        [`lines.${index}.priceNote`]: "errors.field.range",
      })
    }
    return { unitPrice: input.unitPrice, priceNote: note }
  }

  const note = input.priceNote?.trim() ? input.priceNote.trim() : null
  if (note && note.length > 200) {
    throw new ValidationError({
      [`lines.${index}.priceNote`]: "errors.field.range",
    })
  }
  return { unitPrice: input.listPrice, priceNote: note }
}
