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
      Number.isInteger(v.samplePct) &&
      v.samplePct >= 1 &&
      v.samplePct <= 100
    )
  },
}

const counterPattern = (fallback: string): Definition<string> => ({
  default: fallback,
  validate: (value): value is string =>
    typeof value === "string" && value.length <= 40 && /\{#+\}/.test(value),
})

const purchaseNumberPattern = (fallback: string): Definition<string> => {
  const base = counterPattern(fallback)
  return {
    default: fallback,
    validate: (value): value is string => base.validate(value) && value.includes("{YYYY}"),
  }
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
  "wages.daily_rate_divisor": oneOf("fixed_30", "calendar_days"),

  "quality.count_method": countMethod,
  "sales.reserve_on": oneOf("confirmation", "manual"),
  "sales.returns_go_to": oneOf("quality_review", "stock"),
  "numbering.batch_format": counterPattern("NUR-{YYYY}-{#####}"),
  "numbering.purchase_format": purchaseNumberPattern("ACH-{YYYY}-{#####}"),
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

/**
 * The canonical value to store, or undefined when invalid. Strips extra fields from object values
 * (e.g. count_method) so clients cannot smuggle data into policy rows.
 */
export function normalizePolicyValue(key: PolicyKey, value: unknown): unknown {
  if (!validatePolicyValue(key, value)) return undefined
  if (key === "quality.count_method") {
    const v = value as CountMethod
    return v.method === "full" ? { method: "full" } : { method: "sample", samplePct: v.samplePct }
  }
  return value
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
