import { describe, expect, it } from "vitest"

import { QUESTION_TYPES } from "@workspace/domain"

import { createTranslator } from "./index.ts"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"
import type { MessageKey } from "./messages/types.ts"

describe("platform labels and questionnaire error messages", () => {
  const tAr = createTranslator("ar")
  const tFr = createTranslator("fr")

  it("covers every QUESTION_TYPES value in Arabic and French", () => {
    for (const qType of QUESTION_TYPES) {
      expect(ar.platform.questionTypes[qType]).toBeDefined()
      expect(typeof ar.platform.questionTypes[qType]).toBe("string")
      expect(ar.platform.questionTypes[qType].trim().length).toBeGreaterThan(0)

      expect(fr.platform.questionTypes[qType]).toBeDefined()
      expect(typeof fr.platform.questionTypes[qType]).toBe("string")
      expect(fr.platform.questionTypes[qType].trim().length).toBeGreaterThan(0)

      const key = `platform.questionTypes.${qType}` as MessageKey
      expect(tAr(key)).toBe(ar.platform.questionTypes[qType])
      expect(tFr(key)).toBe(fr.platform.questionTypes[qType])
    }
  })

  it("covers every errors.questionnaire.* key in Arabic and French", () => {
    const errorKeys = [
      "notEditable",
      "draftExists",
      "notRetirable",
      "notFound",
      "duplicateKey",
    ] as const

    for (const key of errorKeys) {
      expect(ar.errors.questionnaire[key]).toBeDefined()
      expect(typeof ar.errors.questionnaire[key]).toBe("string")
      expect(ar.errors.questionnaire[key].trim().length).toBeGreaterThan(0)

      expect(fr.errors.questionnaire[key]).toBeDefined()
      expect(typeof fr.errors.questionnaire[key]).toBe("string")
      expect(fr.errors.questionnaire[key].trim().length).toBeGreaterThan(0)

      const fullKey = `errors.questionnaire.${key}` as MessageKey
      expect(tAr(fullKey)).toBe(ar.errors.questionnaire[key])
      expect(tFr(fullKey)).toBe(fr.errors.questionnaire[key])
    }

    const bindingErrorKeys = [
      "unknownTarget",
      "unknownKey",
      "typeMismatch",
      "unknownField",
      "optionNotAllowed",
    ] as const

    for (const key of bindingErrorKeys) {
      expect(ar.errors.questionnaire.binding[key]).toBeDefined()
      expect(typeof ar.errors.questionnaire.binding[key]).toBe("string")
      expect(ar.errors.questionnaire.binding[key].trim().length).toBeGreaterThan(0)

      expect(fr.errors.questionnaire.binding[key]).toBeDefined()
      expect(typeof fr.errors.questionnaire.binding[key]).toBe("string")
      expect(fr.errors.questionnaire.binding[key].trim().length).toBeGreaterThan(0)

      const fullKey = `errors.questionnaire.binding.${key}` as MessageKey
      expect(tAr(fullKey)).toBe(ar.errors.questionnaire.binding[key])
      expect(tFr(fullKey)).toBe(fr.errors.questionnaire.binding[key])
    }
  })
})
