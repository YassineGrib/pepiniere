import { formatDate  } from "@workspace/i18n"
import type {Locale} from "@workspace/i18n";

/**
 * Formats an ISO date string (e.g. "2026-10-14" or "2026-10-14T08:30:00Z")
 * using the user's locale (short date style).
 * Avoids UTC timezone shifts by parsing YYYY-MM-DD components.
 */
export function formatCareDate(dateStr: string | null | undefined, locale: Locale): string {
  if (!dateStr) return "—"
  const clean = dateStr.split("T")[0]
  if (!clean) return dateStr
  const parts = clean.split("-")
  if (parts.length === 3) {
    const y = Number(parts[0])
    const m = Number(parts[1]) - 1
    const d = Number(parts[2])
    const dt = new Date(y, m, d)
    if (!isNaN(dt.getTime())) {
      return formatDate(dt, locale, "short")
    }
  }
  const dt = new Date(dateStr)
  return isNaN(dt.getTime()) ? dateStr : formatDate(dt, locale, "short")
}
