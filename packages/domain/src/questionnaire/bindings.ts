import { CATALOGS } from "../catalogs/registry.ts"
import type { PolicyKey } from "../policies.ts"
import { CARE_PROGRAM_FIELDS } from "../care-programs.ts"
import { RECIPE_FIELDS } from "../recipes.ts"
import { SACHET_TYPE_FIELDS } from "../sachet-types.ts"
import type { QuestionValues } from "./model.ts"

export type PolicyTargetKind = "enum" | "boolean" | "number" | "text"

export type PolicyTarget = {
  kind: PolicyTargetKind
  values?: readonly string[]
}

const DERIVED_POLICIES: Record<PolicyKey, PolicyTarget> = {
  "costing.valuation": { kind: "enum", values: ["weighted_average", "fifo"] },
  "costing.include_transport_in_material": { kind: "boolean" },
  "costing.overhead_allocation": {
    kind: "enum",
    values: ["per_sachet", "per_batch_days", "none"],
  },
  // Stored values in policies.ts are the boolean false and string "with_permission".
  // Option slugs must be strings, so "false" is kept; apply() (phase 1d-3b) maps it to boolean false.
  "stock.allow_negative": { kind: "enum", values: ["false", "with_permission"] },
  "production.over_consumption": {
    kind: "enum",
    values: ["needs_approval", "allow", "block"],
  },
  "production.base_unit_of_output": {
    kind: "enum",
    values: ["healthy_seedling", "sown_sachet", "ready_seedling"],
  },
  "wages.pay_period": { kind: "enum", values: ["weekly", "daily", "monthly"] },
  "wages.require_supervisor_approval": { kind: "boolean" },
  "wages.daily_rate_divisor": { kind: "enum", values: ["fixed_30", "calendar_days"] },

  // Stored value in policies.ts is CountMethod object ({ method: "full" } | { method: "sample", samplePct }).
  // In the questionnaire, choice options are "full" / "sample"; apply() (phase 1d-3b) maps "sample" to { method: "sample", samplePct: <default> } (and "full" to { method: "full" }).
  "quality.count_method": { kind: "enum", values: ["full", "sample"] },
  "sales.reserve_on": { kind: "enum", values: ["confirmation", "manual"] },
  "sales.returns_go_to": { kind: "enum", values: ["quality_review", "stock"] },
  "sales.tva_rate_bp": { kind: "number" },
  "sales.stamp_duty": { kind: "boolean" },
  "sales.invoice_header": { kind: "text" },
  "numbering.batch_format": { kind: "text" },
  "numbering.purchase_format": { kind: "text" },
  "numbering.order_format": { kind: "text" },
  "numbering.delivery_format": { kind: "text" },
  "numbering.invoice_format": { kind: "text" },
  "locale.default_language": { kind: "enum", values: ["ar", "fr"] },
  "display.weight_unit": { kind: "enum", values: ["ton", "kg"] },
}

const engineCatalogs: Record<string, readonly string[]> = Object.fromEntries(
  Object.entries(CATALOGS).map(([name, spec]) => [name, spec.fields.map((f) => f.name)])
)

export const BINDING_TARGETS = {
  policies: DERIVED_POLICIES,
  catalogs: {
    ...engineCatalogs,
    sachet_types: SACHET_TYPE_FIELDS,
    soil_recipes: RECIPE_FIELDS,
    care_programs: CARE_PROGRAM_FIELDS,
  } as Record<string, readonly string[]>,
  tenantFields: ["name", "area"] as const,
}

export type BindingTargets = typeof BINDING_TARGETS

export function checkBinding(
  question: QuestionValues,
  targets: {
    policies: Record<string, PolicyTarget>
    catalogs: Record<string, readonly string[]>
    tenantFields: readonly string[]
  } = BINDING_TARGETS
): string | null {
  const binding = question.binding
  if (!binding) return null

  switch (binding.target) {
    case "policy": {
      if (!Object.hasOwn(targets.policies, binding.key)) {
        return "errors.questionnaire.binding.unknownKey"
      }
      const policy = targets.policies[binding.key]
      if (!policy) return "errors.questionnaire.binding.unknownKey"

      switch (policy.kind) {
        case "enum": {
          if (question.type !== "choice") {
            return "errors.questionnaire.binding.typeMismatch"
          }
          const allowed = new Set(policy.values ?? [])
          if (question.options) {
            for (const opt of question.options) {
              if (!allowed.has(opt.value)) {
                return "errors.questionnaire.binding.optionNotAllowed"
              }
            }
          }
          return null
        }
        case "boolean": {
          if (question.type !== "boolean") {
            return "errors.questionnaire.binding.typeMismatch"
          }
          return null
        }
        case "number": {
          if (question.type !== "number") {
            return "errors.questionnaire.binding.typeMismatch"
          }
          return null
        }
        case "text": {
          if (question.type !== "text" && question.type !== "long_text") {
            return "errors.questionnaire.binding.typeMismatch"
          }
          return null
        }
        default:
          return "errors.questionnaire.binding.typeMismatch"
      }
    }

    case "catalog": {
      if (!Object.hasOwn(targets.catalogs, binding.catalog)) {
        return "errors.questionnaire.binding.unknownTarget"
      }
      const catalogFields = targets.catalogs[binding.catalog]
      if (!catalogFields) {
        return "errors.questionnaire.binding.unknownTarget"
      }

      if (binding.mode === "rows") {
        if (question.type !== "repeater") {
          return "errors.questionnaire.binding.typeMismatch"
        }
        const entries = Object.entries(binding.fieldMap)
        if (entries.length === 0) {
          return "errors.questionnaire.binding.unknownField"
        }
        const columnKeys = new Set((question.columns ?? []).map((c) => c.key))
        for (const colKey of Object.keys(binding.fieldMap)) {
          if (!columnKeys.has(colKey)) {
            return "errors.questionnaire.binding.unknownColumn"
          }
        }
        for (const field of Object.values(binding.fieldMap)) {
          if (!catalogFields.includes(field)) {
            return "errors.questionnaire.binding.unknownField"
          }
        }
        const seenFields = new Set<string>()
        for (const field of Object.values(binding.fieldMap)) {
          if (seenFields.has(field)) {
            return "errors.questionnaire.binding.duplicateField"
          }
          seenFields.add(field)
        }
        return null
      }

      if (binding.mode === "values") {
        if (
          question.type !== "text" &&
          question.type !== "long_text" &&
          question.type !== "multi_choice"
        ) {
          return "errors.questionnaire.binding.typeMismatch"
        }
        if (!catalogFields.includes(binding.field)) {
          return "errors.questionnaire.binding.unknownField"
        }
        return null
      }

      return "errors.questionnaire.binding.unknownTarget"
    }

    case "tenant": {
      if (!targets.tenantFields.includes(binding.field)) {
        return "errors.questionnaire.binding.unknownField"
      }
      if (binding.field === "name" && question.type !== "text") {
        return "errors.questionnaire.binding.typeMismatch"
      }
      if (binding.field === "area" && question.type !== "number") {
        return "errors.questionnaire.binding.typeMismatch"
      }
      return null
    }

    default:
      return "errors.questionnaire.binding.unknownTarget"
  }
}
