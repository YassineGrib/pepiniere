import { describe, expect, test } from "vitest"
import { FERTILIZER_STAGES, RECIPE_STATUSES } from "@workspace/domain"

import { createTranslator } from "./index.ts"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"

const ERROR_KEYS = [
  "notEditable",
  "draftExists",
  "duplicateMaterial",
  "noItems",
  "notFound",
  "familyName",
] as const

describe("recipe labels i18n", () => {
  for (const locale of ["ar", "fr"] as const) {
    const t = createTranslator(locale)

    test(`locale ${locale} has labels for all recipe statuses`, () => {
      for (const status of RECIPE_STATUSES) {
        const label = t(`recipes.statuses.${status}`)
        expect(label).toBeTruthy()
        expect(typeof label).toBe("string")
        expect(label.trim().length).toBeGreaterThan(0)
      }
    })

    test(`locale ${locale} has labels for all fertilizer stages`, () => {
      for (const stage of FERTILIZER_STAGES) {
        const label = t(`recipes.fertilizerStages.${stage}`)
        expect(label).toBeTruthy()
        expect(typeof label).toBe("string")
        expect(label.trim().length).toBeGreaterThan(0)
      }
    })

    test(`locale ${locale} has labels for all errors.recipe.* keys`, () => {
      for (const errorKey of ERROR_KEYS) {
        const label = t(`errors.recipe.${errorKey}`)
        expect(label).toBeTruthy()
        expect(typeof label).toBe("string")
        expect(label.trim().length).toBeGreaterThan(0)
      }
    })

    test(`locale ${locale} has settings section label for recipes`, () => {
      const label = t("settings.sections.recipes")
      expect(label).toBeTruthy()
      expect(typeof label).toBe("string")
      expect(label.trim().length).toBeGreaterThan(0)
    })
  }

  test("ar and fr direct objects contain expected recipe keys and exact values", () => {
    expect(ar.settings.sections.recipes).toBe("خلطات التربة")
    expect(fr.settings.sections.recipes).toBe("Recettes de substrat")

    expect(ar.recipes.statuses.draft).toBe("مسودة")
    expect(ar.recipes.statuses.approved).toBe("معتمدة")
    expect(ar.recipes.statuses.archived).toBe("مؤرشفة")

    expect(fr.recipes.statuses.draft).toBe("Brouillon")
    expect(fr.recipes.statuses.approved).toBe("Approuvée")
    expect(fr.recipes.statuses.archived).toBe("Archivée")

    expect(ar.recipes.fertilizerStages.during_mixing).toBe("أثناء الخلط")
    expect(ar.recipes.fertilizerStages.after_mixing).toBe("بعد الخلط")
    expect(ar.recipes.fertilizerStages.none).toBe("بدون")

    expect(fr.recipes.fertilizerStages.during_mixing).toBe("Pendant le mélange")
    expect(fr.recipes.fertilizerStages.after_mixing).toBe("Après le mélange")
    expect(fr.recipes.fertilizerStages.none).toBe("Aucun")

    expect(ar.errors.recipe.familyName).toBe("لا يمكن تغيير اسم نسخة لاحقة؛ أنشئ خلطة جديدة.")
    expect(fr.errors.recipe.familyName).toBe("Le nom d'une version ultérieure ne peut pas changer ; créez une nouvelle recette.")
  })
})
