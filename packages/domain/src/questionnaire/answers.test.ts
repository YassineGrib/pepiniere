import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import { missingRequired, normalizeAnswer, normalizeAnswers } from "./answers.ts"
import type { QuestionValues, TemplateDraft } from "./model.ts"

function errorsOf(fn: () => unknown): Record<string, string> {
  try {
    fn()
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected ValidationError")
}

const baseQuestion: QuestionValues = {
  key: "q_test",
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
}

describe("normalizeAnswer", () => {
  describe("text and long_text", () => {
    test("trims string and accepts valid text", () => {
      const q: QuestionValues = { ...baseQuestion, key: "name", type: "text" }
      expect(normalizeAnswer(q, "  Pepiniere Atlas  ")).toBe("Pepiniere Atlas")
    })

    test("blank values normalize to null", () => {
      const q: QuestionValues = { ...baseQuestion, key: "name", type: "text" }
      expect(normalizeAnswer(q, null)).toBeNull()
      expect(normalizeAnswer(q, undefined)).toBeNull()
      expect(normalizeAnswer(q, "")).toBeNull()
      expect(normalizeAnswer(q, "   ")).toBeNull()
    })

    test("string > 4000 characters throws ValidationError", () => {
      const q: QuestionValues = { ...baseQuestion, key: "desc", type: "long_text" }
      const errors = errorsOf(() => normalizeAnswer(q, "x".repeat(4001)))
      expect(errors).toMatchObject({ desc: "errors.questionnaire.answer.invalid" })
    })

    test("non-string and non-number types throw ValidationError", () => {
      const q: QuestionValues = { ...baseQuestion, key: "name", type: "text" }
      expect(errorsOf(() => normalizeAnswer(q, { foo: "bar" }))).toMatchObject({
        name: "errors.questionnaire.answer.invalid",
      })
      expect(errorsOf(() => normalizeAnswer(q, true))).toMatchObject({
        name: "errors.questionnaire.answer.invalid",
      })
    })
  })

  describe("number", () => {
    test("accepts numbers and strings with dot or French comma", () => {
      const q: QuestionValues = { ...baseQuestion, key: "area", type: "number" }
      expect(normalizeAnswer(q, 42)).toBe(42)
      expect(normalizeAnswer(q, "42.5")).toBe(42.5)
      expect(normalizeAnswer(q, "42,5")).toBe(42.5)
      expect(normalizeAnswer(q, 0)).toBe(0)
      expect(normalizeAnswer(q, "0")).toBe(0)
    })

    test("blank values normalize to null", () => {
      const q: QuestionValues = { ...baseQuestion, key: "area", type: "number" }
      expect(normalizeAnswer(q, null)).toBeNull()
      expect(normalizeAnswer(q, undefined)).toBeNull()
      expect(normalizeAnswer(q, "")).toBeNull()
      expect(normalizeAnswer(q, "   ")).toBeNull()
    })

    test("non-numeric strings throw ValidationError", () => {
      const q: QuestionValues = { ...baseQuestion, key: "area", type: "number" }
      expect(errorsOf(() => normalizeAnswer(q, "abc"))).toMatchObject({
        area: "errors.questionnaire.answer.invalid",
      })
      expect(errorsOf(() => normalizeAnswer(q, "-10"))).toMatchObject({
        area: "errors.questionnaire.answer.invalid",
      })
      expect(errorsOf(() => normalizeAnswer(q, "12..5"))).toMatchObject({
        area: "errors.questionnaire.answer.invalid",
      })
    })
  })

  describe("choice", () => {
    const qChoice: QuestionValues = {
      ...baseQuestion,
      key: "choice_q",
      type: "choice",
      options: [
        { value: "opt_a", labelAr: "أ", labelFr: "A" },
        { value: "opt_b", labelAr: "ب", labelFr: "B" },
      ],
    }

    test("accepts valid option value", () => {
      expect(normalizeAnswer(qChoice, "opt_a")).toBe("opt_a")
      expect(normalizeAnswer(qChoice, "  opt_b  ")).toBe("opt_b")
    })

    test("blank values normalize to null", () => {
      expect(normalizeAnswer(qChoice, null)).toBeNull()
      expect(normalizeAnswer(qChoice, undefined)).toBeNull()
      expect(normalizeAnswer(qChoice, "")).toBeNull()
    })

    test("unknown option value throws ValidationError", () => {
      expect(errorsOf(() => normalizeAnswer(qChoice, "opt_unknown"))).toMatchObject({
        choice_q: "errors.questionnaire.answer.invalid",
      })
    })

    test("non-string throws ValidationError", () => {
      expect(errorsOf(() => normalizeAnswer(qChoice, 123))).toMatchObject({
        choice_q: "errors.questionnaire.answer.invalid",
      })
    })
  })

  describe("multi_choice", () => {
    const qMulti: QuestionValues = {
      ...baseQuestion,
      key: "multi_q",
      type: "multi_choice",
      options: [
        { value: "opt_1", labelAr: "1", labelFr: "1" },
        { value: "opt_2", labelAr: "2", labelFr: "2" },
        { value: "opt_3", labelAr: "3", labelFr: "3" },
      ],
    }

    test("accepts array of valid options and removes duplicates while preserving order", () => {
      expect(normalizeAnswer(qMulti, ["opt_1", "opt_2"])).toEqual(["opt_1", "opt_2"])
      expect(normalizeAnswer(qMulti, ["opt_2", "opt_1", "opt_2"])).toEqual(["opt_2", "opt_1"])
    })

    test("blank values normalize to null", () => {
      expect(normalizeAnswer(qMulti, null)).toBeNull()
      expect(normalizeAnswer(qMulti, undefined)).toBeNull()
    })

    test("empty array returns empty array", () => {
      expect(normalizeAnswer(qMulti, [])).toEqual([])
    })

    test("array with invalid option throws ValidationError", () => {
      expect(errorsOf(() => normalizeAnswer(qMulti, ["opt_1", "invalid"]))).toMatchObject({
        multi_q: "errors.questionnaire.answer.invalid",
      })
    })

    test("non-array non-blank input throws ValidationError", () => {
      expect(errorsOf(() => normalizeAnswer(qMulti, "opt_1"))).toMatchObject({
        multi_q: "errors.questionnaire.answer.invalid",
      })
    })
  })

  describe("boolean", () => {
    const qBool: QuestionValues = { ...baseQuestion, key: "flag", type: "boolean" }

    test("accepts true/false/'true'/'false'/'on'/'off'", () => {
      expect(normalizeAnswer(qBool, true)).toBe(true)
      expect(normalizeAnswer(qBool, "true")).toBe(true)
      expect(normalizeAnswer(qBool, "on")).toBe(true)
      expect(normalizeAnswer(qBool, false)).toBe(false)
      expect(normalizeAnswer(qBool, "false")).toBe(false)
      expect(normalizeAnswer(qBool, "off")).toBe(false)
    })

    test("blank values normalize to null", () => {
      expect(normalizeAnswer(qBool, null)).toBeNull()
      expect(normalizeAnswer(qBool, undefined)).toBeNull()
      expect(normalizeAnswer(qBool, "")).toBeNull()
    })

    test("invalid values throw ValidationError", () => {
      expect(errorsOf(() => normalizeAnswer(qBool, "maybe"))).toMatchObject({
        flag: "errors.questionnaire.answer.invalid",
      })
      expect(errorsOf(() => normalizeAnswer(qBool, 1))).toMatchObject({
        flag: "errors.questionnaire.answer.invalid",
      })
    })
  })

  describe("file", () => {
    test("file question always returns null", () => {
      const qFile: QuestionValues = { ...baseQuestion, key: "doc", type: "file" }
      expect(normalizeAnswer(qFile, "path/to/file.pdf")).toBeNull()
      expect(normalizeAnswer(qFile, { name: "upload.png" })).toBeNull()
      expect(normalizeAnswer(qFile, null)).toBeNull()
    })
  })

  describe("repeater", () => {
    const qRepeater: QuestionValues = {
      ...baseQuestion,
      key: "sachets",
      type: "repeater",
      columns: [
        { key: "code", type: "text", labelAr: "الرمز", labelFr: "Code" },
        { key: "fillKg", type: "number", labelAr: "الوزن", labelFr: "Poids" },
        {
          key: "status",
          type: "choice",
          labelAr: "الحالة",
          labelFr: "Statut",
          options: [
            { value: "active", labelAr: "نشط", labelFr: "Actif" },
            { value: "inactive", labelAr: "غير نشط", labelFr: "Inactif" },
          ],
        },
        { key: "reusable", type: "boolean", labelAr: "قابل لإعادة الاستخدام", labelFr: "Réutilisable" },
      ],
    }

    test("normalises rows according to column types", () => {
      const raw = [
        { code: "  S1  ", fillKg: "1,5", status: "active", reusable: "on" },
        { code: "S2", fillKg: 2, status: "inactive", reusable: false },
      ]
      expect(normalizeAnswer(qRepeater, raw)).toEqual([
        { code: "S1", fillKg: 1.5, status: "active", reusable: true },
        { code: "S2", fillKg: 2, status: "inactive", reusable: false },
      ])
    })

    test("drops rows whose cells are all blank", () => {
      const raw = [
        { code: "S1", fillKg: "1", status: "active", reusable: true },
        { code: "", fillKg: null, status: undefined, reusable: "" },
        { code: "   ", fillKg: "", status: null, reusable: null },
      ]
      expect(normalizeAnswer(qRepeater, raw)).toEqual([
        { code: "S1", fillKg: 1, status: "active", reusable: true },
      ])
    })

    test("blank raw returns null, empty array returns empty array", () => {
      expect(normalizeAnswer(qRepeater, null)).toBeNull()
      expect(normalizeAnswer(qRepeater, undefined)).toBeNull()
      expect(normalizeAnswer(qRepeater, [])).toEqual([])
    })

    test("collects invalid cell errors keyed <prefix>.<row>.<column>", () => {
      const raw = [
        { code: "S1", fillKg: "abc", status: "unknown", reusable: "bad" },
      ]
      const errors = errorsOf(() => normalizeAnswer(qRepeater, raw))
      expect(errors).toMatchObject({
        "sachets.0.fillKg": "errors.questionnaire.answer.invalid",
        "sachets.0.status": "errors.questionnaire.answer.invalid",
        "sachets.0.reusable": "errors.questionnaire.answer.invalid",
      })
    })

    test("non-object row throws error keyed <prefix>.<row>", () => {
      const raw = ["not an object"]
      const errors = errorsOf(() => normalizeAnswer(qRepeater, raw))
      expect(errors).toMatchObject({
        "sachets.0": "errors.questionnaire.answer.invalid",
      })
    })

    test("> 100 rows throws ValidationError", () => {
      const raw = Array.from({ length: 101 }, (_, i) => ({ code: `S${i}`, fillKg: 1 }))
      const errors = errorsOf(() => normalizeAnswer(qRepeater, raw))
      expect(errors).toMatchObject({
        sachets: "errors.questionnaire.answer.invalid",
      })
    })

    test("non-array throws ValidationError", () => {
      const errors = errorsOf(() => normalizeAnswer(qRepeater, "invalid"))
      expect(errors).toMatchObject({
        sachets: "errors.questionnaire.answer.invalid",
      })
    })
  })
})

describe("normalizeAnswers", () => {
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
          { ...baseQuestion, key: "name", type: "text" },
          { ...baseQuestion, key: "area", type: "number" },
          {
            ...baseQuestion,
            key: "sachets",
            type: "repeater",
            columns: [
              { key: "code", type: "text", labelAr: "رمز", labelFr: "Code" },
              { key: "fillKg", type: "number", labelAr: "وزن", labelFr: "Poids" },
            ],
          },
        ],
      },
    ],
  }

  test("normalises valid answers for all questions in template", () => {
    const raw = {
      name: "  Pepiniere  ",
      area: "50,5",
      sachets: [{ code: "S1", fillKg: "2,5" }],
    }
    const result = normalizeAnswers(template, raw)
    expect(result).toEqual({
      name: "Pepiniere",
      area: 50.5,
      sachets: [{ code: "S1", fillKg: 2.5 }],
    })
  })

  test("unanswered questions normalize to null", () => {
    const raw = { name: "Pepiniere" }
    const result = normalizeAnswers(template, raw)
    expect(result).toEqual({
      name: "Pepiniere",
      area: null,
      sachets: null,
    })
  })

  test("collects errors keyed answers.<key> and answers.<key>.<row>.<column> in one ValidationError", () => {
    const raw = {
      name: { invalid: "type" },
      area: "not a number",
      sachets: [{ code: "S1", fillKg: "invalid number" }],
    }
    const errors = errorsOf(() => normalizeAnswers(template, raw))
    expect(errors).toMatchObject({
      "answers.name": "errors.questionnaire.answer.invalid",
      "answers.area": "errors.questionnaire.answer.invalid",
      "answers.sachets.0.fillKg": "errors.questionnaire.answer.invalid",
    })
  })

  test("throws when raw is not an object", () => {
    expect(errorsOf(() => normalizeAnswers(template, "invalid"))).toMatchObject({
      answers: "errors.questionnaire.answer.invalid",
    })
    expect(errorsOf(() => normalizeAnswers(template, null))).toMatchObject({
      answers: "errors.questionnaire.answer.invalid",
    })
  })
})

describe("missingRequired", () => {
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
          { ...baseQuestion, key: "req_text", type: "text", required: true },
          { ...baseQuestion, key: "opt_text", type: "text", required: false },
          { ...baseQuestion, key: "req_num", type: "number", required: true },
          {
            ...baseQuestion,
            key: "req_choice",
            type: "choice",
            required: true,
            options: [{ value: "v1", labelAr: "1", labelFr: "1" }],
          },
          {
            ...baseQuestion,
            key: "req_multi",
            type: "multi_choice",
            required: true,
            options: [{ value: "m1", labelAr: "1", labelFr: "1" }],
          },
          { ...baseQuestion, key: "req_bool", type: "boolean", required: true },
          {
            ...baseQuestion,
            key: "req_rep",
            type: "repeater",
            required: true,
            columns: [{ key: "c1", type: "text", labelAr: "1", labelFr: "1" }],
          },
          { ...baseQuestion, key: "req_file", type: "file", required: true },
        ],
      },
    ],
  }

  test("detects required questions whose answer is null or empty", () => {
    const answers = {
      req_text: "",
      opt_text: null,
      req_num: null,
      req_choice: null,
      req_multi: [],
      req_bool: null,
      req_rep: [],
      req_file: null,
    }
    const missing = missingRequired(template, answers)
    // File question never counts even if required
    expect(missing).toEqual([
      "req_text",
      "req_num",
      "req_choice",
      "req_multi",
      "req_bool",
      "req_rep",
    ])
    expect(missing).not.includes("req_file")
    expect(missing).not.includes("opt_text")
  })

  test("0 and false are valid answers and not counted as missing", () => {
    const answers = {
      req_text: "Atlas",
      opt_text: null,
      req_num: 0,
      req_choice: "v1",
      req_multi: ["m1"],
      req_bool: false,
      req_rep: [{ c1: "row" }],
      req_file: null,
    }
    const missing = missingRequired(template, answers)
    expect(missing).toEqual([])
  })

  test("treats missing keys as null/empty", () => {
    const answers = {}
    const missing = missingRequired(template, answers)
    expect(missing).toEqual([
      "req_text",
      "req_num",
      "req_choice",
      "req_multi",
      "req_bool",
      "req_rep",
    ])
  })
})
