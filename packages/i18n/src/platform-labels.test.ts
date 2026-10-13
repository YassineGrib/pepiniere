import fs from "node:fs"
import { describe, expect, it } from "vitest"

import { QUESTION_TYPES } from "@workspace/domain"

import { createTranslator } from "./index.ts"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"
import type { MessageKey } from "./messages/types.ts"

const DOMAIN_QUESTIONNAIRE_FILES = [
  "model.ts",
  "bindings.ts",
  "validate.ts",
  "answers.ts",
  "apply.ts",
]

function getDomainErrorKeys(): string[] {
  const keys = new Set<string>()
  for (const file of DOMAIN_QUESTIONNAIRE_FILES) {
    const fileUrl = new URL(`../../domain/src/questionnaire/${file}`, import.meta.url)
    const content = fs.readFileSync(fileUrl, "utf-8")
    const matches = content.matchAll(/["'](errors\.[a-zA-Z0-9_.]+)["']/g)
    for (const match of matches) {
      if (match[1]) {
        keys.add(match[1])
      }
    }
  }
  return Array.from(keys).sort()
}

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

  it("covers every error key produced by domain questionnaire files in Arabic and French", () => {
    const domainErrorKeys = getDomainErrorKeys()
    expect(domainErrorKeys.length).toBeGreaterThan(0)

    for (const key of domainErrorKeys) {
      const arVal = tAr(key as MessageKey)
      expect(arVal).toBeDefined()
      expect(typeof arVal).toBe("string")
      expect(arVal.trim().length).toBeGreaterThan(0)

      const frVal = tFr(key as MessageKey)
      expect(frVal).toBeDefined()
      expect(typeof frVal).toBe("string")
      expect(frVal.trim().length).toBeGreaterThan(0)
    }
  })

  it("covers repository questionnaire error keys in Arabic and French", () => {
    const repoErrorKeys = [
      "errors.questionnaire.notEditable",
      "errors.questionnaire.draftExists",
      "errors.questionnaire.notRetirable",
      "errors.questionnaire.notFound",
    ] as const

    for (const key of repoErrorKeys) {
      const arVal = tAr(key as MessageKey)
      expect(arVal).toBeDefined()
      expect(typeof arVal).toBe("string")
      expect(arVal.trim().length).toBeGreaterThan(0)

      const frVal = tFr(key as MessageKey)
      expect(frVal).toBeDefined()
      expect(typeof frVal).toBe("string")
      expect(frVal.trim().length).toBeGreaterThan(0)
    }
  })
})
