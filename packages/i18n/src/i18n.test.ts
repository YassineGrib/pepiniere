import { describe, expect, test } from "vitest"

import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"
import { createTranslator, dirOf, formatNumber, isLocale, resolveLocale } from "./index.ts"

function flatKeys(obj: object, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "string" ? [`${prefix}${k}`] : flatKeys(v as object, `${prefix}${k}.`)
  )
}

describe("translator", () => {
  test("translates French", () => {
    expect(createTranslator("fr")("nav.dashboard")).toBe("Tableau de bord")
  })

  test("translates Arabic", () => {
    expect(createTranslator("ar")("nav.dashboard")).toBe("لوحة التحكم")
  })

  test("interpolates params", () => {
    expect(createTranslator("fr")("app.welcome", { name: "Amina" })).toBe("Bienvenue, Amina")
  })

  test("keeps missing params visible", () => {
    expect(createTranslator("fr")("app.welcome")).toBe("Bienvenue, {name}")
  })

  test("fr has exactly the keys of ar", () => {
    expect(flatKeys(fr).sort()).toEqual(flatKeys(ar).sort())
  })

  test("no empty translations", () => {
    for (const catalog of [ar, fr]) {
      for (const key of flatKeys(catalog)) {
        const value = key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], catalog)
        expect(String(value).trim(), key).not.toBe("")
      }
    }
  })

  test("translates production labor keys in ar and fr", () => {
    const tFr = createTranslator("fr")
    const tAr = createTranslator("ar")

    expect(tFr("production.batches.labor.title")).toBe("Main-d'œuvre liée")
    expect(tAr("production.batches.labor.title")).toBe("العمالة المرتبطة")

    expect(tFr("production.runs.mixing.laborApprovalHint")).toBe("Le travail sera validé avec le cycle.")
    expect(tAr("production.runs.mixing.laborApprovalHint")).toBe("سيتم اعتماد العمل المسجل تلقائيًا عند الموافقة على الدورة.")

    expect(tFr("production.runs.cancelDialog.approvedLaborWarning", { count: 3 })).toBe(
      "Le travail approuvé lié sera annulé (3 saisies)"
    )
    expect(tAr("production.runs.cancelDialog.approvedLaborWarning", { count: 3 })).toBe(
      "سيتم إلغاء العمل المعتمد المرتبط بهذه الدورة (3 سجل)"
    )

    expect(tFr("production.batches.cancelDialog.approvedLaborWarning", { count: 2 })).toBe(
      "Le travail approuvé lié sera annulé (2 saisies)"
    )
    expect(tAr("production.batches.cancelDialog.approvedLaborWarning", { count: 2 })).toBe(
      "سيتم إلغاء العمل المعتمد المرتبط بهذه الدفعة (2 سجل)"
    )

    expect(tFr("production.batches.cancelOpDialog.approvedLaborWarning", { count: 1 })).toBe(
      "Le travail approuvé lié sera annulé (1 saisies)"
    )
    expect(tAr("production.batches.cancelOpDialog.approvedLaborWarning", { count: 1 })).toBe(
      "سيتم إلغاء العمل المعتمد المرتبط بهذه العملية (1 سجل)"
    )
  })
})

describe("locale", () => {
  test("direction", () => {
    expect(dirOf("ar")).toBe("rtl")
    expect(dirOf("fr")).toBe("ltr")
  })

  test("isLocale", () => {
    expect(isLocale("ar")).toBe(true)
    expect(isLocale("en")).toBe(false)
    expect(isLocale(undefined)).toBe(false)
  })

  test("cookie wins over the header", () => {
    expect(resolveLocale({ cookie: "fr", acceptLanguage: "ar-DZ,ar;q=0.9" })).toBe("fr")
  })

  test("resolveLocale ignores invalid cookie", () => {
    expect(resolveLocale({ cookie: "en", acceptLanguage: "fr-FR,fr;q=0.9" })).toBe("fr")
    expect(resolveLocale({ cookie: "xx" })).toBe("ar")
    expect(resolveLocale({})).toBe("ar")
  })

  test("accept-language picks the first supported language in order", () => {
    expect(resolveLocale({ acceptLanguage: "en-US,en;q=0.9,ar;q=0.8,fr;q=0.7" })).toBe("ar")
  })
})

describe("formatting", () => {
  test("French number grouping", () => {
    expect(formatNumber(1234.5, "fr")).toMatch(/1\s?234,5/)
  })
})
