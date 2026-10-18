import { convert, formatDZD   } from "@workspace/domain"
import type {CatalogSpec, FieldSpec} from "@workspace/domain";
import { formatNumber, intlLocale    } from "@workspace/i18n"
import type {Locale, MessageKey, Translator} from "@workspace/i18n";

import type { ReferenceOption } from "@/server/catalogs"

export const fieldLabel = (spec: CatalogSpec, field: FieldSpec) =>
  `catalogs.${spec.name}.fields.${field.name}` as MessageKey

export const optionLabel = (spec: CatalogSpec, field: FieldSpec, value: string) =>
  `catalogs.${spec.name}.options.${field.name}.${value}` as MessageKey

export function referenceLabel(option: ReferenceOption | undefined, locale: Locale) {
  if (!option) return "—"
  return locale === "fr" && option.labelFr ? option.labelFr : option.label
}

/** Display a stored value in the table. */
export function displayValue(
  spec: CatalogSpec,
  field: FieldSpec,
  value: unknown,
  ctx: { t: Translator; locale: Locale; references: Record<string, ReferenceOption[] | undefined> }
): string {
  if (value === null || value === undefined || value === "") {
    if (field.kind === "reference" && !field.required) {
      return ctx.t(`catalogs.${spec.name}.empty.${field.name}` as MessageKey)
    }
    return "—"
  }
  switch (field.kind) {
    case "money":
      return formatDZD(BigInt(String(value)), intlLocale(ctx.locale))
    case "number":
      return formatNumber(Number(value), ctx.locale)
    case "boolean":
      return value === true ? ctx.t("catalogs.common.yes") : ctx.t("catalogs.common.no")
    case "enum":
      return ctx.t(optionLabel(spec, field, String(value)))
    case "reference":
      return referenceLabel(
        ctx.references[field.name]?.find((option) => option.id === value),
        ctx.locale
      )
    default:
      return String(value)
  }
}

/** Stored value → editable text (decimal comma, as users type it). */
export function toDraftValue(field: FieldSpec, value: unknown): string | boolean {
  if (field.kind === "boolean") return value === true
  if (value === null || value === undefined) return ""
  if (field.kind === "money") {
    const centimes = BigInt(String(value))
    const negative = centimes < 0n
    const abs = negative ? -centimes : centimes
    return `${negative ? "-" : ""}${abs / 100n},${(abs % 100n).toString().padStart(2, "0")}`
  }
  if (field.kind === "number") {
    const stored = Number(value)
    const shown = field.storeAs ? convert(stored, field.storeAs.to, field.storeAs.from) : stored
    return String(shown).replace(".", ",")
  }
  return String(value)
}
