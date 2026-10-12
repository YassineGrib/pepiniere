/** Tenant policies (spec §5.2). The first listed value is the default. */

type CountMethod = { method: "full" } | { method: "sample"; samplePct: number }

type Definition<T> = { default: T; validate: (value: unknown) => value is T }

function oneOf<const T extends readonly unknown[]>(...values: T): Definition<T[number]> {
  return {
    default: values[0],
    validate: (value): value is T[number] => values.includes(value),
  }
}

const boolean = (fallback: boolean): Definition<boolean> => ({
  default: fallback,
  validate: (value): value is boolean => typeof value === "boolean",
})

const countMethod: Definition<CountMethod> = {
  default: { method: "full" },
  validate: (value): value is CountMethod => {
    if (typeof value !== "object" || value === null) return false
    const v = value as { method?: unknown; samplePct?: unknown }
    if (v.method === "full") return true
    return (
      v.method === "sample" &&
      typeof v.samplePct === "number" &&
      v.samplePct > 0 &&
      v.samplePct <= 100
    )
  },
}

const counterPattern: Definition<string> = {
  default: "NUR-{YYYY}-{#####}",
  validate: (value): value is string => typeof value === "string" && /\{#+\}/.test(value),
}

export const POLICY_DEFINITIONS = {
  "costing.valuation": oneOf("weighted_average", "fifo"),
  "costing.include_transport_in_material": boolean(true),
  "costing.overhead_allocation": oneOf("per_sachet", "per_batch_days", "none"),
  "stock.allow_negative": oneOf(false, "with_permission"),
  "production.over_consumption": oneOf("needs_approval", "allow", "block"),
  "production.base_unit_of_output": oneOf("healthy_seedling", "sown_sachet", "ready_seedling"),
  "wages.pay_period": oneOf("weekly", "daily", "monthly"),
  "wages.require_supervisor_approval": boolean(true),
  "quality.count_method": countMethod,
  "sales.reserve_on": oneOf("confirmation", "manual"),
  "sales.returns_go_to": oneOf("quality_review", "stock"),
  "numbering.batch_format": counterPattern,
  "locale.default_language": oneOf("ar", "fr"),
  "display.weight_unit": oneOf("ton", "kg"),
}

export type PolicyKey = keyof typeof POLICY_DEFINITIONS
export type PolicyValue<TKey extends PolicyKey> = (typeof POLICY_DEFINITIONS)[TKey]["default"]
export type Policies = { [TKey in PolicyKey]: PolicyValue<TKey> }

function isPolicyKey(key: string): key is PolicyKey {
  return Object.hasOwn(POLICY_DEFINITIONS, key)
}

export function validatePolicyValue(key: PolicyKey, value: unknown) {
  return POLICY_DEFINITIONS[key].validate(value)
}

export function resolvePolicies(stored: ReadonlyArray<{ key: string; value: unknown }>): Policies {
  const policies = Object.fromEntries(
    Object.entries(POLICY_DEFINITIONS).map(([key, def]) => [key, def.default])
  ) as Policies
  for (const { key, value } of stored) {
    if (isPolicyKey(key) && validatePolicyValue(key, value)) {
      ;(policies as Record<PolicyKey, unknown>)[key] = value
    }
  }
  return policies
}
