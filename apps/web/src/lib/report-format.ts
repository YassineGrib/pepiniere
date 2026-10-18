import { formatDZD  } from "@workspace/domain"
import type {SheetColumnKind} from "@workspace/domain";
import { intlLocale } from "@workspace/i18n"

/**
 * Formats a report table cell value for on-screen display.
 * - money → formatted with formatDZD (e.g. "66 680,00 DA" in fr, "66 680,00 د.ج" in ar)
 * - rate bp → formatted as percentage with 2 decimals (e.g. "86,67 %")
 * - int → integer with narrow-nbsp thousands separator
 * - decimal → localized decimal comma up to 3 decimals
 * - date → "dd/mm/yyyy"
 * - null/undefined/empty → "—"
 */
export function formatReportCell(
  kind: SheetColumnKind,
  value: unknown,
  locale: "ar" | "fr",
): string {
  if (value === null || value === undefined || value === "") {
    return "—"
  }

  switch (kind) {
    case "money": {
      let centimes: bigint
      if (typeof value === "bigint") {
        centimes = value
      } else if (typeof value === "number") {
        centimes = BigInt(Math.round(value))
      } else if (typeof value === "string") {
        const clean = value.trim().replace(/\s/g, "")
        if (!/^-?\d+$/.test(clean)) {
          return String(value)
        }
        centimes = BigInt(clean)
      } else {
        return String(value)
      }
      return formatDZD(centimes, intlLocale(locale))
    }

    case "rate": {
      let bp: number
      if (typeof value === "number") {
        bp = value
      } else if (typeof value === "bigint") {
        bp = Number(value)
      } else if (typeof value === "string") {
        bp = Number(value.trim())
      } else {
        return String(value)
      }

      if (!Number.isFinite(bp)) {
        return String(value)
      }

      const formatted = (bp / 100).toFixed(2).replace(".", ",")
      return `${formatted}\u00A0%`
    }

    case "int": {
      let num: number
      if (typeof value === "number") {
        num = Math.round(value)
      } else if (typeof value === "bigint") {
        num = Number(value)
      } else if (typeof value === "string") {
        const clean = value.replace(/\s/g, "")
        num = Math.round(Number(clean))
      } else {
        return String(value)
      }

      if (!Number.isFinite(num)) {
        return String(value)
      }

      const formatted = new Intl.NumberFormat("fr-DZ", {
        useGrouping: true,
        maximumFractionDigits: 0,
      }).format(num)
      return formatted.replace(/\s/g, "\u202F")
    }

    case "decimal": {
      let num: number
      if (typeof value === "number") {
        num = value
      } else if (typeof value === "bigint") {
        num = Number(value)
      } else if (typeof value === "string") {
        const clean = value.replace(/\s/g, "").replace(",", ".")
        num = Number(clean)
      } else {
        return String(value)
      }

      if (!Number.isFinite(num)) {
        return String(value)
      }

      return new Intl.NumberFormat("fr-DZ", {
        useGrouping: true,
        minimumFractionDigits: 0,
        maximumFractionDigits: 3,
      })
        .format(num)
        .replace(/\s/g, "\u202F")
    }

    case "date": {
      if (value instanceof Date) {
        const d = String(value.getUTCDate()).padStart(2, "0")
        const m = String(value.getUTCMonth() + 1).padStart(2, "0")
        const y = value.getUTCFullYear()
        return `${d}/${m}/${y}`
      }
      if (typeof value === "string") {
        const trimmed = value.trim()
        const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed)
        if (isoMatch && isoMatch[1] && isoMatch[2] && isoMatch[3]) {
          return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`
        }
      }
      return String(value)
    }

    case "text":
    default:
      return String(value)
  }
}
