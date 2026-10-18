/** Tenant policies (spec §5.2). The first listed value is the default. */

type CountMethod = { method: "full" } | { method: "sample"; samplePct: number }

export type StampDutyPolicy = {
  enabled: boolean
  rateBp: number
  minCentimes: number
  maxCentimes: number
}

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

const stampDuty: Definition<StampDutyPolicy> = {
  default: { enabled: false, rateBp: 100, minCentimes: 500, maxCentimes: 1_000_000 },
  validate: (value): value is StampDutyPolicy => {
    if (typeof value !== "object" || value === null) return false
    const v = value as {
      enabled?: unknown
      rateBp?: unknown
      minCentimes?: unknown
      maxCentimes?: unknown
    }
    return (
      typeof v.enabled === "boolean" &&
      typeof v.rateBp === "number" &&
      Number.isInteger(v.rateBp) &&
      v.rateBp >= 0 &&
      v.rateBp <= 10_000 &&
      typeof v.minCentimes === "number" &&
      Number.isSafeInteger(v.minCentimes) &&
      v.minCentimes >= 0 &&
      typeof v.maxCentimes === "number" &&
      Number.isSafeInteger(v.maxCentimes) &&
      v.maxCentimes >= v.minCentimes
    )
  },
}

const tvaRateBp: Definition<number> = {
  default: 0,
  validate: (value): value is number =>
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 10_000,
}

const invoiceHeader: Definition<string> = {
  default: "",
  validate: (value): value is string =>
    typeof value === "string" && value.length <= 500,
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
  "numbering.order_format": purchaseNumberPattern("CMD-{YYYY}-{#####}"),
  "numbering.delivery_format": purchaseNumberPattern("BL-{YYYY}-{#####}"),
  "numbering.invoice_format": purchaseNumberPattern("FAC-{YYYY}-{#####}"),
  "sales.tva_rate_bp": tvaRateBp,
  "sales.stamp_duty": stampDuty,
  "sales.invoice_header": invoiceHeader,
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
 * (e.g. count_method, stamp_duty) so clients cannot smuggle data into policy rows.
 */
export function normalizePolicyValue(key: PolicyKey, value: unknown): unknown {
  if (!validatePolicyValue(key, value)) return undefined
  if (key === "quality.count_method") {
    const v = value as CountMethod
    return v.method === "full" ? { method: "full" } : { method: "sample", samplePct: v.samplePct }
  }
  if (key === "sales.stamp_duty") {
    const v = value as StampDutyPolicy
    return {
      enabled: v.enabled,
      rateBp: v.rateBp,
      minCentimes: v.minCentimes,
      maxCentimes: v.maxCentimes,
    }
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
