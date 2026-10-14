import type { Locale } from "@workspace/i18n"
import { formatStockInputNumber, formatStockNumber } from "@/components/stock/quantity-format"

/**
 * Formats a labor entry quantity (produced or accepted) in the basis unit of the entry.
 * - per_ton entries: stored in kg, shown as tonnes when ≥ 1 t (≥ 1000 kg), e.g. "12 t" or "500 kg"
 * - per_bag entries: shown with "sachets" (e.g. "1 250 sachets")
 * - per_hour entries: shown with "h" (e.g. "4 h")
 * - per_day entries: shown with "j" (e.g. "1 j")
 * - per_task, per_seedling, and others: plain formatted number
 *
 * Space thousands grouping and decimal comma in both French and Arabic locales.
 */
export function formatLaborQuantity(
  rawQty: string | number | null | undefined,
  basis: string | null | undefined,
  task: string,
  locale: Locale
): string {
  if (rawQty === null || rawQty === undefined || rawQty === "") {
    return "—"
  }

  const str = String(rawQty).trim().replace(/\s/g, "").replace(",", ".")
  const num = Number(str)

  if (Number.isNaN(num)) {
    return String(rawQty)
  }

  // Resolve effective basis
  let effectiveBasis = basis
  if (!effectiveBasis) {
    if (task === "sieving" || task === "mixing") {
      effectiveBasis = "per_ton"
    } else if (task === "filling") {
      effectiveBasis = "per_bag"
    } else if (task === "sowing") {
      effectiveBasis = "per_seedling"
    } else if (["irrigation", "treatment", "weeding", "sorting"].includes(task)) {
      effectiveBasis = "per_hour"
    } else {
      effectiveBasis = "plain"
    }
  }

  const isAr = locale === "ar"

  switch (effectiveBasis) {
    case "per_ton": {
      // Raw quantity is stored in kg
      if (Math.abs(num) >= 1_000) {
        const tonnes = num / 1_000
        const formatted = formatStockNumber(tonnes, locale)
        const unit = isAr ? "طن" : "t"
        return `${formatted} ${unit}`
      }
      const formatted = formatStockNumber(num, locale)
      const unit = isAr ? "كغ" : "kg"
      return `${formatted} ${unit}`
    }

    case "per_bag": {
      const formatted = formatStockNumber(num, locale)
      const unit = isAr ? "ساشي" : Math.abs(num) > 1 ? "sachets" : "sachet"
      return `${formatted} ${unit}`
    }

    case "per_hour": {
      const formatted = formatStockNumber(num, locale)
      const unit = isAr ? "سا" : "h"
      return `${formatted} ${unit}`
    }

    case "per_day": {
      const formatted = formatStockNumber(num, locale)
      const unit = isAr ? "ي" : "j"
      return `${formatted} ${unit}`
    }

    case "per_task":
    case "per_seedling":
    case "plain":
    default: {
      return formatStockNumber(num, locale)
    }
  }
}

/**
 * Formats a quantity for prefilling editable inputs:
 * Decimal comma, NO thousands grouping, no trailing zeros (e.g. "12000", "1250", "4,5").
 */
export function formatLaborInputQuantity(rawQty: string | number | null | undefined): string {
  if (rawQty === null || rawQty === undefined || rawQty === "") {
    return ""
  }
  const str = String(rawQty).trim().replace(/\s/g, "").replace(",", ".")
  const num = Number(str)
  if (Number.isNaN(num)) {
    return String(rawQty)
  }
  return formatStockInputNumber(num)
}
