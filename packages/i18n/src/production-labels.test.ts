import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import {
  BATCH_STATUSES,
  RUN_STATUSES,
  RUN_TYPES,
  OPERATION_TYPES,
  OPERATION_STATUSES,
} from "@workspace/domain"

import { createTranslator } from "./index.ts"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"
import type { MessageKey } from "./messages/types.ts"

const NAV_KEYS = [
  "nav.groups.production",
  "nav.productionBatches",
  "nav.productionRuns",
] as const

function getProductionErrorKeys(): string[] {
  const keys = new Set<string>([
    "errors.production.notFound",
    "errors.production.invalidStatus",
    "errors.production.recipeNotApproved",
    "errors.production.overConsumptionBlocked",
    "errors.production.outputExceedsInput",
    "errors.production.sameMaterial",
    "errors.production.sowingExceedsFilled",
    "errors.production.noSowing",
    "errors.production.seedProfileMissing",
    "errors.production.nothingFilled",
    "errors.production.numberTaken",
    "errors.production.fillingInUse",
    "errors.production.lastSowing",
  ])

  const dirUrls = [
    new URL("../../domain/src/production", import.meta.url),
    new URL("../../db/src/production", import.meta.url),
  ]

  for (const dirUrl of dirUrls) {
    const dirPath = fileURLToPath(dirUrl)
    if (fs.existsSync(dirPath)) {
      const files = fs.readdirSync(dirPath)
      for (const file of files) {
        if (file.endsWith(".ts") && !file.endsWith(".test.ts")) {
          const filePath = path.join(dirPath, file)
          const content = fs.readFileSync(filePath, "utf-8")
          const matches = content.matchAll(/["'](errors\.production\.[a-zA-Z0-9_.]+)["']/g)
          for (const match of matches) {
            if (match[1]) {
              keys.add(match[1])
            }
          }
        }
      }
    }
  }

  return Array.from(keys).sort()
}

describe("production labels, statuses, types, errors and navigation", () => {
  const tAr = createTranslator("ar")
  const tFr = createTranslator("fr")

  it("covers every BATCH_STATUSES value in Arabic and French", () => {
    for (const status of BATCH_STATUSES) {
      expect(ar.production.batches.statuses[status]).toBeDefined()
      expect(typeof ar.production.batches.statuses[status]).toBe("string")
      expect(ar.production.batches.statuses[status].trim().length).toBeGreaterThan(0)

      expect(fr.production.batches.statuses[status]).toBeDefined()
      expect(typeof fr.production.batches.statuses[status]).toBe("string")
      expect(fr.production.batches.statuses[status].trim().length).toBeGreaterThan(0)

      const key = `production.batches.statuses.${status}` as MessageKey
      expect(tAr(key)).toBe(ar.production.batches.statuses[status])
      expect(tFr(key)).toBe(fr.production.batches.statuses[status])
    }
  })

  it("covers every RUN_STATUSES value in Arabic and French", () => {
    for (const status of RUN_STATUSES) {
      expect(ar.production.runs.statuses[status]).toBeDefined()
      expect(typeof ar.production.runs.statuses[status]).toBe("string")
      expect(ar.production.runs.statuses[status].trim().length).toBeGreaterThan(0)

      expect(fr.production.runs.statuses[status]).toBeDefined()
      expect(typeof fr.production.runs.statuses[status]).toBe("string")
      expect(fr.production.runs.statuses[status].trim().length).toBeGreaterThan(0)

      const key = `production.runs.statuses.${status}` as MessageKey
      expect(tAr(key)).toBe(ar.production.runs.statuses[status])
      expect(tFr(key)).toBe(fr.production.runs.statuses[status])
    }
  })

  it("covers every RUN_TYPES value in Arabic and French", () => {
    for (const type of RUN_TYPES) {
      expect(ar.production.runs.types[type]).toBeDefined()
      expect(typeof ar.production.runs.types[type]).toBe("string")
      expect(ar.production.runs.types[type].trim().length).toBeGreaterThan(0)

      expect(fr.production.runs.types[type]).toBeDefined()
      expect(typeof fr.production.runs.types[type]).toBe("string")
      expect(fr.production.runs.types[type].trim().length).toBeGreaterThan(0)

      const key = `production.runs.types.${type}` as MessageKey
      expect(tAr(key)).toBe(ar.production.runs.types[type])
      expect(tFr(key)).toBe(fr.production.runs.types[type])
    }
  })

  it("covers every OPERATION_TYPES value in Arabic and French", () => {
    for (const type of OPERATION_TYPES) {
      expect(ar.production.operations.types[type]).toBeDefined()
      expect(typeof ar.production.operations.types[type]).toBe("string")
      expect(ar.production.operations.types[type].trim().length).toBeGreaterThan(0)

      expect(fr.production.operations.types[type]).toBeDefined()
      expect(typeof fr.production.operations.types[type]).toBe("string")
      expect(fr.production.operations.types[type].trim().length).toBeGreaterThan(0)

      const key = `production.operations.types.${type}` as MessageKey
      expect(tAr(key)).toBe(ar.production.operations.types[type])
      expect(tFr(key)).toBe(fr.production.operations.types[type])
    }
  })

  it("covers every OPERATION_STATUSES value in Arabic and French", () => {
    for (const status of OPERATION_STATUSES) {
      expect(ar.production.operations.statuses[status]).toBeDefined()
      expect(typeof ar.production.operations.statuses[status]).toBe("string")
      expect(ar.production.operations.statuses[status].trim().length).toBeGreaterThan(0)

      expect(fr.production.operations.statuses[status]).toBeDefined()
      expect(typeof fr.production.operations.statuses[status]).toBe("string")
      expect(fr.production.operations.statuses[status].trim().length).toBeGreaterThan(0)

      const key = `production.operations.statuses.${status}` as MessageKey
      expect(tAr(key)).toBe(ar.production.operations.statuses[status])
      expect(tFr(key)).toBe(fr.production.operations.statuses[status])
    }
  })

  it("covers every errors.production.* key in Arabic and French", () => {
    const errorKeys = getProductionErrorKeys()
    expect(errorKeys.length).toBeGreaterThan(0)

    for (const key of errorKeys) {
      const arVal = tAr(key as MessageKey)
      expect(arVal).toBeDefined()
      expect(typeof arVal).toBe("string")
      expect(arVal.trim().length).toBeGreaterThan(0)

      const frVal = tFr(key as MessageKey)
      expect(frVal).toBeDefined()
      expect(typeof frVal).toBe("string")
      expect(frVal.trim().length).toBeGreaterThan(0)
    }

    expect(tFr("errors.production.sowingExceedsFilled", { available: 50 })).toContain("50")
    expect(tAr("errors.production.sowingExceedsFilled", { available: 50 })).toContain("50")
  })

  it("covers production navigation keys in Arabic and French", () => {
    for (const key of NAV_KEYS) {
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

  it("covers newly added production keys and parameters in Arabic and French", () => {
    expect(tFr("production.batches.counts.ofPlanned", { count: 1000 })).toContain("1000")
    expect(tAr("production.batches.counts.ofPlanned", { count: 1000 })).toContain("1000")

    expect(tFr("production.batches.counts.remainingToSow", { count: 500 })).toContain("500")
    expect(tAr("production.batches.counts.remainingToSow", { count: 500 })).toContain("500")

    expect(tFr("production.batches.cancelDialog.fillingItem", { date: "2026-10-10", count: 200 })).toContain("2026-10-10")
    expect(tAr("production.batches.cancelDialog.fillingItem", { date: "2026-10-10", count: 200 })).toContain("2026-10-10")

    expect(tFr("production.batches.cancelDialog.sowingItem", { date: "2026-10-10", count: 200 })).toContain("2026-10-10")
    expect(tAr("production.batches.cancelDialog.sowingItem", { date: "2026-10-10", count: 200 })).toContain("2026-10-10")

    expect(tFr("production.batches.sowingDialog.noSeedLotsHint")).toBe(
      "Aucun lot de semences en stock — catégorie « Semences » requise"
    )
    expect(tAr("production.batches.sowingDialog.noSeedLotsHint")).toBe(
      "لا توجد دفعات بذور في المخزون — فئة «بذور» مطلوبة"
    )

    expect(tFr("production.batches.sowingDialog.expiry")).toBe("exp.")
    expect(tAr("production.batches.sowingDialog.expiry")).toBe("الصلاحية")

    expect(tFr("production.runs.sieving.lotRequired")).toBe("Lot requis")
    expect(tAr("production.runs.sieving.lotRequired")).toBe("الدفعة مطلوبة")

    expect(tFr("errors.production.fillingInUse")).toBe(
      "Ce remplissage est déjà utilisé par des semis — annulez d’abord les semis"
    )
    expect(tAr("errors.production.fillingInUse")).toBe(
      "عملية التعبئة هذه مستخدمة بالفعل في عمليات البذر — قم بإلغاء البذر أولاً"
    )

    expect(tFr("errors.production.lastSowing")).toBe(
      "Impossible d’annuler le dernier semis d’un lot en élevage"
    )
    expect(tAr("errors.production.lastSowing")).toBe(
      "لا يمكن إلغاء آخر عملية بذر لدفعة قيد التربية"
    )
  })
})
