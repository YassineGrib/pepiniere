import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import {
  COLUMN_TYPES,
  QUESTION_TYPES,
  normalizeQuestion,
  normalizeSection,
} from "./model.ts"

function questionErrorsOf(input: unknown) {
  try {
    normalizeQuestion(input)
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected a ValidationError")
}

function sectionErrorsOf(input: unknown) {
  try {
    normalizeSection(input)
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected a ValidationError")
}

const validChoiceQuestion = {
  key: "soil_type",
  type: "choice",
  labelAr: "نوع التربة",
  labelFr: "Type de sol",
  helpAr: "المساعدة باللغة العربية",
  helpFr: "Aide en français",
  required: true,
  options: [
    { value: "clay", labelAr: "طينية", labelFr: "Argileuse" },
    { value: "sandy", labelAr: "رملية", labelFr: "Sableuse" },
  ],
}

describe("constants", () => {
  test("QUESTION_TYPES exports all 8 types", () => {
    expect(QUESTION_TYPES).toEqual([
      "text",
      "long_text",
      "number",
      "choice",
      "multi_choice",
      "boolean",
      "repeater",
      "file",
    ])
  })

  test("COLUMN_TYPES exports the 4 column types", () => {
    expect(COLUMN_TYPES).toEqual(["text", "number", "choice", "boolean"])
  })
})

describe("normalizeQuestion", () => {
  test("rejects non-object input with form error", () => {
    expect(() => normalizeQuestion("invalid")).toThrow(ValidationError)
    expect(() => normalizeQuestion(null)).toThrow(ValidationError)
    expect(() => normalizeQuestion([validChoiceQuestion])).toThrow(ValidationError)
    try {
      normalizeQuestion(null)
    } catch (err) {
      expect((err as ValidationError).fieldErrors).toEqual({ form: "errors.validation" })
    }
  })

  test("parses a valid choice question", () => {
    const result = normalizeQuestion(validChoiceQuestion)
    expect(result).toEqual({
      key: "soil_type",
      type: "choice",
      labelAr: "نوع التربة",
      labelFr: "Type de sol",
      helpAr: "المساعدة باللغة العربية",
      helpFr: "Aide en français",
      required: true,
      unit: null,
      options: [
        { value: "clay", labelAr: "طينية", labelFr: "Argileuse" },
        { value: "sandy", labelAr: "رملية", labelFr: "Sableuse" },
      ],
      columns: null,
      binding: null,
      position: undefined,
    })
  })

  test("key validation: required slug [a-z0-9_]{2,60}", () => {
    expect(questionErrorsOf({ ...validChoiceQuestion, key: "" })).toMatchObject({
      key: "errors.field.required",
    })
    expect(questionErrorsOf({ ...validChoiceQuestion, key: "   " })).toMatchObject({
      key: "errors.field.required",
    })
    expect(questionErrorsOf({ ...validChoiceQuestion, key: "a" })).toMatchObject({
      key: "errors.field.slug",
    })
    expect(questionErrorsOf({ ...validChoiceQuestion, key: "Soil_type" })).toMatchObject({
      key: "errors.field.slug",
    })
    expect(questionErrorsOf({ ...validChoiceQuestion, key: "soil-type" })).toMatchObject({
      key: "errors.field.slug",
    })
    expect(questionErrorsOf({ ...validChoiceQuestion, key: "soil type" })).toMatchObject({
      key: "errors.field.slug",
    })
    expect(questionErrorsOf({ ...validChoiceQuestion, key: "a".repeat(61) })).toMatchObject({
      key: "errors.field.slug",
    })
    // valid keys
    expect(normalizeQuestion({ ...validChoiceQuestion, key: "s1_q1" }).key).toBe("s1_q1")
    expect(normalizeQuestion({ ...validChoiceQuestion, key: "ab" }).key).toBe("ab")
    expect(normalizeQuestion({ ...validChoiceQuestion, key: "a".repeat(60) }).key).toBe("a".repeat(60))
  })

  test("type validation: must be one of QUESTION_TYPES", () => {
    expect(questionErrorsOf({ ...validChoiceQuestion, type: "" })).toMatchObject({
      type: "errors.field.required",
    })
    expect(questionErrorsOf({ ...validChoiceQuestion, type: "dropdown" })).toMatchObject({
      type: "errors.field.choice",
    })
  })

  test("labelAr and labelFr validation: required text <= 500", () => {
    expect(questionErrorsOf({ ...validChoiceQuestion, labelAr: "" })).toMatchObject({
      labelAr: "errors.field.required",
    })
    expect(questionErrorsOf({ ...validChoiceQuestion, labelFr: "  " })).toMatchObject({
      labelFr: "errors.field.required",
    })
    expect(questionErrorsOf({ ...validChoiceQuestion, labelAr: "x".repeat(501) })).toMatchObject({
      labelAr: "errors.field.range",
    })
    expect(questionErrorsOf({ ...validChoiceQuestion, labelFr: "y".repeat(501) })).toMatchObject({
      labelFr: "errors.field.range",
    })
  })

  test("helpAr and helpFr validation: optional text <= 1000", () => {
    const q1 = normalizeQuestion({ ...validChoiceQuestion, helpAr: "", helpFr: null })
    expect(q1.helpAr).toBeNull()
    expect(q1.helpFr).toBeNull()

    expect(questionErrorsOf({ ...validChoiceQuestion, helpAr: "x".repeat(1001) })).toMatchObject({
      helpAr: "errors.field.range",
    })
    expect(questionErrorsOf({ ...validChoiceQuestion, helpFr: "y".repeat(1001) })).toMatchObject({
      helpFr: "errors.field.range",
    })
  })

  test("required field: defaults to false when omitted or falsy", () => {
    const q1 = normalizeQuestion({ ...validChoiceQuestion, required: undefined })
    expect(q1.required).toBe(false)
    const q2 = normalizeQuestion({ ...validChoiceQuestion, required: false })
    expect(q2.required).toBe(false)
  })

  test("unit validation: allowed only on number questions", () => {
    const numQ = normalizeQuestion({
      key: "bag_length",
      type: "number",
      labelAr: "طول الكيس",
      labelFr: "Longueur du sachet",
      unit: "cm",
    })
    expect(numQ.unit).toBe("cm")

    expect(
      questionErrorsOf({
        key: "bag_length",
        type: "number",
        labelAr: "طول",
        labelFr: "Longueur",
        unit: "x".repeat(21),
      })
    ).toMatchObject({
      unit: "errors.field.range",
    })

    // unit forbidden on non-number
    expect(
      questionErrorsOf({
        ...validChoiceQuestion,
        unit: "kg",
      })
    ).toMatchObject({
      unit: "errors.questionnaire.unitNotAllowed",
    })
  })

  test("options validation: required 2..30 unique slugs for choice/multi_choice", () => {
    expect(
      questionErrorsOf({
        ...validChoiceQuestion,
        options: [],
      })
    ).toMatchObject({
      options: "errors.field.range",
    })

    expect(
      questionErrorsOf({
        ...validChoiceQuestion,
        options: [{ value: "only_one", labelAr: "واحد", labelFr: "Un" }],
      })
    ).toMatchObject({
      options: "errors.field.range",
    })

    const tooMany = Array.from({ length: 31 }, (_, i) => ({
      value: `opt_${i}`,
      labelAr: `خيار ${i}`,
      labelFr: `Option ${i}`,
    }))
    expect(
      questionErrorsOf({
        ...validChoiceQuestion,
        options: tooMany,
      })
    ).toMatchObject({
      options: "errors.field.range",
    })

    // invalid option value slug
    expect(
      questionErrorsOf({
        ...validChoiceQuestion,
        options: [
          { value: "Invalid Slug", labelAr: "أ", labelFr: "A" },
          { value: "valid_slug", labelAr: "ب", labelFr: "B" },
        ],
      })
    ).toMatchObject({
      "options.0.value": "errors.field.slug",
    })

    // duplicate option value slug
    expect(
      questionErrorsOf({
        ...validChoiceQuestion,
        options: [
          { value: "opt_a", labelAr: "أ", labelFr: "A" },
          { value: "opt_a", labelAr: "ب", labelFr: "B" },
        ],
      })
    ).toMatchObject({
      "options.1.value": "errors.questionnaire.duplicateOption",
    })

    // missing option labels
    expect(
      questionErrorsOf({
        ...validChoiceQuestion,
        options: [
          { value: "opt_a", labelAr: "", labelFr: "A" },
          { value: "opt_b", labelAr: "ب", labelFr: "" },
        ],
      })
    ).toMatchObject({
      "options.0.labelAr": "errors.field.required",
      "options.1.labelFr": "errors.field.required",
    })

    // option value "g" accepted; option value "" and "G" rejected
    const validWithG = normalizeQuestion({
      ...validChoiceQuestion,
      options: [
        { value: "g", labelAr: "غرام", labelFr: "Gramme" },
        { value: "kg", labelAr: "كيلوغرام", labelFr: "Kilogramme" },
      ],
    })
    expect(validWithG.options?.[0]?.value).toBe("g")

    expect(
      questionErrorsOf({
        ...validChoiceQuestion,
        options: [
          { value: "", labelAr: "أ", labelFr: "A" },
          { value: "kg", labelAr: "ب", labelFr: "B" },
        ],
      })
    ).toMatchObject({
      "options.0.value": "errors.field.required",
    })

    expect(
      questionErrorsOf({
        ...validChoiceQuestion,
        options: [
          { value: "G", labelAr: "أ", labelFr: "A" },
          { value: "kg", labelAr: "ب", labelFr: "B" },
        ],
      })
    ).toMatchObject({
      "options.0.value": "errors.field.slug",
    })

    // options forbidden on other question types
    expect(
      questionErrorsOf({
        key: "nursery_name",
        type: "text",
        labelAr: "الاسم",
        labelFr: "Nom",
        options: [
          { value: "opt_a", labelAr: "أ", labelFr: "A" },
          { value: "opt_b", labelAr: "ب", labelFr: "B" },
        ],
      })
    ).toMatchObject({
      options: "errors.questionnaire.optionsNotAllowed",
    })
  })

  test("columns validation: 1..15 for repeater only", () => {
    const validRepeater = {
      key: "sachets_table",
      type: "repeater",
      labelAr: "بطاقة الأكياس",
      labelFr: "Fiche sachets",
      columns: [
        { key: "code", type: "text", labelAr: "الرمز", labelFr: "Code" },
        { key: "length_cm", type: "number", labelAr: "الطول", labelFr: "Longueur" },
      ],
    }

    const norm = normalizeQuestion(validRepeater)
    expect(norm.columns).toHaveLength(2)

    expect(
      questionErrorsOf({
        ...validRepeater,
        columns: [],
      })
    ).toMatchObject({
      columns: "errors.questionnaire.noColumns",
    })

    const tooManyCols = Array.from({ length: 16 }, (_, i) => ({
      key: `col_${i}`,
      type: "text",
      labelAr: `عمود ${i}`,
      labelFr: `Col ${i}`,
    }))
    expect(
      questionErrorsOf({
        ...validRepeater,
        columns: tooManyCols,
      })
    ).toMatchObject({
      columns: "errors.field.range",
    })

    // duplicate column key
    expect(
      questionErrorsOf({
        ...validRepeater,
        columns: [
          { key: "code", type: "text", labelAr: "الرمز", labelFr: "Code" },
          { key: "code", type: "text", labelAr: "الرمز 2", labelFr: "Code 2" },
        ],
      })
    ).toMatchObject({
      "columns.1.key": "errors.questionnaire.duplicateColumn",
    })

    // invalid column key slug
    expect(
      questionErrorsOf({
        ...validRepeater,
        columns: [{ key: "Invalid-Col", type: "text", labelAr: "رمز", labelFr: "Code" }],
      })
    ).toMatchObject({
      "columns.0.key": "errors.field.slug",
    })

    // invalid column type
    expect(
      questionErrorsOf({
        ...validRepeater,
        columns: [{ key: "col_a", type: "repeater", labelAr: "رمز", labelFr: "Code" }],
      })
    ).toMatchObject({
      "columns.0.type": "errors.field.choice",
    })

    // columns forbidden on non-repeater
    expect(
      questionErrorsOf({
        ...validChoiceQuestion,
        columns: [{ key: "col_a", type: "text", labelAr: "رمز", labelFr: "Code" }],
      })
    ).toMatchObject({
      columns: "errors.questionnaire.columnsNotAllowed",
    })

    // column choice options: option value "g" accepted; option value "" and "G" rejected
    const validColWithG = normalizeQuestion({
      ...validRepeater,
      columns: [
        {
          key: "base_unit",
          type: "choice",
          labelAr: "الوحدة",
          labelFr: "Unité",
          options: [
            { value: "g", labelAr: "غرام", labelFr: "Gramme" },
            { value: "kg", labelAr: "كيلوغرام", labelFr: "Kilogramme" },
          ],
        },
      ],
    })
    expect(validColWithG.columns?.[0]?.options?.[0]?.value).toBe("g")

    expect(
      questionErrorsOf({
        ...validRepeater,
        columns: [
          {
            key: "base_unit",
            type: "choice",
            labelAr: "الوحدة",
            labelFr: "Unité",
            options: [
              { value: "", labelAr: "أ", labelFr: "A" },
              { value: "kg", labelAr: "ب", labelFr: "B" },
            ],
          },
        ],
      })
    ).toMatchObject({
      "columns.0.options.0.value": "errors.field.required",
    })

    expect(
      questionErrorsOf({
        ...validRepeater,
        columns: [
          {
            key: "base_unit",
            type: "choice",
            labelAr: "الوحدة",
            labelFr: "Unité",
            options: [
              { value: "G", labelAr: "أ", labelFr: "A" },
              { value: "kg", labelAr: "ب", labelFr: "B" },
            ],
          },
        ],
      })
    ).toMatchObject({
      "columns.0.options.0.value": "errors.field.slug",
    })
  })

  test("binding shape parsing (semantic check deferred)", () => {
    // Policy binding shape
    const qPolicy = normalizeQuestion({
      ...validChoiceQuestion,
      binding: { target: "policy", key: "costing.valuation" },
    })
    expect(qPolicy.binding).toEqual({ target: "policy", key: "costing.valuation" })

    // Catalog rows binding shape
    const qCatalogRows = normalizeQuestion({
      key: "sachets_table",
      type: "repeater",
      labelAr: "بطاقة الأكياس",
      labelFr: "Fiche sachets",
      columns: [{ key: "code", type: "text", labelAr: "الرمز", labelFr: "Code" }],
      binding: {
        target: "catalog",
        catalog: "sachet_types",
        mode: "rows",
        fieldMap: { code: "code" },
      },
    })
    expect(qCatalogRows.binding).toEqual({
      target: "catalog",
      catalog: "sachet_types",
      mode: "rows",
      fieldMap: { code: "code" },
    })

    // Catalog values binding shape
    const qCatalogValues = normalizeQuestion({
      key: "species_list",
      type: "multi_choice",
      labelAr: "الأشجار",
      labelFr: "Arbres",
      options: [
        { value: "pine", labelAr: "صنوبر", labelFr: "Pin" },
        { value: "oak", labelAr: "بلوط", labelFr: "Chêne" },
      ],
      binding: {
        target: "catalog",
        catalog: "tree_species",
        mode: "values",
        field: "nameAr",
      },
    })
    expect(qCatalogValues.binding).toEqual({
      target: "catalog",
      catalog: "tree_species",
      mode: "values",
      field: "nameAr",
    })

    // Tenant binding shape
    const qTenant = normalizeQuestion({
      key: "nursery_name",
      type: "text",
      labelAr: "الاسم",
      labelFr: "Nom",
      binding: { target: "tenant", field: "name" },
    })
    expect(qTenant.binding).toEqual({ target: "tenant", field: "name" })

    // Invalid binding target
    expect(
      questionErrorsOf({
        ...validChoiceQuestion,
        binding: { target: "external_service" },
      })
    ).toMatchObject({
      binding: "errors.questionnaire.binding.unknownTarget",
    })
  })

  test("position validation: optional non-negative integer", () => {
    const q = normalizeQuestion({ ...validChoiceQuestion, position: 3 })
    expect(q.position).toBe(3)

    expect(
      questionErrorsOf({
        ...validChoiceQuestion,
        position: -1,
      })
    ).toMatchObject({
      position: "errors.field.range",
    })
  })

  test("collects all field errors simultaneously", () => {
    const errors = questionErrorsOf({
      key: "",
      type: "unknown",
      labelAr: "",
      labelFr: "x".repeat(501),
      unit: "kg",
    })
    expect(errors).toMatchObject({
      key: "errors.field.required",
      type: "errors.field.choice",
      labelAr: "errors.field.required",
      labelFr: "errors.field.range",
      unit: "errors.questionnaire.unitNotAllowed",
    })
  })
})

describe("normalizeSection", () => {
  const validSection = {
    titleAr: "معلومات عامة",
    titleFr: "Informations générales",
    descriptionAr: "وصف القسم",
    descriptionFr: "Description de la section",
    position: 0,
  }

  test("parses valid section", () => {
    const res = normalizeSection(validSection)
    expect(res).toEqual({
      titleAr: "معلومات عامة",
      titleFr: "Informations générales",
      descriptionAr: "وصف القسم",
      descriptionFr: "Description de la section",
      position: 0,
    })
  })

  test("rejects non-object input", () => {
    expect(() => normalizeSection(null)).toThrow(ValidationError)
    expect(() => normalizeSection("abc")).toThrow(ValidationError)
  })

  test("validates titleAr and titleFr: required <= 120", () => {
    expect(sectionErrorsOf({ ...validSection, titleAr: "" })).toMatchObject({
      titleAr: "errors.field.required",
    })
    expect(sectionErrorsOf({ ...validSection, titleFr: "  " })).toMatchObject({
      titleFr: "errors.field.required",
    })
    expect(sectionErrorsOf({ ...validSection, titleAr: "x".repeat(121) })).toMatchObject({
      titleAr: "errors.field.range",
    })
    expect(sectionErrorsOf({ ...validSection, titleFr: "y".repeat(121) })).toMatchObject({
      titleFr: "errors.field.range",
    })
  })

  test("validates descriptionAr and descriptionFr: optional <= 1000", () => {
    const s = normalizeSection({ ...validSection, descriptionAr: "", descriptionFr: null })
    expect(s.descriptionAr).toBeNull()
    expect(s.descriptionFr).toBeNull()

    expect(sectionErrorsOf({ ...validSection, descriptionAr: "x".repeat(1001) })).toMatchObject({
      descriptionAr: "errors.field.range",
    })
    expect(sectionErrorsOf({ ...validSection, descriptionFr: "y".repeat(1001) })).toMatchObject({
      descriptionFr: "errors.field.range",
    })
  })
})
