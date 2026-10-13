import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import type { TemplateDraft } from "./model.ts"
import { validateTemplate } from "./validate.ts"

function templateErrorsOf(draft: TemplateDraft) {
  try {
    validateTemplate(draft)
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected a ValidationError")
}

const validDraft: TemplateDraft = {
  titleAr: "استبيان الإعداد",
  titleFr: "Questionnaire d'onboarding",
  sections: [
    {
      titleAr: "القسم الأول",
      titleFr: "Section 1",
      descriptionAr: null,
      descriptionFr: null,
      questions: [
        {
          key: "s1_q1",
          type: "text",
          labelAr: "اسم المشتلة",
          labelFr: "Nom de la pépinière",
          helpAr: null,
          helpFr: null,
          required: true,
          unit: null,
          options: null,
          columns: null,
          binding: { target: "tenant", field: "name" },
        },
      ],
    },
  ],
}

describe("validateTemplate", () => {
  test("passes valid template without throwing", () => {
    expect(() => validateTemplate(validDraft)).not.toThrow()
  })

  test("validates template titles: required <= 120", () => {
    expect(templateErrorsOf({ ...validDraft, titleAr: "" })).toMatchObject({
      titleAr: "errors.field.required",
    })
    expect(templateErrorsOf({ ...validDraft, titleFr: "  " })).toMatchObject({
      titleFr: "errors.field.required",
    })
    expect(templateErrorsOf({ ...validDraft, titleAr: "x".repeat(121) })).toMatchObject({
      titleAr: "errors.field.range",
    })
    expect(templateErrorsOf({ ...validDraft, titleFr: "y".repeat(121) })).toMatchObject({
      titleFr: "errors.field.range",
    })
  })

  test("requires at least one section", () => {
    expect(templateErrorsOf({ ...validDraft, sections: [] })).toMatchObject({
      sections: "errors.questionnaire.noSections",
    })
  })

  test("validates section fields", () => {
    const draft: TemplateDraft = {
      ...validDraft,
      sections: [
        {
          titleAr: "",
          titleFr: "x".repeat(121),
          descriptionAr: "d".repeat(1001),
          descriptionFr: null,
          questions: validDraft.sections[0]!.questions,
        },
      ],
    }
    const errors = templateErrorsOf(draft)
    expect(errors).toMatchObject({
      "sections.0.titleAr": "errors.field.required",
      "sections.0.titleFr": "errors.field.range",
      "sections.0.descriptionAr": "errors.field.range",
    })
  })

  test("requires each section to have at least one question", () => {
    const draft: TemplateDraft = {
      ...validDraft,
      sections: [
        {
          titleAr: "القسم الأول",
          titleFr: "Section 1",
          descriptionAr: null,
          descriptionFr: null,
          questions: [],
        },
      ],
    }
    expect(templateErrorsOf(draft)).toMatchObject({
      "sections.0.questions": "errors.questionnaire.noQuestions",
    })
  })

  test("detects duplicate question keys across the template", () => {
    const draft: TemplateDraft = {
      ...validDraft,
      sections: [
        {
          titleAr: "القسم 1",
          titleFr: "Section 1",
          descriptionAr: null,
          descriptionFr: null,
          questions: [
            {
              key: "duplicate_key",
              type: "text",
              labelAr: "سؤال 1",
              labelFr: "Q1",
              helpAr: null,
              helpFr: null,
              required: false,
              unit: null,
              options: null,
              columns: null,
              binding: null,
            },
          ],
        },
        {
          titleAr: "القسم 2",
          titleFr: "Section 2",
          descriptionAr: null,
          descriptionFr: null,
          questions: [
            {
              key: "duplicate_key",
              type: "text",
              labelAr: "سؤال 2",
              labelFr: "Q2",
              helpAr: null,
              helpFr: null,
              required: false,
              unit: null,
              options: null,
              columns: null,
              binding: null,
            },
          ],
        },
      ],
    }
    const errors = templateErrorsOf(draft)
    expect(errors).toMatchObject({
      "sections.1.questions.0.key": "errors.questionnaire.duplicateKey",
    })
    expect(errors["sections.0.questions.0.key"]).toBeUndefined()
  })

  test("validates question bindings and sets error on .binding", () => {
    const draft: TemplateDraft = {
      ...validDraft,
      sections: [
        {
          titleAr: "القسم 1",
          titleFr: "Section 1",
          descriptionAr: null,
          descriptionFr: null,
          questions: [
            {
              key: "q_mismatched",
              type: "text", // text bound to enum policy -> typeMismatch
              labelAr: "سؤال",
              labelFr: "Question",
              helpAr: null,
              helpFr: null,
              required: false,
              unit: null,
              options: null,
              columns: null,
              binding: { target: "policy", key: "costing.valuation" },
            },
          ],
        },
      ],
    }
    expect(templateErrorsOf(draft)).toMatchObject({
      "sections.0.questions.0.binding": "errors.questionnaire.binding.typeMismatch",
    })
  })

  test("collects all errors from template, sections, and questions in one ValidationError", () => {
    const draft: TemplateDraft = {
      titleAr: "",
      titleFr: "Titre",
      sections: [
        {
          titleAr: "",
          titleFr: "Sec",
          descriptionAr: null,
          descriptionFr: null,
          questions: [
            {
              key: "q1",
              type: "text",
              labelAr: "س1",
              labelFr: "Q1",
              helpAr: null,
              helpFr: null,
              required: false,
              unit: null,
              options: null,
              columns: null,
              binding: { target: "tenant", field: "unknown_field" },
            },
          ],
        },
      ],
    }
    const errors = templateErrorsOf(draft)
    expect(errors).toMatchObject({
      titleAr: "errors.field.required",
      "sections.0.titleAr": "errors.field.required",
      "sections.0.questions.0.binding": "errors.questionnaire.binding.unknownField",
    })
  })

  test("runs normalizeQuestion and folds column slug errors under sections.i.questions.j.columns.k.key", () => {
    const draft: TemplateDraft = {
      ...validDraft,
      sections: [
        {
          titleAr: "القسم الأول",
          titleFr: "Section 1",
          descriptionAr: null,
          descriptionFr: null,
          questions: [
            {
              key: "s1_rep",
              type: "repeater",
              labelAr: "سؤال مكرر",
              labelFr: "Question répétable",
              helpAr: null,
              helpFr: null,
              required: false,
              unit: null,
              options: null,
              columns: [
                {
                  key: "camelCaseKey", // camelCase is invalid slug
                  type: "text",
                  labelAr: "عمود",
                  labelFr: "Colonne",
                },
              ],
              binding: null,
            },
          ],
        },
      ],
    }
    const errors = templateErrorsOf(draft)
    expect(errors).toMatchObject({
      "sections.0.questions.0.columns.0.key": "errors.field.slug",
    })
  })

  test("runs normalizeQuestion and folds invalid question key slug error under sections.i.questions.j.key", () => {
    const draft: TemplateDraft = {
      ...validDraft,
      sections: [
        {
          titleAr: "القسم الأول",
          titleFr: "Section 1",
          descriptionAr: null,
          descriptionFr: null,
          questions: [
            {
              key: "INVALID-KEY!", // Invalid slug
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
            },
          ],
        },
      ],
    }
    const errors = templateErrorsOf(draft)
    expect(errors).toMatchObject({
      "sections.0.questions.0.key": "errors.field.slug",
    })
  })

  test("runs normalizeSection and folds section normalization errors under sections.i.field", () => {
    const draft: TemplateDraft = {
      ...validDraft,
      sections: [
        {
          titleAr: "   ",
          titleFr: "Section 1",
          descriptionAr: "d".repeat(1005),
          descriptionFr: null,
          position: -1,
          questions: validDraft.sections[0]?.questions ?? [],
        },
      ],
    }
    const errors = templateErrorsOf(draft)
    expect(errors).toMatchObject({
      "sections.0.titleAr": "errors.field.required",
      "sections.0.descriptionAr": "errors.field.range",
      "sections.0.position": "errors.field.range",
    })
  })
})
