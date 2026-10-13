import { describe, expect, test } from "vitest"

import { planApply, type CurrentSettings, type PlannedWrite } from "./apply.ts"
import type { QuestionValues, TemplateDraft } from "./model.ts"

const baseQuestion: QuestionValues = {
  key: "q",
  type: "text",
  labelAr: "سؤال",
  labelFr: "Question",
  helpAr: null,
  helpFr: null,
  required: false,
  unit: null,
  options: null,
  columns: null,
  binding: null,
}

describe("planApply", () => {
  const defaultCurrent: CurrentSettings = {
    policies: {
      "stock.allow_negative": false,
      "quality.count_method": { method: "full" },
      "costing.valuation": "weighted_average",
    },
    tenant: {
      name: "Pepiniere Atlas",
      area: 1000,
    },
    catalogs: {
      tree_species: [{ key: "pin d'alep" }, { key: "eucalyptus" }],
      sachet_types: [{ key: "s10x15" }],
      materials: [{ key: "terreau" }],
      stock_locations: [{ key: "serre a" }],
    },
  }

  describe("policies (Review Focus 4: policy shape mapping)", () => {
    test("stock.allow_negative 'false' maps to false, 'with_permission' maps to string", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "السياسات",
            titleFr: "Politiques",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "neg_stock",
                type: "choice",
                binding: { target: "policy", key: "stock.allow_negative" },
              },
            ],
          },
        ],
      }

      // 1. Current is false, answer is "false" -> unchanged
      const plan1 = planApply(template, { neg_stock: "false" }, defaultCurrent)
      expect(plan1.writes).toEqual([])
      expect(plan1.unchanged).toContainEqual({
        questionKey: "neg_stock",
        detail: "stock.allow_negative",
      })

      // 2. Current is false, answer is "with_permission" -> writes
      const plan2 = planApply(template, { neg_stock: "with_permission" }, defaultCurrent)
      expect(plan2.writes).toContainEqual({
        kind: "policy",
        key: "stock.allow_negative",
        value: "with_permission",
      })

      // 3. Current is "with_permission", answer is "false" -> maps to boolean false
      const plan3 = planApply(
        template,
        { neg_stock: "false" },
        {
          ...defaultCurrent,
          policies: { ...defaultCurrent.policies, "stock.allow_negative": "with_permission" },
        }
      )
      expect(plan3.writes).toContainEqual({
        kind: "policy",
        key: "stock.allow_negative",
        value: false,
      })
    })

    test("quality.count_method 'full' maps to { method: 'full' }", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "الجودة",
            titleFr: "Qualité",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "count_m",
                type: "choice",
                binding: { target: "policy", key: "quality.count_method" },
              },
            ],
          },
        ],
      }

      // Current is already { method: "full" } -> unchanged
      const plan1 = planApply(template, { count_m: "full" }, defaultCurrent)
      expect(plan1.writes).toEqual([])
      expect(plan1.unchanged).toContainEqual({
        questionKey: "count_m",
        detail: "quality.count_method",
      })

      // Current is sample -> writes { method: "full" }
      const plan2 = planApply(
        template,
        { count_m: "full" },
        {
          ...defaultCurrent,
          policies: {
            ...defaultCurrent.policies,
            "quality.count_method": { method: "sample", samplePct: 20 },
          },
        }
      )
      expect(plan2.writes).toContainEqual({
        kind: "policy",
        key: "quality.count_method",
        value: { method: "full" },
      })
    })

    test("quality.count_method 'sample' retains current samplePct or defaults to 10", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "الجودة",
            titleFr: "Qualité",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "count_m",
                type: "choice",
                binding: { target: "policy", key: "quality.count_method" },
              },
            ],
          },
        ],
      }

      // Current is { method: "full" } -> defaults to 10
      const plan1 = planApply(template, { count_m: "sample" }, defaultCurrent)
      expect(plan1.writes).toContainEqual({
        kind: "policy",
        key: "quality.count_method",
        value: { method: "sample", samplePct: 10 },
      })

      // Current is { method: "sample", samplePct: 25 } -> retains 25 and is unchanged
      const plan2 = planApply(
        template,
        { count_m: "sample" },
        {
          ...defaultCurrent,
          policies: {
            ...defaultCurrent.policies,
            "quality.count_method": { method: "sample", samplePct: 25 },
          },
        }
      )
      expect(plan2.writes).toEqual([])
      expect(plan2.unchanged).toContainEqual({
        questionKey: "count_m",
        detail: "quality.count_method",
      })
    })

    test("enum policy maps value and compares with current", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "التكاليف",
            titleFr: "Coûts",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "val_method",
                type: "choice",
                binding: { target: "policy", key: "costing.valuation" },
              },
            ],
          },
        ],
      }

      // Different -> writes
      const plan1 = planApply(template, { val_method: "fifo" }, defaultCurrent)
      expect(plan1.writes).toContainEqual({
        kind: "policy",
        key: "costing.valuation",
        value: "fifo",
      })

      // Same -> unchanged
      const plan2 = planApply(template, { val_method: "weighted_average" }, defaultCurrent)
      expect(plan2.writes).toEqual([])
      expect(plan2.unchanged).toContainEqual({
        questionKey: "val_method",
        detail: "costing.valuation",
      })
    })

    test("invalid policy value goes to rejected", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "التكاليف",
            titleFr: "Coûts",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "val_method",
                type: "choice",
                binding: { target: "policy", key: "costing.valuation" },
              },
            ],
          },
        ],
      }

      const plan = planApply(template, { val_method: "invalid_option" }, defaultCurrent)
      expect(plan.writes).toEqual([])
      expect(plan.rejected).toContainEqual({
        questionKey: "val_method",
        errors: { val_method: "errors.questionnaire.answer.invalid" },
      })
    })

    test("two questions bound to same policy key: agreeing values produce one write, stable on re-apply", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "السياسات",
            titleFr: "Politiques",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "val_method_1",
                type: "choice",
                binding: { target: "policy", key: "costing.valuation" },
              },
              {
                ...baseQuestion,
                key: "val_method_2",
                type: "choice",
                binding: { target: "policy", key: "costing.valuation" },
              },
            ],
          },
        ],
      }

      const plan1 = planApply(
        template,
        { val_method_1: "fifo", val_method_2: "fifo" },
        defaultCurrent
      )
      expect(plan1.writes).toEqual([
        { kind: "policy", key: "costing.valuation", value: "fifo" },
      ])
      expect(plan1.conflicts).toEqual([])

      // Re-apply against updated current
      const plan2 = planApply(
        template,
        { val_method_1: "fifo", val_method_2: "fifo" },
        {
          ...defaultCurrent,
          policies: { ...defaultCurrent.policies, "costing.valuation": "fifo" },
        }
      )
      expect(plan2.writes).toEqual([])
      expect(plan2.conflicts).toEqual([])
      expect(plan2.unchanged).toHaveLength(2)
    })

    test("two questions bound to same policy key: disagreeing values produce conflict and no write, stable on re-apply", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "السياسات",
            titleFr: "Politiques",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "val_method_1",
                type: "choice",
                binding: { target: "policy", key: "costing.valuation" },
              },
              {
                ...baseQuestion,
                key: "val_method_2",
                type: "choice",
                binding: { target: "policy", key: "costing.valuation" },
              },
            ],
          },
        ],
      }

      const plan1 = planApply(
        template,
        { val_method_1: "fifo", val_method_2: "weighted_average" },
        defaultCurrent
      )
      expect(plan1.writes).toEqual([])
      expect(plan1.conflicts).toEqual([
        {
          key: "costing.valuation",
          questionKeys: ["val_method_1", "val_method_2"],
          values: ["fifo", "weighted_average"],
        },
      ])

      // Re-apply is stable: still conflict, zero writes
      const plan2 = planApply(
        template,
        { val_method_1: "fifo", val_method_2: "weighted_average" },
        defaultCurrent
      )
      expect(plan2.writes).toEqual([])
      expect(plan2.conflicts).toEqual([
        {
          key: "costing.valuation",
          questionKeys: ["val_method_1", "val_method_2"],
          values: ["fifo", "weighted_average"],
        },
      ])
    })
  })

  describe("tenant name and area", () => {
    const template: TemplateDraft = {
      titleAr: "استبيان",
      titleFr: "Questionnaire",
      sections: [
        {
          titleAr: "معلومات عامة",
          titleFr: "Infos générales",
          descriptionAr: null,
          descriptionFr: null,
          questions: [
            {
              ...baseQuestion,
              key: "nursery_name",
              type: "text",
              binding: { target: "tenant", field: "name" },
            },
            {
              ...baseQuestion,
              key: "nursery_area",
              type: "number",
              binding: { target: "tenant", field: "area" },
            },
          ],
        },
      ],
    }

    test("tenant name: writes when changed, unchanged when equal", () => {
      const plan1 = planApply(template, { nursery_name: "Nouvelle Pepiniere" }, defaultCurrent)
      expect(plan1.writes).toContainEqual({
        kind: "tenant",
        field: "name",
        value: "Nouvelle Pepiniere",
      })

      const plan2 = planApply(template, { nursery_name: "Pepiniere Atlas" }, defaultCurrent)
      expect(plan2.writes).toEqual([])
      expect(plan2.unchanged).toContainEqual({
        questionKey: "nursery_name",
        detail: "name",
      })
    })

    test("tenant name longer than 120 chars goes to rejected (errors.field.range)", () => {
      const longName = "A".repeat(121)
      const plan = planApply(template, { nursery_name: longName }, defaultCurrent)
      expect(plan.writes).toEqual([])
      expect(plan.rejected).toContainEqual({
        questionKey: "nursery_name",
        errors: { name: "errors.field.range" },
      })
    })

    test("tenant area: writes when changed, unchanged when equal", () => {
      const plan1 = planApply(template, { nursery_area: 2500 }, defaultCurrent)
      expect(plan1.writes).toContainEqual({
        kind: "tenant",
        field: "area",
        value: 2500,
      })

      const plan2 = planApply(template, { nursery_area: 1000 }, defaultCurrent)
      expect(plan2.writes).toEqual([])
      expect(plan2.unchanged).toContainEqual({
        questionKey: "nursery_area",
        detail: "area",
      })
    })

    test("non-object tenant metadata skips area write and reports rejected (errors.validation)", () => {
      const plan = planApply(template, { nursery_area: 500 }, {
        ...defaultCurrent,
        tenant: { ...defaultCurrent.tenant, isMetadataObject: false },
      })
      expect(plan.writes).toEqual([])
      expect(plan.rejected).toContainEqual({
        questionKey: "nursery_area",
        errors: { area: "errors.validation" },
      })
    })
  })

  describe("catalog values (mode: 'values')", () => {
    test("tree_species create values are { nameAr, nameFr, category: 'other' }", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "الأشجار",
            titleFr: "Arbres",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "species",
                type: "long_text",
                binding: { target: "catalog", catalog: "tree_species", mode: "values", field: "nameAr" },
              },
            ],
          },
        ],
      }

      // Input has 1 existing ("Pin d'Alep" case-insensitive) and 1 new ("Olivier")
      const plan = planApply(template, { species: "Pin d'Alep\nOlivier" }, defaultCurrent)

      expect(plan.writes).toEqual([
        {
          kind: "catalogCreate",
          catalog: "tree_species",
          input: { nameAr: "Olivier", nameFr: "Olivier", category: "other" },
          values: { nameAr: "Olivier", nameFr: "Olivier", scientificName: null, category: "other" },
          questionKey: "species",
        },
      ])
      expect(plan.unchanged).toContainEqual({
        questionKey: "species",
        detail: "Pin d'Alep",
      })
    })

    test("multi_choice catalog values binding creates non-existing values and handles duplicates", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "الأشجار",
            titleFr: "Arbres",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "species_mc",
                type: "multi_choice",
                binding: { target: "catalog", catalog: "tree_species", mode: "values", field: "nameAr" },
              },
            ],
          },
        ],
      }

      const plan = planApply(
        template,
        { species_mc: ["Pin d'Alep", "Olivier", "olivier"] },
        defaultCurrent
      )

      expect(plan.writes).toEqual([
        {
          kind: "catalogCreate",
          catalog: "tree_species",
          input: { nameAr: "Olivier", nameFr: "Olivier", category: "other" },
          values: { nameAr: "Olivier", nameFr: "Olivier", scientificName: null, category: "other" },
          questionKey: "species_mc",
        },
      ])
      expect(plan.unchanged).toContainEqual({
        questionKey: "species_mc",
        detail: "Pin d'Alep",
      })
      expect(plan.unchanged).toContainEqual({
        questionKey: "species_mc",
        detail: "olivier",
      })
    })

    test("materials.name 'Tourbe\\nSable' goes to needsCompletion (zero writes)", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "المواد",
            titleFr: "Matières",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "mat_names",
                type: "long_text",
                binding: { target: "catalog", catalog: "materials", mode: "values", field: "name" },
              },
            ],
          },
        ],
      }

      const plan = planApply(template, { mat_names: "Tourbe\nSable" }, defaultCurrent)
      expect(plan.writes).toEqual([])
      expect(plan.needsCompletion).toHaveLength(2)
      expect(plan.needsCompletion[0]).toMatchObject({
        questionKey: "mat_names",
        catalog: "materials",
        value: "Tourbe",
        errors: { category: "errors.field.required", baseUnit: "errors.field.required" },
      })
      expect(plan.needsCompletion[1]).toMatchObject({
        questionKey: "mat_names",
        catalog: "materials",
        value: "Sable",
        errors: { category: "errors.field.required", baseUnit: "errors.field.required" },
      })
    })

    test("stock_locations.name goes to needsCompletion because type is required (zero writes)", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "المواقع",
            titleFr: "Emplacements",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "locations",
                type: "text",
                binding: { target: "catalog", catalog: "stock_locations", mode: "values", field: "name" },
              },
            ],
          },
        ],
      }

      const plan = planApply(template, { locations: "Serre B" }, defaultCurrent)
      expect(plan.writes).toEqual([])
      expect(plan.needsCompletion).toEqual([
        {
          questionKey: "locations",
          catalog: "stock_locations",
          value: "Serre B",
          errors: { type: "errors.field.required" },
        },
      ])
    })

    test("non-identifying fields (materials.minStock, sachet_types.unitPriceDzd, price_lists.segment) go to notes", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "المواد",
            titleFr: "Matières",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "mat_min",
                type: "number",
                binding: { target: "catalog", catalog: "materials", mode: "values", field: "minStock" },
              },
              {
                ...baseQuestion,
                key: "sachet_price",
                type: "number",
                binding: { target: "catalog", catalog: "sachet_types", mode: "values", field: "unitPriceDzd" },
              },
              {
                ...baseQuestion,
                key: "price_segment",
                type: "text",
                binding: { target: "catalog", catalog: "price_lists", mode: "values", field: "segment" },
              },
            ],
          },
        ],
      }

      const plan = planApply(
        template,
        { mat_min: 50, sachet_price: 15, price_segment: "individual" },
        defaultCurrent
      )
      expect(plan.writes).toEqual([])
      expect(plan.notes).toEqual([
        { questionKey: "mat_min", value: 50 },
        { questionKey: "sachet_price", value: 15 },
        { questionKey: "price_segment", value: "individual" },
      ])
    })
  })

  describe("catalog rows (mode: 'rows') & Review Focus 3", () => {
    test("sachet_types: normalises rows, coerces text booleans, and builds complete schema input", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "الأكياس",
            titleFr: "Sachets",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "sachets_table",
                type: "repeater",
                columns: [
                  { key: "code", type: "text", labelAr: "الرمز", labelFr: "Code" },
                  { key: "name", type: "text", labelAr: "الاسم", labelFr: "Nom" },
                  { key: "reusable", type: "text", labelAr: "قابل لإعادة الاستخدام", labelFr: "Réutilisable" },
                ],
                binding: {
                  target: "catalog",
                  catalog: "sachet_types",
                  mode: "rows",
                  fieldMap: { code: "code", name: "name", reusable: "reusable" },
                },
              },
            ],
          },
        ],
      }

      // Row 0: valid, existing code ("s10x15" in defaultCurrent) -> unchanged
      // Row 1: only code+name -> catalogCreate (values include reusable false)
      // Row 2: reusable "نعم" -> reusable true
      // Row 3: reusable "peut-être" -> rejected with reusable choice error
      // Row 4: only name (no code) -> rejected with code required
      // Row 5: only code (no name) -> name falls back to code -> catalogCreate
      const answers = {
        sachets_table: [
          { code: "s10x15", name: "Sachet 10x15", reusable: true },
          { code: "S20x30", name: "Sachet 20x30" },
          { code: "S30x40", name: "Sachet 30x40", reusable: "نعم" },
          { code: "S40x50", name: "Sachet 40x50", reusable: "peut-être" },
          { name: "Sachet Sans Code" },
          { code: "S50x60" },
        ],
      }

      const plan = planApply(template, answers, defaultCurrent)

      // Review Focus 3: Bad rows don't block good rows!
      expect(plan.writes).toHaveLength(3)
      expect(plan.writes[0]).toMatchObject({
        kind: "catalogCreate",
        catalog: "sachet_types",
        questionKey: "sachets_table",
        row: 1,
        values: {
          code: "S20X30",
          name: "Sachet 20x30",
          reusable: false,
        },
      })
      expect(plan.writes[1]).toMatchObject({
        kind: "catalogCreate",
        catalog: "sachet_types",
        questionKey: "sachets_table",
        row: 2,
        values: {
          code: "S30X40",
          name: "Sachet 30x40",
          reusable: true,
        },
      })
      expect(plan.writes[2]).toMatchObject({
        kind: "catalogCreate",
        catalog: "sachet_types",
        questionKey: "sachets_table",
        row: 5,
        values: {
          code: "S50X60",
          name: "S50x60",
          reusable: false,
        },
      })

      expect(plan.unchanged).toContainEqual({
        questionKey: "sachets_table",
        detail: "S10X15",
      })

      expect(plan.rejected).toHaveLength(2)
      expect(plan.rejected[0]).toMatchObject({
        questionKey: "sachets_table",
        row: 3,
        errors: { reusable: "errors.field.choice" },
      })
      expect(plan.rejected[1]).toMatchObject({
        questionKey: "sachets_table",
        row: 4,
        errors: { code: "errors.field.required" },
      })
    })

    test("engine catalog (materials): normalises rows and detects existing records", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "المواد",
            titleFr: "Matières",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "mat_table",
                type: "repeater",
                columns: [
                  { key: "col_name", type: "text", labelAr: "الاسم", labelFr: "Nom" },
                  { key: "col_kind", type: "choice", labelAr: "النوع", labelFr: "Type" },
                  { key: "col_unit", type: "choice", labelAr: "الوحدة", labelFr: "Unité" },
                ],
                binding: {
                  target: "catalog",
                  catalog: "materials",
                  mode: "rows",
                  fieldMap: { col_name: "name", col_kind: "category", col_unit: "baseUnit" },
                },
              },
            ],
          },
        ],
      }

      // materials has uniqueField: "name", category is enum [soil, sand, fertilizer, amendment, insecticide, fungicide, herbicide, bag, consumable, other], baseUnit is enum [g, ml, unit]
      // Row 0: "Terreau" already in defaultCurrent -> unchanged
      // Row 1: "Sable" -> creates
      // Row 2: invalid category -> rejected
      const answers = {
        mat_table: [
          { col_name: "Terreau", col_kind: "soil", col_unit: "g" },
          { col_name: "Sable", col_kind: "sand", col_unit: "g" },
          { col_name: "Engrais", col_kind: "unknown_category", col_unit: "g" },
        ],
      }

      const plan = planApply(template, answers, defaultCurrent)

      expect(plan.writes).toHaveLength(1)
      expect(plan.writes[0]).toMatchObject({
        kind: "catalogCreate",
        catalog: "materials",
        questionKey: "mat_table",
        row: 1,
        values: {
          name: "Sable",
          category: "sand",
          baseUnit: "g",
        },
      })

      expect(plan.unchanged).toContainEqual({
        questionKey: "mat_table",
        detail: "Terreau",
      })

      expect(plan.rejected).toHaveLength(1)
      expect(plan.rejected[0]).toMatchObject({
        questionKey: "mat_table",
        row: 2,
        errors: { category: "errors.field.choice" },
      })
    })

    test("engine catalog: coerces boolean text and rejects invalid boolean text", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "المواد",
            titleFr: "Matières",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "mat_lots",
                type: "repeater",
                columns: [
                  { key: "col_name", type: "text", labelAr: "الاسم", labelFr: "Nom" },
                  { key: "col_kind", type: "choice", labelAr: "النوع", labelFr: "Type" },
                  { key: "col_unit", type: "choice", labelAr: "الوحدة", labelFr: "Unité" },
                  { key: "col_lots", type: "text", labelAr: "تتبع الدفعات", labelFr: "Lots" },
                ],
                binding: {
                  target: "catalog",
                  catalog: "materials",
                  mode: "rows",
                  fieldMap: {
                    col_name: "name",
                    col_kind: "category",
                    col_unit: "baseUnit",
                    col_lots: "tracksLots",
                  },
                },
              },
            ],
          },
        ],
      }

      const answers = {
        mat_lots: [
          { col_name: "Engrais NPK", col_kind: "fertilizer", col_unit: "g", col_lots: "oui" },
          { col_name: "Tourbe", col_kind: "soil", col_unit: "g", col_lots: "peut-être" },
        ],
      }

      const plan = planApply(template, answers, defaultCurrent)

      expect(plan.writes).toHaveLength(1)
      expect(plan.writes[0]).toMatchObject({
        kind: "catalogCreate",
        catalog: "materials",
        questionKey: "mat_lots",
        row: 0,
        values: {
          name: "Engrais NPK",
          category: "fertilizer",
          baseUnit: "g",
          tracksLots: true,
        },
      })

      expect(plan.rejected).toHaveLength(1)
      expect(plan.rejected[0]).toMatchObject({
        questionKey: "mat_lots",
        row: 1,
        errors: { tracksLots: "errors.field.choice" },
      })
    })
  })

  describe("soil_recipes, care_programs, and unbound questions", () => {
    test("soil_recipes and care_programs bindings go to manual", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "الوصفات",
            titleFr: "Recettes",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "recipe_q",
                type: "text",
                binding: { target: "catalog", catalog: "soil_recipes", mode: "values", field: "name" },
              },
              {
                ...baseQuestion,
                key: "program_q",
                type: "text",
                binding: { target: "catalog", catalog: "care_programs", mode: "values", field: "name" },
              },
            ],
          },
        ],
      }

      const plan = planApply(
        template,
        { recipe_q: "Mélange standard", program_q: "Programme pin" },
        defaultCurrent
      )

      expect(plan.writes).toEqual([])
      expect(plan.manual).toEqual([
        { questionKey: "recipe_q", catalog: "soil_recipes" },
        { questionKey: "program_q", catalog: "care_programs" },
      ])
    })

    test("unbound answered questions go to notes; unanswered questions are skipped", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "ملاحظات",
            titleFr: "Remarques",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              { ...baseQuestion, key: "notes_q", type: "text", binding: null },
              { ...baseQuestion, key: "skipped_q", type: "text", binding: null },
            ],
          },
        ],
      }

      const plan = planApply(
        template,
        { notes_q: "Une remarque importante", skipped_q: null },
        defaultCurrent
      )

      expect(plan.notes).toEqual([
        { questionKey: "notes_q", value: "Une remarque importante" },
      ])
    })
  })

  describe("Review Focus 1: Apply is additive and idempotent", () => {
    test("an answer listing 2 species when the nursery already has 5 creates nothing new and deactivates nothing", () => {
      const currentWith5: CurrentSettings = {
        ...defaultCurrent,
        catalogs: {
          ...defaultCurrent.catalogs,
          tree_species: [
            { key: "pin d'alep" },
            { key: "olivier" },
            { key: "caroubier" },
            { key: "eucalyptus" },
            { key: "chene vert" },
          ],
        },
      }

      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "الأشجار",
            titleFr: "Arbres",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "species",
                type: "long_text",
                binding: { target: "catalog", catalog: "tree_species", mode: "values", field: "nameAr" },
              },
            ],
          },
        ],
      }

      const plan = planApply(template, { species: "Pin d'Alep\nOlivier" }, currentWith5)

      expect(plan.writes).toEqual([])
      expect(plan.unchanged).toHaveLength(2)
      expect(plan.unchanged).toContainEqual({ questionKey: "species", detail: "Pin d'Alep" })
      expect(plan.unchanged).toContainEqual({ questionKey: "species", detail: "Olivier" })
    })

    test("planning again against settings that already contain the first plan's creates yields zero writes", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "الإعداد",
            titleFr: "Configuration",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "pol_neg",
                type: "choice",
                binding: { target: "policy", key: "stock.allow_negative" },
              },
              {
                ...baseQuestion,
                key: "t_name",
                type: "text",
                binding: { target: "tenant", field: "name" },
              },
              {
                ...baseQuestion,
                key: "species",
                type: "long_text",
                binding: { target: "catalog", catalog: "tree_species", mode: "values", field: "nameAr" },
              },
              {
                ...baseQuestion,
                key: "sachets",
                type: "repeater",
                columns: [
                  { key: "code", type: "text", labelAr: "الرمز", labelFr: "Code" },
                  { key: "name", type: "text", labelAr: "الاسم", labelFr: "Nom" },
                  { key: "reusable", type: "boolean", labelAr: "إعادة الاستخدام", labelFr: "Réutilisable" },
                ],
                binding: {
                  target: "catalog",
                  catalog: "sachet_types",
                  mode: "rows",
                  fieldMap: { code: "code", name: "name", reusable: "reusable" },
                },
              },
            ],
          },
        ],
      }

      const answers = {
        pol_neg: "with_permission",
        t_name: "Pepiniere Nouvelle",
        species: "Pin d'Alep\nOlivier",
        sachets: [{ code: "S20x30", name: "Sachet 20x30", reusable: false }],
      }

      // First run: produces writes
      const plan1 = planApply(template, answers, defaultCurrent)
      expect(plan1.writes.length).toBeGreaterThan(0)

      // Apply the writes to simulate updated settings in the database
      const updatedPolicies = { ...defaultCurrent.policies }
      const updatedTenant = { ...defaultCurrent.tenant }
      const updatedSpecies = [...(defaultCurrent.catalogs.tree_species ?? [])]
      const updatedSachets = [...(defaultCurrent.catalogs.sachet_types ?? [])]

      for (const w of plan1.writes) {
        if (w.kind === "policy") {
          updatedPolicies[w.key] = w.value
        } else if (w.kind === "tenant") {
          if (w.field === "name") updatedTenant.name = String(w.value)
          else if (w.field === "area") updatedTenant.area = Number(w.value)
        } else if (w.kind === "catalogCreate") {
          if (w.catalog === "tree_species") {
            updatedSpecies.push({ key: String(w.values.nameAr) })
          } else if (w.catalog === "sachet_types") {
            updatedSachets.push({ key: String(w.values.code) })
          }
        }
      }

      const updatedCurrent: CurrentSettings = {
        policies: updatedPolicies,
        tenant: updatedTenant,
        catalogs: {
          ...defaultCurrent.catalogs,
          tree_species: updatedSpecies,
          sachet_types: updatedSachets,
        },
      }

      // Second run: exactly the same answers against updated settings
      const plan2 = planApply(template, answers, updatedCurrent)

      // Zero writes! Everything is unchanged
      expect(plan2.writes).toEqual([])
      expect(plan2.rejected).toEqual([])
      expect(plan2.unchanged.length).toBeGreaterThanOrEqual(4)
    })
  })

  describe("Deterministic order", () => {
    test("preserves template section and question order, and row order", () => {
      const template: TemplateDraft = {
        titleAr: "استبيان",
        titleFr: "Questionnaire",
        sections: [
          {
            titleAr: "القسم الأول",
            titleFr: "Section 1",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "q_tenant",
                type: "text",
                binding: { target: "tenant", field: "name" },
              },
              {
                ...baseQuestion,
                key: "q_species",
                type: "long_text",
                binding: { target: "catalog", catalog: "tree_species", mode: "values", field: "nameAr" },
              },
            ],
          },
          {
            titleAr: "القسم الثاني",
            titleFr: "Section 2",
            descriptionAr: null,
            descriptionFr: null,
            questions: [
              {
                ...baseQuestion,
                key: "q_policy",
                type: "choice",
                binding: { target: "policy", key: "stock.allow_negative" },
              },
            ],
          },
        ],
      }

      const answers = {
        q_tenant: "Pepiniere Deux",
        q_species: "Espece 1\nEspece 2",
        q_policy: "with_permission",
      }

      const plan = planApply(template, answers, defaultCurrent)
      const writeOrder = plan.writes.map((w: PlannedWrite) =>
        w.kind === "catalogCreate" ? `${w.kind}:${w.values.nameAr}` : `${w.kind}`
      )

      expect(writeOrder).toEqual([
        "tenant",
        "catalogCreate:Espece 1",
        "catalogCreate:Espece 2",
        "policy",
      ])
    })
  })
})
