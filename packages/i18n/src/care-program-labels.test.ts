import { describe, expect, test } from "vitest"
import {
  CARE_METHODS,
  CARE_QUANTITY_UNITS,
  CARE_STEP_TYPES,
  GROWTH_STAGES,
} from "@workspace/domain"

import { createTranslator } from "./index.ts"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"

const CARE_ERROR_KEYS = [
  "noSteps",
  "endBeforeStart",
  "unitWithoutQuantity",
  "notFound",
] as const

describe("care program labels i18n", () => {
  for (const locale of ["ar", "fr"] as const) {
    const t = createTranslator(locale)

    test(`locale ${locale} has labels for all care step types`, () => {
      for (const stepType of CARE_STEP_TYPES) {
        const label = t(`carePrograms.stepTypes.${stepType}`)
        expect(label).toBeTruthy()
        expect(typeof label).toBe("string")
        expect(label.trim().length).toBeGreaterThan(0)
      }
    })

    test(`locale ${locale} has labels for all care methods`, () => {
      for (const method of CARE_METHODS) {
        const label = t(`carePrograms.methods.${method}`)
        expect(label).toBeTruthy()
        expect(typeof label).toBe("string")
        expect(label.trim().length).toBeGreaterThan(0)
      }
    })

    test(`locale ${locale} has labels for all care quantity units`, () => {
      for (const unit of CARE_QUANTITY_UNITS) {
        const label = t(`carePrograms.quantityUnits.${unit}`)
        expect(label).toBeTruthy()
        expect(typeof label).toBe("string")
        expect(label.trim().length).toBeGreaterThan(0)
      }
    })

    test(`locale ${locale} has labels for all growth stages`, () => {
      for (const stage of GROWTH_STAGES) {
        const label = t(`catalogs.treatment_protocols.options.growthStage.${stage}`)
        expect(label).toBeTruthy()
        expect(typeof label).toBe("string")
        expect(label.trim().length).toBeGreaterThan(0)
      }
    })

    test(`locale ${locale} has labels for all errors.care.* keys`, () => {
      for (const errorKey of CARE_ERROR_KEYS) {
        const label = t(`errors.care.${errorKey}`)
        expect(label).toBeTruthy()
        expect(typeof label).toBe("string")
        expect(label.trim().length).toBeGreaterThan(0)
      }
    })

    test(`locale ${locale} has settings section label for carePrograms`, () => {
      const label = t("settings.sections.carePrograms")
      expect(label).toBeTruthy()
      expect(typeof label).toBe("string")
      expect(label.trim().length).toBeGreaterThan(0)
    })
  }

  test("ar and fr direct objects contain expected care program keys and exact values", () => {
    expect(ar.settings.sections.carePrograms).toBe("برامج الرعاية")
    expect(fr.settings.sections.carePrograms).toBe("Programmes d’entretien")

    expect(ar.carePrograms.stepTypes.irrigation).toBe("سقي")
    expect(ar.carePrograms.stepTypes.fertilization).toBe("تسميد")
    expect(ar.carePrograms.stepTypes.treatment).toBe("معالجة")
    expect(ar.carePrograms.stepTypes.weeding).toBe("تعشيب")
    expect(ar.carePrograms.stepTypes.root_pruning).toBe("تقليم الجذور")

    expect(fr.carePrograms.stepTypes.irrigation).toBe("Arrosage")
    expect(fr.carePrograms.stepTypes.fertilization).toBe("Fertilisation")
    expect(fr.carePrograms.stepTypes.treatment).toBe("Traitement")
    expect(fr.carePrograms.stepTypes.weeding).toBe("Désherbage")
    expect(fr.carePrograms.stepTypes.root_pruning).toBe("Cernage des racines")

    expect(ar.carePrograms.methods.manual).toBe("يدوي")
    expect(ar.carePrograms.methods.sprinkler).toBe("رش")
    expect(ar.carePrograms.methods.drip).toBe("تنقيط")
    expect(ar.carePrograms.methods.foliar).toBe("رش ورقي")
    expect(ar.carePrograms.methods.soil).toBe("إضافة للتربة")

    expect(fr.carePrograms.methods.manual).toBe("Manuel")
    expect(fr.carePrograms.methods.sprinkler).toBe("Aspersion")
    expect(fr.carePrograms.methods.drip).toBe("Goutte-à-goutte")
    expect(fr.carePrograms.methods.foliar).toBe("Foliaire")
    expect(fr.carePrograms.methods.soil).toBe("Au sol")

    expect(ar.carePrograms.quantityUnits.l_per_m2).toBe("ل/م²")
    expect(ar.carePrograms.quantityUnits.ml_per_sachet).toBe("مل/كيس")
    expect(ar.carePrograms.quantityUnits.g_per_sachet).toBe("غ/كيس")
    expect(ar.carePrograms.quantityUnits.g_per_l).toBe("غ/ل")
    expect(ar.carePrograms.quantityUnits.ml_per_l).toBe("مل/ل")
    expect(ar.carePrograms.quantityUnits.minutes).toBe("دقائق")

    expect(fr.carePrograms.quantityUnits.l_per_m2).toBe("L/m²")
    expect(fr.carePrograms.quantityUnits.ml_per_sachet).toBe("mL/sachet")
    expect(fr.carePrograms.quantityUnits.g_per_sachet).toBe("g/sachet")
    expect(fr.carePrograms.quantityUnits.g_per_l).toBe("g/L")
    expect(fr.carePrograms.quantityUnits.ml_per_l).toBe("mL/L")
    expect(fr.carePrograms.quantityUnits.minutes).toBe("minutes")

    expect(ar.carePrograms.weatherDependent).toBe("حسب الطقس")
    expect(fr.carePrograms.weatherDependent).toBe("Selon la météo")

    expect(ar.errors.care.noSteps).toBe("يجب إضافة خطوة رعاية واحدة على الأقل.")
    expect(ar.errors.care.endBeforeStart).toBe("يجب أن يكون يوم الانتهاء أكبر من أو مساويًا ليوم البدء.")
    expect(ar.errors.care.unitWithoutQuantity).toBe("لا يمكن تحديد الوحدة بدون إدخال الكمية.")
    expect(ar.errors.care.notFound).toBe("برنامج الرعاية غير موجود.")

    expect(fr.errors.care.noSteps).toBe("Le programme doit contenir au moins une étape d'entretien.")
    expect(fr.errors.care.endBeforeStart).toBe("Le jour de fin doit être supérieur ou égal au jour de début.")
    expect(fr.errors.care.unitWithoutQuantity).toBe("L'unité ne peut pas être spécifiée sans quantité.")
    expect(fr.errors.care.notFound).toBe("Programme d’entretien introuvable.")
  })
})
