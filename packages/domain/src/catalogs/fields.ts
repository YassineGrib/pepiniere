import { ValidationError } from "../errors.ts"
import type { Permission } from "../permissions.ts"
import { toBase, type Unit } from "../units.ts"
import { isBlank, isParseError, parseOptionalMoney, parseOptionalNumber } from "./parse.ts"

/** Names of the catalogs editable in Settings (explicit to avoid a type cycle with the specs). */
export const CATALOG_NAMES = [
  "materials",
  "stock_locations",
  "tree_species",
  "seed_profiles",
  "wage_rules",
  "quality_criteria",
  "treatment_protocols",
  "price_lists",
  "suppliers",
] as const
export type CatalogName = (typeof CATALOG_NAMES)[number]

/**
 * Declarative description of one catalog field. The same spec drives server validation, storage
 * (snake_case column of `name`), the settings table and the edit form.
 */
export type FieldSpec = {
  name: string
  kind: "text" | "number" | "money" | "enum" | "boolean" | "reference"
  required?: boolean
  /** text */
  maxLength?: number
  ltr?: boolean
  /** number */
  min?: number
  max?: number
  integer?: boolean
  decimals?: number
  /** number entered in `from` and stored in `to` (e.g. kg → g) */
  storeAs?: { from: Unit; to: Unit }
  /** enum */
  options?: readonly string[]
  /** reference */
  catalog?: CatalogName
  /** default true */
  showInTable?: boolean
}

export type CatalogSpec = {
  name: CatalogName
  /** Postgres table name */
  table: string
  fields: readonly FieldSpec[]
  /** Unique per nursery (case-insensitive for text). */
  uniqueField?: string
  /** Field shown when another catalog references a record. */
  labelField: string
  /** Required to list the catalog at all (e.g. wage rules need wages.view). Writes always need settings.manage (or writePermission). */
  readPermission?: Permission
  /** Required permission to create, update or deactivate records (defaults to settings.manage). */
  writePermission?: Permission
}

export type CatalogValue = string | number | boolean | bigint | null
export type CatalogValues = Record<string, CatalogValue>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Returns the stored value, or an error key. */
function normalizeField(field: FieldSpec, raw: unknown): CatalogValue | { error: string } {
  if (field.kind === "boolean") {
    if (raw === undefined || raw === null) return false
    return typeof raw === "boolean" ? raw : { error: "errors.validation" }
  }
  if (isBlank(raw)) return field.required ? { error: "errors.field.required" } : null

  switch (field.kind) {
    case "text": {
      if (typeof raw !== "string" && typeof raw !== "number") return { error: "errors.validation" }
      const text = String(raw).trim()
      return text.length > (field.maxLength ?? 200) ? { error: "errors.field.range" } : text
    }
    case "number": {
      const parsed = parseOptionalNumber(raw, {
        integer: field.integer,
        min: field.min,
        max: field.max ?? 1e12,
        decimals: field.decimals,
      })
      if (isParseError(parsed) || parsed === null) return parsed
      return field.storeAs ? toBase(parsed, field.storeAs.from) / toBase(1, field.storeAs.to) : parsed
    }
    case "money":
      return parseOptionalMoney(raw)
    case "enum":
      return field.options?.includes(String(raw)) ? String(raw) : { error: "errors.field.choice" }
    case "reference":
      return typeof raw === "string" && UUID.test(raw.trim()) ? raw.trim().toLowerCase() : { error: "errors.field.reference" }
  }
}

/** Validates and converts user input for a catalog; throws ValidationError with per-field keys. */
export function normalizeRecord(spec: CatalogSpec, input: unknown): CatalogValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }
  const source = input as Record<string, unknown>
  const values: CatalogValues = {}
  const errors: Record<string, string> = {}
  for (const field of spec.fields) {
    const result = normalizeField(field, Object.hasOwn(source, field.name) ? source[field.name] : undefined)
    if (isParseError(result)) errors[field.name] = result.error
    else values[field.name] = result
  }
  if (Object.keys(errors).length > 0) throw new ValidationError(errors)
  return values
}
