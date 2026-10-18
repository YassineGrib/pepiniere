import { describe, expect, test } from "vitest"

import {
  POLICY_DEFINITIONS,
  normalizePolicyValue,
  resolvePolicies,
  validatePolicyValue,
} from "./policies.ts"

describe("policies", () => {
  test("defaults match spec §5.2", () => {
    expect(resolvePolicies([])).toEqual({
      "costing.valuation": "weighted_average",
      "costing.include_transport_in_material": true,
      "costing.overhead_allocation": "per_sachet",
      "stock.allow_negative": false,
      "production.over_consumption": "needs_approval",
      "production.base_unit_of_output": "healthy_seedling",
      "wages.pay_period": "weekly",
      "wages.require_supervisor_approval": true,
      "wages.daily_rate_divisor": "fixed_30",
      "quality.count_method": { method: "full" },
      "sales.reserve_on": "confirmation",
      "sales.returns_go_to": "quality_review",
      "numbering.batch_format": "NUR-{YYYY}-{#####}",
      "numbering.purchase_format": "ACH-{YYYY}-{#####}",
      "numbering.order_format": "CMD-{YYYY}-{#####}",
      "numbering.delivery_format": "BL-{YYYY}-{#####}",
      "numbering.invoice_format": "FAC-{YYYY}-{#####}",
      "sales.tva_rate_bp": 0,
      "sales.stamp_duty": {
        enabled: false,
        rateBp: 100,
        minCentimes: 500,
        maxCentimes: 1_000_000,
      },
      "sales.invoice_header": "",
      "locale.default_language": "ar",
      "display.weight_unit": "ton",
    })
    expect(Object.keys(POLICY_DEFINITIONS)).toHaveLength(22)
  })

  test("defaults appear in resolvePolicies([])", () => {
    const policies = resolvePolicies([])
    expect(policies["numbering.order_format"]).toBe("CMD-{YYYY}-{#####}")
    expect(policies["numbering.delivery_format"]).toBe("BL-{YYYY}-{#####}")
    expect(policies["numbering.invoice_format"]).toBe("FAC-{YYYY}-{#####}")
    expect(policies["sales.tva_rate_bp"]).toBe(0)
    expect(policies["sales.stamp_duty"]).toEqual({
      enabled: false,
      rateBp: 100,
      minCentimes: 500,
      maxCentimes: 1_000_000,
    })
    expect(policies["sales.invoice_header"]).toBe("")
  })

  test("stored valid value overrides the default", () => {
    expect(
      resolvePolicies([{ key: "costing.valuation", value: "fifo" }])[
        "costing.valuation"
      ],
    ).toBe("fifo")
  })

  test("invalid stored policy falls back to default", () => {
    expect(
      resolvePolicies([{ key: "costing.valuation", value: "lifo" }])[
        "costing.valuation"
      ],
    ).toBe("weighted_average")
  })

  test("unknown keys are ignored", () => {
    expect(resolvePolicies([{ key: "nope", value: 1 }])).not.toHaveProperty("nope")
  })

  test("count method sample percentage is bounded", () => {
    expect(
      validatePolicyValue("quality.count_method", {
        method: "sample",
        samplePct: 10,
      }),
    ).toBe(true)
    expect(
      validatePolicyValue("quality.count_method", {
        method: "sample",
        samplePct: 0,
      }),
    ).toBe(false)
    expect(
      validatePolicyValue("quality.count_method", {
        method: "sample",
        samplePct: 101,
      }),
    ).toBe(false)
    expect(validatePolicyValue("quality.count_method", { method: "full" })).toBe(
      true,
    )
  })

  test("batch format needs a counter placeholder", () => {
    expect(
      validatePolicyValue("numbering.batch_format", "LOT-{YYYY}-{####}"),
    ).toBe(true)
    expect(validatePolicyValue("numbering.batch_format", "LOT-2026")).toBe(false)
  })

  test("purchase format needs a counter placeholder and {YYYY}", () => {
    expect(
      validatePolicyValue("numbering.purchase_format", "ACH-{YYYY}-{####}"),
    ).toBe(true)
    expect(
      validatePolicyValue("numbering.purchase_format", "ACH-{####}"),
    ).toBe(false)
    expect(validatePolicyValue("numbering.purchase_format", "ACH-2026")).toBe(
      false,
    )
  })

  test("sales numbering formats need the year and a counter", () => {
    expect(
      validatePolicyValue("numbering.order_format", "CMD-{YYYY}-{#####}"),
    ).toBe(true)
    expect(validatePolicyValue("numbering.order_format", "CMD-{####}")).toBe(
      false,
    )
    expect(
      validatePolicyValue("numbering.delivery_format", "BL-{YYYY}-{#####}"),
    ).toBe(true)
    expect(validatePolicyValue("numbering.delivery_format", "BL-{####}")).toBe(
      false,
    )
    expect(
      validatePolicyValue("numbering.invoice_format", "FAC-{YYYY}-{#####}"),
    ).toBe(true)
    expect(validatePolicyValue("numbering.invoice_format", "FAC-{####}")).toBe(
      false,
    )
  })

  test("TVA rate is basis points", () => {
    expect(validatePolicyValue("sales.tva_rate_bp", 900)).toBe(true)
    expect(validatePolicyValue("sales.tva_rate_bp", 0)).toBe(true)
    expect(validatePolicyValue("sales.tva_rate_bp", 10_000)).toBe(true)
    expect(validatePolicyValue("sales.tva_rate_bp", 10_001)).toBe(false)
    expect(validatePolicyValue("sales.tva_rate_bp", 9.5)).toBe(false)
    expect(validatePolicyValue("sales.tva_rate_bp", -1)).toBe(false)
    expect(validatePolicyValue("sales.tva_rate_bp", "900")).toBe(false)
  })

  test("stamp duty object is checked and normalized", () => {
    expect(
      validatePolicyValue("sales.stamp_duty", {
        enabled: true,
        rateBp: 100,
        minCentimes: 500,
        maxCentimes: 1_000_000,
      }),
    ).toBe(true)

    // max < min invalid
    expect(
      validatePolicyValue("sales.stamp_duty", {
        enabled: true,
        rateBp: 100,
        minCentimes: 1_000,
        maxCentimes: 500,
      }),
    ).toBe(false)

    // extra field stripped
    expect(
      normalizePolicyValue("sales.stamp_duty", {
        enabled: true,
        rateBp: 100,
        minCentimes: 500,
        maxCentimes: 1_000_000,
        junk: "ignored",
      }),
    ).toEqual({
      enabled: true,
      rateBp: 100,
      minCentimes: 500,
      maxCentimes: 1_000_000,
    })
  })

  test("invoice header is short text", () => {
    expect(validatePolicyValue("sales.invoice_header", "NIF 000160012345678")).toBe(
      true,
    )
    expect(validatePolicyValue("sales.invoice_header", "X".repeat(500))).toBe(
      true,
    )
    // 501 chars invalid
    expect(validatePolicyValue("sales.invoice_header", "X".repeat(501))).toBe(
      false,
    )
  })

  test("boolean policies reject non-booleans", () => {
    expect(validatePolicyValue("wages.require_supervisor_approval", "yes")).toBe(
      false,
    )
    expect(validatePolicyValue("wages.require_supervisor_approval", false)).toBe(
      true,
    )
  })

  test("wages daily rate divisor accepts fixed_30 or calendar_days", () => {
    expect(validatePolicyValue("wages.daily_rate_divisor", "fixed_30")).toBe(
      true,
    )
    expect(validatePolicyValue("wages.daily_rate_divisor", "calendar_days")).toBe(
      true,
    )
    expect(validatePolicyValue("wages.daily_rate_divisor", "other")).toBe(false)
  })
})

describe("normalizePolicyValue (review fixes)", () => {
  test("count_method keeps only canonical fields", () => {
    expect(
      normalizePolicyValue("quality.count_method", {
        method: "full",
        junk: "x",
      }),
    ).toEqual({ method: "full" })
    expect(
      normalizePolicyValue("quality.count_method", {
        method: "sample",
        samplePct: 10,
        junk: 1,
      }),
    ).toEqual({
      method: "sample",
      samplePct: 10,
    })
  })

  test("sample percentage must be a whole number from 1 to 100", () => {
    expect(
      validatePolicyValue("quality.count_method", {
        method: "sample",
        samplePct: 0.0001,
      }),
    ).toBe(false)
    expect(
      validatePolicyValue("quality.count_method", {
        method: "sample",
        samplePct: 12.5,
      }),
    ).toBe(false)
  })

  test("batch and purchase formats are at most 40 characters", () => {
    expect(
      validatePolicyValue("numbering.batch_format", `${"X".repeat(40)}{#}`),
    ).toBe(false)
    expect(
      validatePolicyValue("numbering.batch_format", "NUR-{YYYY}-{#####}"),
    ).toBe(true)
    expect(
      validatePolicyValue("numbering.purchase_format", `${"X".repeat(40)}{#}`),
    ).toBe(false)
    expect(
      validatePolicyValue("numbering.purchase_format", "ACH-{YYYY}-{#####}"),
    ).toBe(true)
  })

  test("invalid values normalise to undefined", () => {
    expect(normalizePolicyValue("costing.valuation", "lifo")).toBeUndefined()
  })
})
