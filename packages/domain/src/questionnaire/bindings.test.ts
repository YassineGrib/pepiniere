import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import { POLICY_DEFINITIONS, type PolicyKey, validatePolicyValue } from "../policies.ts"
import { BINDING_TARGETS, checkBinding } from "./bindings.ts"
import { normalizeQuestion, type QuestionValues } from "./model.ts"

function makeQuestion(overrides: Partial<QuestionValues>): QuestionValues {
  return {
    key: "test_q",
    type: "text",
    labelAr: "سؤال تجريبي",
    labelFr: "Question test",
    helpAr: null,
    helpFr: null,
    required: false,
    unit: null,
    options: null,
    columns: null,
    binding: null,
    ...overrides,
  }
}

describe("BINDING_TARGETS registry", () => {
  test("policy keys match POLICY_DEFINITIONS and values validate against policy definitions", () => {
    const bindingPolicyKeys = Object.keys(BINDING_TARGETS.policies).sort()
    const definedPolicyKeys = Object.keys(POLICY_DEFINITIONS).sort()
    expect(bindingPolicyKeys).toEqual(definedPolicyKeys)

    for (const [keyStr, target] of Object.entries(BINDING_TARGETS.policies)) {
      const key = keyStr as PolicyKey

      if (target.kind === "boolean") {
        if (key === "sales.stamp_duty") {
          expect(
            validatePolicyValue(key, {
              enabled: true,
              rateBp: 100,
              minCentimes: 500,
              maxCentimes: 1_000_000,
            }),
          ).toBe(true)
          expect(
            validatePolicyValue(key, {
              enabled: false,
              rateBp: 100,
              minCentimes: 500,
              maxCentimes: 1_000_000,
            }),
          ).toBe(true)
        } else {
          expect(validatePolicyValue(key, true)).toBe(true)
          expect(validatePolicyValue(key, false)).toBe(true)
        }
      } else if (target.kind === "enum") {
        if (key === "quality.count_method") {
          expect(validatePolicyValue(key, { method: "full" })).toBe(true)
          expect(validatePolicyValue(key, { method: "sample", samplePct: 10 })).toBe(true)
        } else if (key === "stock.allow_negative") {
          // Stored values are boolean false and string "with_permission"
          expect(validatePolicyValue(key, false)).toBe(true)
          expect(validatePolicyValue(key, "with_permission")).toBe(true)
        } else {
          expect(target.values).toBeDefined()
          for (const val of target.values ?? []) {
            expect(validatePolicyValue(key, val)).toBe(true)
          }
        }
      }
    }
  })

  test("policies are derived from POLICY_DEFINITIONS", () => {
    expect(BINDING_TARGETS.policies).toHaveProperty("costing.valuation")
    expect(BINDING_TARGETS.policies["costing.valuation"]).toEqual({
      kind: "enum",
      values: ["weighted_average", "fifo"],
    })
    expect(BINDING_TARGETS.policies["costing.include_transport_in_material"]).toEqual({
      kind: "boolean",
    })
    expect(BINDING_TARGETS.policies["costing.overhead_allocation"]).toEqual({
      kind: "enum",
      values: ["per_sachet", "per_batch_days", "none"],
    })
    expect(BINDING_TARGETS.policies["stock.allow_negative"]).toEqual({
      kind: "enum",
      values: ["false", "with_permission"],
    })
    expect(BINDING_TARGETS.policies["wages.require_supervisor_approval"]).toEqual({
      kind: "boolean",
    })
    expect(BINDING_TARGETS.policies["quality.count_method"]).toEqual({
      kind: "enum",
      values: ["full", "sample"],
    })
  })

  test("catalogs includes engine catalogs and static domain lists", () => {
    // Engine catalogs
    expect(BINDING_TARGETS.catalogs).toHaveProperty("materials")
    expect(BINDING_TARGETS.catalogs["materials"]).toContain("name")
    expect(BINDING_TARGETS.catalogs["materials"]).toContain("category")

    expect(BINDING_TARGETS.catalogs).toHaveProperty("tree_species")
    expect(BINDING_TARGETS.catalogs["tree_species"]).toContain("nameAr")
    expect(BINDING_TARGETS.catalogs["tree_species"]).toContain("nameFr")

    // Added domain catalogs
    expect(BINDING_TARGETS.catalogs).toHaveProperty("sachet_types")
    expect(BINDING_TARGETS.catalogs["sachet_types"]).toContain("code")
    expect(BINDING_TARGETS.catalogs["sachet_types"]).toContain("name")

    expect(BINDING_TARGETS.catalogs).toHaveProperty("soil_recipes")
    expect(BINDING_TARGETS.catalogs["soil_recipes"]).toContain("name")
    expect(BINDING_TARGETS.catalogs["soil_recipes"]).toContain("fertilizerStage")
    expect(BINDING_TARGETS.catalogs["soil_recipes"]).toContain("items.materialId")
    expect(BINDING_TARGETS.catalogs["soil_recipes"]).toContain("items.quantityKg")

    expect(BINDING_TARGETS.catalogs).toHaveProperty("care_programs")
    expect(BINDING_TARGETS.catalogs["care_programs"]).toContain("name")
    expect(BINDING_TARGETS.catalogs["care_programs"]).toContain("steps.type")
    expect(BINDING_TARGETS.catalogs["care_programs"]).toContain("steps.startDay")
  })

  test("no field name in BINDING_TARGETS.catalogs contains '_'", () => {
    for (const [catalogName, fields] of Object.entries(BINDING_TARGETS.catalogs)) {
      for (const field of fields) {
        expect(field, `Catalog ${catalogName} field ${field} contains underscore`).not.toContain("_")
      }
    }
  })

  test("tenantFields lists allowed fields", () => {
    expect(BINDING_TARGETS.tenantFields).toEqual(["name", "area"])
  })
})

describe("checkBinding", () => {
  test("returns null when binding is null", () => {
    const q = makeQuestion({ binding: null })
    expect(checkBinding(q)).toBeNull()
  })

  describe("policy binding", () => {
    test("returns unknownKey for unknown policy", () => {
      const q = makeQuestion({
        binding: { target: "policy", key: "nonexistent.policy" },
      })
      expect(checkBinding(q)).toBe("errors.questionnaire.binding.unknownKey")
    })

    test("policy kind enum: requires choice question with allowed options", () => {
      // Type mismatch: text question bound to enum policy
      const qWrongType = makeQuestion({
        type: "text",
        binding: { target: "policy", key: "costing.valuation" },
      })
      expect(checkBinding(qWrongType)).toBe("errors.questionnaire.binding.typeMismatch")

      // Valid choice question with allowed options
      const qValid = makeQuestion({
        type: "choice",
        options: [
          { value: "weighted_average", labelAr: "متوسط", labelFr: "Moyen" },
          { value: "fifo", labelAr: "فيفو", labelFr: "FIFO" },
        ],
        binding: { target: "policy", key: "costing.valuation" },
      })
      expect(checkBinding(qValid)).toBeNull()

      // Valid choice question with subset of allowed options
      const qSubset = makeQuestion({
        type: "choice",
        options: [{ value: "fifo", labelAr: "فيفو", labelFr: "FIFO" }],
        binding: { target: "policy", key: "costing.valuation" },
      })
      expect(checkBinding(qSubset)).toBeNull()

      // Choice question with disallowed option
      const qDisallowed = makeQuestion({
        type: "choice",
        options: [
          { value: "weighted_average", labelAr: "متوسط", labelFr: "Moyen" },
          { value: "lifo", labelAr: "ليفو", labelFr: "LIFO" },
        ],
        binding: { target: "policy", key: "costing.valuation" },
      })
      expect(checkBinding(qDisallowed)).toBe("errors.questionnaire.binding.optionNotAllowed")
    })

    test("policy kind boolean: requires boolean question", () => {
      // Valid boolean question
      const qValid = makeQuestion({
        type: "boolean",
        binding: { target: "policy", key: "costing.include_transport_in_material" },
      })
      expect(checkBinding(qValid)).toBeNull()

      // Type mismatch: choice question bound to boolean policy
      const qWrongType = makeQuestion({
        type: "choice",
        options: [
          { value: "yes", labelAr: "نعم", labelFr: "Oui" },
          { value: "no", labelAr: "لا", labelFr: "Non" },
        ],
        binding: { target: "policy", key: "costing.include_transport_in_material" },
      })
      expect(checkBinding(qWrongType)).toBe("errors.questionnaire.binding.typeMismatch")
    })

    test("policy kind number: requires number question", () => {
      // In BINDING_TARGETS, if a policy has kind "number":
      const customTargets = {
        ...BINDING_TARGETS,
        policies: {
          ...BINDING_TARGETS.policies,
          "mock.numeric": { kind: "number" as const },
        },
      }
      // Valid number question
      const qNum = makeQuestion({
        type: "number",
        binding: { target: "policy", key: "mock.numeric" },
      })
      expect(checkBinding(qNum, customTargets)).toBeNull()

      // Wrong type
      const qText = makeQuestion({
        type: "text",
        binding: { target: "policy", key: "mock.numeric" },
      })
      expect(checkBinding(qText, customTargets)).toBe("errors.questionnaire.binding.typeMismatch")
    })
  })

  describe("catalog binding", () => {
    test("returns unknownTarget for unknown catalog", () => {
      const q = makeQuestion({
        type: "repeater",
        binding: {
          target: "catalog",
          catalog: "nonexistent_catalog",
          mode: "rows",
          fieldMap: { col: "field" },
        },
      })
      expect(checkBinding(q)).toBe("errors.questionnaire.binding.unknownTarget")
    })

    describe("rows mode", () => {
      test("requires repeater question type", () => {
        const qWrongType = makeQuestion({
          type: "text",
          binding: {
            target: "catalog",
            catalog: "materials",
            mode: "rows",
            fieldMap: { c1: "name" },
          },
        })
        expect(checkBinding(qWrongType)).toBe("errors.questionnaire.binding.typeMismatch")
      })

      test("valid repeater with known catalog fields", () => {
        const q = makeQuestion({
          type: "repeater",
          columns: [
            { key: "mat_name", type: "text", labelAr: "اسم", labelFr: "Nom" },
            { key: "mat_cat", type: "text", labelAr: "صنف", labelFr: "Catégorie" },
          ],
          binding: {
            target: "catalog",
            catalog: "materials",
            mode: "rows",
            fieldMap: {
              mat_name: "name",
              mat_cat: "category",
            },
          },
        })
        expect(checkBinding(q)).toBeNull()
      })

      test("returns unknownField when fieldMap maps to an unknown field", () => {
        const q = makeQuestion({
          type: "repeater",
          columns: [
            { key: "mat_name", type: "text", labelAr: "اسم", labelFr: "Nom" },
            { key: "mat_foo", type: "text", labelAr: "تجربة", labelFr: "Test" },
          ],
          binding: {
            target: "catalog",
            catalog: "materials",
            mode: "rows",
            fieldMap: {
              mat_name: "name",
              mat_foo: "unrecognized_field_name",
            },
          },
        })
        expect(checkBinding(q)).toBe("errors.questionnaire.binding.unknownField")
      })

      test("requires non-empty fieldMap", () => {
        const q = makeQuestion({
          type: "repeater",
          columns: [{ key: "col1", type: "text", labelAr: "عمود", labelFr: "Col" }],
          binding: {
            target: "catalog",
            catalog: "materials",
            mode: "rows",
            fieldMap: {},
          },
        })
        expect(checkBinding(q)).toBe("errors.questionnaire.binding.unknownField")
      })

      test("returns unknownColumn when fieldMap key is not a column key of the question", () => {
        const q = makeQuestion({
          type: "repeater",
          columns: [{ key: "col_a", type: "text", labelAr: "أ", labelFr: "A" }],
          binding: {
            target: "catalog",
            catalog: "materials",
            mode: "rows",
            fieldMap: {
              col_a: "name",
              col_b: "category",
            },
          },
        })
        expect(checkBinding(q)).toBe("errors.questionnaire.binding.unknownColumn")
      })

      test("returns duplicateField when two columns map to the same field", () => {
        const q = makeQuestion({
          type: "repeater",
          columns: [
            { key: "col_1", type: "text", labelAr: "1", labelFr: "1" },
            { key: "col_2", type: "text", labelAr: "2", labelFr: "2" },
          ],
          binding: {
            target: "catalog",
            catalog: "materials",
            mode: "rows",
            fieldMap: {
              col_1: "name",
              col_2: "name",
            },
          },
        })
        expect(checkBinding(q)).toBe("errors.questionnaire.binding.duplicateField")
      })

      test("normalizeQuestion rejects non-string fieldMap values with unknownField error", () => {
        expect(() =>
          normalizeQuestion({
            key: "test_q",
            type: "repeater",
            labelAr: "سؤال",
            labelFr: "Question",
            columns: [{ key: "c1", type: "text", labelAr: "1", labelFr: "1" }],
            binding: {
              target: "catalog",
              catalog: "materials",
              mode: "rows",
              fieldMap: {
                c1: 123 as unknown as string,
              },
            },
          })
        ).toThrowError()

        try {
          normalizeQuestion({
            key: "test_q",
            type: "repeater",
            labelAr: "سؤال",
            labelFr: "Question",
            columns: [{ key: "c1", type: "text", labelAr: "1", labelFr: "1" }],
            binding: {
              target: "catalog",
              catalog: "materials",
              mode: "rows",
              fieldMap: {
                c1: 123 as unknown as string,
              },
            },
          })
          expect.unreachable("should have thrown")
        } catch (err) {
          expect(err).toBeInstanceOf(ValidationError)
          expect((err as ValidationError).fieldErrors).toMatchObject({
            binding: "errors.questionnaire.binding.unknownField",
          })
        }
      })

      test("works with soil_recipes and care_programs and sachet_types", () => {
        const qRecipe = makeQuestion({
          type: "repeater",
          columns: [
            { key: "r_name", type: "text", labelAr: "اسم", labelFr: "Nom" },
            { key: "r_mat", type: "text", labelAr: "مادة", labelFr: "Mat" },
            { key: "r_qty", type: "number", labelAr: "كمية", labelFr: "Qty" },
          ],
          binding: {
            target: "catalog",
            catalog: "soil_recipes",
            mode: "rows",
            fieldMap: {
              r_name: "name",
              r_mat: "items.materialId",
              r_qty: "items.quantityKg",
            },
          },
        })
        expect(checkBinding(qRecipe)).toBeNull()

        const qCare = makeQuestion({
          type: "repeater",
          columns: [
            { key: "p_name", type: "text", labelAr: "اسم", labelFr: "Nom" },
            { key: "s_type", type: "text", labelAr: "نوع", labelFr: "Type" },
          ],
          binding: {
            target: "catalog",
            catalog: "care_programs",
            mode: "rows",
            fieldMap: {
              p_name: "name",
              s_type: "steps.type",
            },
          },
        })
        expect(checkBinding(qCare)).toBeNull()

        const qSachet = makeQuestion({
          type: "repeater",
          columns: [
            { key: "s_code", type: "text", labelAr: "كود", labelFr: "Code" },
            { key: "s_len", type: "number", labelAr: "طول", labelFr: "Long" },
            { key: "s_wid", type: "number", labelAr: "عرض", labelFr: "Larg" },
          ],
          binding: {
            target: "catalog",
            catalog: "sachet_types",
            mode: "rows",
            fieldMap: {
              s_code: "code",
              s_len: "lengthCm",
              s_wid: "widthCm",
            },
          },
        })
        expect(checkBinding(qSachet)).toBeNull()
      })
    })

    describe("values mode", () => {
      test("requires text, long_text, or multi_choice question type", () => {
        const qText = makeQuestion({
          type: "text",
          binding: {
            target: "catalog",
            catalog: "tree_species",
            mode: "values",
            field: "nameAr",
          },
        })
        expect(checkBinding(qText)).toBeNull()

        const qLongText = makeQuestion({
          type: "long_text",
          binding: {
            target: "catalog",
            catalog: "tree_species",
            mode: "values",
            field: "nameFr",
          },
        })
        expect(checkBinding(qLongText)).toBeNull()

        const qMultiChoice = makeQuestion({
          type: "multi_choice",
          options: [
            { value: "pine", labelAr: "صنوبر", labelFr: "Pin" },
            { value: "cedar", labelAr: "أرز", labelFr: "Cèdre" },
          ],
          binding: {
            target: "catalog",
            catalog: "tree_species",
            mode: "values",
            field: "nameAr",
          },
        })
        expect(checkBinding(qMultiChoice)).toBeNull()

        // Mismatched question type: repeater, number, boolean
        const qRepeater = makeQuestion({
          type: "repeater",
          binding: {
            target: "catalog",
            catalog: "tree_species",
            mode: "values",
            field: "nameAr",
          },
        })
        expect(checkBinding(qRepeater)).toBe("errors.questionnaire.binding.typeMismatch")

        const qNumber = makeQuestion({
          type: "number",
          binding: {
            target: "catalog",
            catalog: "tree_species",
            mode: "values",
            field: "nameAr",
          },
        })
        expect(checkBinding(qNumber)).toBe("errors.questionnaire.binding.typeMismatch")
      })

      test("returns unknownField when field does not exist in catalog", () => {
        const q = makeQuestion({
          type: "text",
          binding: {
            target: "catalog",
            catalog: "tree_species",
            mode: "values",
            field: "nonexistent_field",
          },
        })
        expect(checkBinding(q)).toBe("errors.questionnaire.binding.unknownField")
      })
    })
  })

  describe("tenant binding", () => {
    test("valid tenant fields 'name' and 'area' succeed", () => {
      const qName = makeQuestion({
        type: "text",
        binding: { target: "tenant", field: "name" },
      })
      expect(checkBinding(qName)).toBeNull()

      const qArea = makeQuestion({
        type: "number",
        binding: { target: "tenant", field: "area" },
      })
      expect(checkBinding(qArea)).toBeNull()
    })

    test("unknown tenant field returns unknownField", () => {
      const q = makeQuestion({
        type: "text",
        binding: { target: "tenant", field: "unknown_tenant_field" },
      })
      expect(checkBinding(q)).toBe("errors.questionnaire.binding.unknownField")
    })

    test("tenant name requires question type text, area requires number (else typeMismatch)", () => {
      const qNameWrong = makeQuestion({
        type: "number",
        binding: { target: "tenant", field: "name" },
      })
      expect(checkBinding(qNameWrong)).toBe("errors.questionnaire.binding.typeMismatch")

      const qAreaWrong = makeQuestion({
        type: "text",
        binding: { target: "tenant", field: "area" },
      })
      expect(checkBinding(qAreaWrong)).toBe("errors.questionnaire.binding.typeMismatch")
    })
  })

  test("unknown target returns unknownTarget", () => {
    const q = makeQuestion({
      binding: { target: "external" as unknown as "tenant", field: "name" },
    })
    expect(checkBinding(q)).toBe("errors.questionnaire.binding.unknownTarget")
  })
})
