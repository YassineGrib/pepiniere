import { describe, expect, test } from "vitest"

import { createTranslator } from "./index.ts"
import type { MessageKey } from "./messages/types.ts"

const REQUIRED_KEYS: MessageKey[] = [
  "settings.sections.questionnaire",
  "errors.questionnaire.required",
  "errors.questionnaire.noPublished",
  "errors.questionnaire.answer.invalid",
  "questionnaire.title",
  "questionnaire.subtitle",
  "questionnaire.stepProgress",
  "questionnaire.previous",
  "questionnaire.saveAndContinue",
  "questionnaire.doItLater",
  "questionnaire.reviewAndApply",
  "questionnaire.continueAnswering",
  "questionnaire.reapply",
  "questionnaire.editSection",
  "questionnaire.addRow",
  "questionnaire.removeRow",
  "questionnaire.yes",
  "questionnaire.no",
  "questionnaire.comingSoon",
  "questionnaire.fileComingSoon",
  "questionnaire.choosePlaceholder",
  "questionnaire.notAnswered",
  "questionnaire.newerVersionAvailable",
  "questionnaire.answerNewQuestions",
  "questionnaire.retry",
  "questionnaire.area",
  "questionnaire.noAccess",
  "questionnaire.noAccessDescription",
  "questionnaire.conflicts",
  "questionnaire.conflictsDescription",
  "questionnaire.needsCompletion",
  "questionnaire.appliedWithCounts",
  "questionnaire.status.title",
  "questionnaire.status.notStarted",
  "questionnaire.status.inProgress",
  "questionnaire.status.applied",
  "questionnaire.banner.text",
  "questionnaire.banner.link",
  "questionnaire.preview.title",
  "questionnaire.preview.description",
  "questionnaire.preview.missingRequired",
  "questionnaire.preview.willBeCreated",
  "questionnaire.preview.policiesChange",
  "questionnaire.preview.nurseryDetails",
  "questionnaire.preview.rejectedRows",
  "questionnaire.preview.manualSettings",
  "questionnaire.preview.needsCompletion",
  "questionnaire.preview.conflicts",
  "questionnaire.preview.conflictsDescription",
  "questionnaire.preview.notes",
  "questionnaire.preview.unchanged",
  "questionnaire.preview.confirmTitle",
  "questionnaire.preview.confirmBody",
  "questionnaire.preview.applyButton",
  "questionnaire.preview.applying",
  "questionnaire.preview.backToQuestions",
  "questionnaire.preview.rowNumber",
  "questionnaire.preview.enterInSettings",
  "questionnaire.toasts.saved",
  "questionnaire.toasts.applied",
  "questionnaire.toasts.appliedWithCounts",
]

describe("questionnaire i18n labels", () => {
  const tAr = createTranslator("ar")
  const tFr = createTranslator("fr")

  test("Arabic dictionary contains every required questionnaire key", () => {
    for (const key of REQUIRED_KEYS) {
      const translated = tAr(key)
      expect(translated, `Missing Arabic key: ${key}`).toBeDefined()
      expect(typeof translated).toBe("string")
      expect(translated.trim().length).toBeGreaterThan(0)
      expect(translated).not.toBe(key)
    }
  })

  test("French dictionary contains every required questionnaire key", () => {
    for (const key of REQUIRED_KEYS) {
      const translated = tFr(key)
      expect(translated, `Missing French key: ${key}`).toBeDefined()
      expect(typeof translated).toBe("string")
      expect(translated.trim().length).toBeGreaterThan(0)
      expect(translated).not.toBe(key)
    }
  })
})
