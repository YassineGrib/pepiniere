import { normalizeRecord, type CatalogValues } from "../catalogs/fields.ts"
import { CATALOGS, isCatalogName } from "../catalogs/registry.ts"
import { ValidationError } from "../errors.ts"
import { POLICY_DEFINITIONS, validatePolicyValue, type PolicyKey } from "../policies.ts"
import { normalizeSachetType, type SachetTypeInput, type SachetTypeValues } from "../sachet-types.ts"
import type { TemplateDraft } from "./model.ts"

export type PlannedWrite =
  | { kind: "policy"; key: string; value: unknown }
  | { kind: "tenant"; field: "name" | "area"; value: unknown }
  | {
      kind: "catalogCreate"
      catalog: string
      values: Record<string, unknown>
      questionKey: string
      row?: number
    }

export type CurrentSettings = {
  policies: Record<string, unknown>
  tenant: { name: string; area?: number | null }
  catalogs: Record<string, { key: string }[]>
}

export type ApplyPlan = {
  writes: PlannedWrite[]
  rejected: { questionKey: string; row?: number; errors: Record<string, string> }[]
  manual: { questionKey: string; catalog: string }[]
  notes: { questionKey: string; value: unknown }[]
  unchanged: { questionKey: string; detail: string }[]
}

function isAnswerEmpty(val: unknown): boolean {
  if (val === null || val === undefined) return true
  if (typeof val === "string") return val.trim() === ""
  if (Array.isArray(val)) return val.length === 0
  return false
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a === "object" && a !== null && typeof b === "object" && b !== null) {
    if (Array.isArray(a) !== Array.isArray(b)) return false
    const aEntries = Object.entries(a as Record<string, unknown>)
    const bEntries = Object.entries(b as Record<string, unknown>)
    if (aEntries.length !== bEntries.length) return false
    return aEntries.every(([k, v]) => valuesEqual(v, (b as Record<string, unknown>)[k]))
  }
  return false
}

const TRUE_BOOLEAN_STRINGS = new Set(["true", "on", "yes", "oui", "نعم", "1"])
const FALSE_BOOLEAN_STRINGS = new Set(["false", "no", "non", "لا", "0"])

function coerceBoolean(raw: unknown): boolean | "invalid" {
  if (raw === true) return true
  if (raw === false || raw === undefined || raw === null) return false
  if (typeof raw === "string") {
    const trimmed = raw.trim().toLowerCase()
    if (trimmed === "") return false
    if (TRUE_BOOLEAN_STRINGS.has(trimmed)) return true
    if (FALSE_BOOLEAN_STRINGS.has(trimmed)) return false
    return "invalid"
  }
  return "invalid"
}

function toOptionalFieldInput(val: unknown): string | number {
  if (val === undefined || val === null) return ""
  if (typeof val === "number") return val
  if (typeof val === "string") return val.trim() === "" ? "" : val
  return String(val)
}

/**
 * Pure function planning how questionnaire answers apply to nursery settings.
 * Deterministic order (template sections/questions, then rows).
 */
export function planApply(
  template: Pick<TemplateDraft, "sections">,
  answers: Record<string, unknown>,
  current: CurrentSettings
): ApplyPlan {
  const writes: PlannedWrite[] = []
  const rejected: { questionKey: string; row?: number; errors: Record<string, string> }[] = []
  const manual: { questionKey: string; catalog: string }[] = []
  const notes: { questionKey: string; value: unknown }[] = []
  const unchanged: { questionKey: string; detail: string }[] = []

  const catalogKeySets = new Map<string, Set<string>>()
  function getCatalogKeySet(catalog: string): Set<string> {
    let set = catalogKeySets.get(catalog)
    if (!set) {
      const list = current.catalogs[catalog] ?? []
      set = new Set(list.map((item) => item.key.trim().toLowerCase()))
      catalogKeySets.set(catalog, set)
    }
    return set
  }

  for (const section of template.sections) {
    for (const question of section.questions) {
      const val = answers[question.key]
      if (isAnswerEmpty(val)) {
        continue
      }

      const binding = question.binding
      if (!binding) {
        notes.push({ questionKey: question.key, value: val })
        continue
      }

      switch (binding.target) {
        case "policy": {
          const policyKey = binding.key as PolicyKey
          let mappedValue: unknown = val

          if (policyKey === "stock.allow_negative") {
            if (val === "false" || val === false) {
              mappedValue = false
            }
          } else if (policyKey === "quality.count_method") {
            if (val === "full") {
              mappedValue = { method: "full" }
            } else if (val === "sample") {
              let samplePct = 10
              const currentPolicy = current.policies[policyKey]
              if (
                typeof currentPolicy === "object" &&
                currentPolicy !== null &&
                "samplePct" in currentPolicy &&
                typeof (currentPolicy as { samplePct?: unknown }).samplePct === "number"
              ) {
                samplePct = (currentPolicy as { samplePct: number }).samplePct
              } else {
                const def = POLICY_DEFINITIONS["quality.count_method"]?.default
                if (
                  typeof def === "object" &&
                  def !== null &&
                  "samplePct" in def &&
                  typeof (def as { samplePct?: unknown }).samplePct === "number"
                ) {
                  samplePct = (def as { samplePct: number }).samplePct
                }
              }
              mappedValue = { method: "sample", samplePct }
            }
          }

          if (validatePolicyValue(policyKey, mappedValue)) {
            if (valuesEqual(mappedValue, current.policies[policyKey])) {
              unchanged.push({ questionKey: question.key, detail: policyKey })
            } else {
              writes.push({ kind: "policy", key: policyKey, value: mappedValue })
            }
          } else {
            rejected.push({
              questionKey: question.key,
              errors: { [question.key]: "errors.questionnaire.answer.invalid" },
            })
          }
          break
        }

        case "tenant": {
          const field = binding.field as "name" | "area"
          if (field === "name") {
            const nameVal = String(val).trim()
            if (nameVal === current.tenant.name) {
              unchanged.push({ questionKey: question.key, detail: "name" })
            } else {
              writes.push({ kind: "tenant", field: "name", value: nameVal })
            }
          } else if (field === "area") {
            const areaVal = typeof val === "number" ? val : Number(val)
            if (areaVal === current.tenant.area) {
              unchanged.push({ questionKey: question.key, detail: "area" })
            } else {
              writes.push({ kind: "tenant", field: "area", value: areaVal })
            }
          }
          break
        }

        case "catalog": {
          if (binding.catalog === "soil_recipes" || binding.catalog === "care_programs") {
            manual.push({ questionKey: question.key, catalog: binding.catalog })
            break
          }

          const catKeys = getCatalogKeySet(binding.catalog)

          if (binding.mode === "values") {
            let items: string[] = []
            if (Array.isArray(val)) {
              items = (val as unknown[]).map((x) => String(x).trim()).filter((x) => x.length > 0)
            } else if (typeof val === "string") {
              items = val
                .split(/\r?\n/)
                .map((line) => line.trim())
                .filter((line) => line.length > 0)
            } else {
              const s = String(val).trim()
              if (s.length > 0) items = [s]
            }

            for (const itemText of items) {
              const lower = itemText.toLowerCase()
              if (catKeys.has(lower)) {
                unchanged.push({ questionKey: question.key, detail: itemText })
              } else {
                let createValues: Record<string, unknown>
                if (binding.catalog === "tree_species") {
                  createValues = { nameAr: itemText, nameFr: itemText, category: "other" }
                } else {
                  createValues = { [binding.field]: itemText }
                }
                writes.push({
                  kind: "catalogCreate",
                  catalog: binding.catalog,
                  values: createValues,
                  questionKey: question.key,
                })
                catKeys.add(lower)
              }
            }
            break
          }

          if (binding.mode === "rows") {
            const rows = Array.isArray(val) ? (val as Record<string, unknown>[]) : []
            for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
              const rawRow = rows[rowIndex] ?? {}
              const catalogInput: Record<string, unknown> = {}
              for (const [colKey, targetField] of Object.entries(binding.fieldMap)) {
                if (Object.hasOwn(rawRow, colKey)) {
                  catalogInput[targetField] = rawRow[colKey]
                }
              }
              for (const [k, v] of Object.entries(rawRow)) {
                if (!Object.keys(binding.fieldMap).includes(k) && !Object.hasOwn(catalogInput, k)) {
                  catalogInput[k] = v
                }
              }

              if (binding.catalog === "sachet_types") {
                const reusableRaw = catalogInput.reusable
                const coercedReusable = coerceBoolean(reusableRaw)
                if (coercedReusable === "invalid") {
                  rejected.push({
                    questionKey: question.key,
                    row: rowIndex,
                    errors: { reusable: "errors.field.choice" },
                  })
                  continue
                }

                const rawCode =
                  catalogInput.code !== undefined && catalogInput.code !== null
                    ? String(catalogInput.code).trim()
                    : ""
                let rawName =
                  catalogInput.name !== undefined && catalogInput.name !== null
                    ? String(catalogInput.name).trim()
                    : ""
                if (!rawName) {
                  rawName = rawCode
                }

                const sachetInput: SachetTypeInput = {
                  code: rawCode,
                  name: rawName,
                  lengthCm: toOptionalFieldInput(catalogInput.lengthCm),
                  widthCm: toOptionalFieldInput(catalogInput.widthCm),
                  thicknessMicron: toOptionalFieldInput(catalogInput.thicknessMicron),
                  fillWeightKg: toOptionalFieldInput(catalogInput.fillWeightKg),
                  emptyWeightG: toOptionalFieldInput(catalogInput.emptyWeightG),
                  drainHoles: toOptionalFieldInput(catalogInput.drainHoles),
                  reusable: coercedReusable,
                  unitPriceDzd: toOptionalFieldInput(catalogInput.unitPriceDzd),
                }

                let norm: SachetTypeValues
                try {
                  norm = normalizeSachetType(sachetInput)
                } catch (err) {
                  if (err instanceof ValidationError) {
                    rejected.push({
                      questionKey: question.key,
                      row: rowIndex,
                      errors: err.fieldErrors,
                    })
                  } else {
                    rejected.push({
                      questionKey: question.key,
                      row: rowIndex,
                      errors: { form: "errors.validation" },
                    })
                  }
                  continue
                }

                const uniqueVal = norm.code.trim()
                const lower = uniqueVal.toLowerCase()
                if (catKeys.has(lower)) {
                  unchanged.push({ questionKey: question.key, detail: uniqueVal })
                } else {
                  writes.push({
                    kind: "catalogCreate",
                    catalog: "sachet_types",
                    values: norm as unknown as Record<string, unknown>,
                    questionKey: question.key,
                    row: rowIndex,
                  })
                  catKeys.add(lower)
                }
              } else if (isCatalogName(binding.catalog)) {
                const spec = CATALOGS[binding.catalog]
                let hasInvalidBoolean = false
                for (const field of spec.fields) {
                  if (field.kind === "boolean" && Object.hasOwn(catalogInput, field.name)) {
                    const coerced = coerceBoolean(catalogInput[field.name])
                    if (coerced === "invalid") {
                      rejected.push({
                        questionKey: question.key,
                        row: rowIndex,
                        errors: { [field.name]: "errors.field.choice" },
                      })
                      hasInvalidBoolean = true
                      break
                    }
                    catalogInput[field.name] = coerced
                  }
                }
                if (hasInvalidBoolean) {
                  continue
                }

                let norm: CatalogValues
                try {
                  norm = normalizeRecord(spec, catalogInput)
                } catch (err) {
                  if (err instanceof ValidationError) {
                    rejected.push({
                      questionKey: question.key,
                      row: rowIndex,
                      errors: err.fieldErrors,
                    })
                  } else {
                    rejected.push({
                      questionKey: question.key,
                      row: rowIndex,
                      errors: { form: "errors.validation" },
                    })
                  }
                  continue
                }

                const uniqueField = spec.uniqueField ?? spec.labelField
                const uniqueVal = String(norm[uniqueField] ?? "").trim()
                const lower = uniqueVal.toLowerCase()
                if (uniqueVal && catKeys.has(lower)) {
                  unchanged.push({ questionKey: question.key, detail: uniqueVal })
                } else {
                  writes.push({
                    kind: "catalogCreate",
                    catalog: binding.catalog,
                    values: norm as unknown as Record<string, unknown>,
                    questionKey: question.key,
                    row: rowIndex,
                  })
                  if (uniqueVal) catKeys.add(lower)
                }
              }
            }
            break
          }
          break
        }
      }
    }
  }

  return { writes, rejected, manual, notes, unchanged }
}
