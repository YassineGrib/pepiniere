import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import {
  LOSS_CAUSES,
  NURSERY_LOSS_REASONS,
  NURSERY_MOVEMENT_TYPES,
  QUALITY_STATUSES,
} from "@workspace/domain"

import { createTranslator } from "./index.ts"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"
import type { MessageKey } from "./messages/types.ts"

const NAV_KEYS = [
  "nav.quality",
  "nav.nurseryStock",
] as const

const BATCH_QUALITY_STATUSES = [
  "quality_review",
  "ready",
  "closed",
] as const

function getQualityAndNurseryStockErrorKeys(): string[] {
  const keys = new Set<string>([
    "errors.quality.notFound",
    "errors.quality.notDraft",
    "errors.quality.countsMismatch",
    "errors.quality.lossesExceedRejected",
    "errors.quality.batchNotGrowing",
    "errors.quality.splitMismatch",
    "errors.nurseryStock.notFound",
    "errors.nurseryStock.alreadyReversed",
    "errors.nurseryStock.insufficient",
  ])

  const dirUrls = [
    new URL("../../domain/src/quality", import.meta.url),
    new URL("../../db/src/quality", import.meta.url),
    new URL("../../db/src/nursery-stock", import.meta.url),
  ]

  for (const dirUrl of dirUrls) {
    const dirPath = fileURLToPath(dirUrl)
    if (fs.existsSync(dirPath)) {
      const files = fs.readdirSync(dirPath)
      for (const file of files) {
        if (file.endsWith(".ts") && !file.endsWith(".test.ts")) {
          const filePath = path.join(dirPath, file)
          const content = fs.readFileSync(filePath, "utf-8")
          const qualityMatches = content.matchAll(/["'](errors\.quality\.[a-zA-Z0-9_.]+)["']/g)
          for (const match of qualityMatches) {
            if (match[1]) {
              keys.add(match[1])
            }
          }
          const stockMatches = content.matchAll(/["'](errors\.nurseryStock\.[a-zA-Z0-9_.]+)["']/g)
          for (const match of stockMatches) {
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

describe("quality & nursery stock labels, statuses, loss causes, movement types, errors and nav", () => {
  const tAr = createTranslator("ar")
  const tFr = createTranslator("fr")

  it("covers every LOSS_CAUSES value in Arabic and French", () => {
    for (const cause of LOSS_CAUSES) {
      expect(ar.quality.lossCauses[cause]).toBeDefined()
      expect(typeof ar.quality.lossCauses[cause]).toBe("string")
      expect(ar.quality.lossCauses[cause].trim().length).toBeGreaterThan(0)

      expect(fr.quality.lossCauses[cause]).toBeDefined()
      expect(typeof fr.quality.lossCauses[cause]).toBe("string")
      expect(fr.quality.lossCauses[cause].trim().length).toBeGreaterThan(0)

      const key = `quality.lossCauses.${cause}` as MessageKey
      expect(tAr(key)).toBe(ar.quality.lossCauses[cause])
      expect(tFr(key)).toBe(fr.quality.lossCauses[cause])
    }
  })

  it("covers every NURSERY_LOSS_REASONS value in Arabic and French", () => {
    for (const reason of NURSERY_LOSS_REASONS) {
      expect(ar.quality.lossCauses[reason]).toBeDefined()
      expect(typeof ar.quality.lossCauses[reason]).toBe("string")
      expect(ar.quality.lossCauses[reason].trim().length).toBeGreaterThan(0)

      expect(fr.quality.lossCauses[reason]).toBeDefined()
      expect(typeof fr.quality.lossCauses[reason]).toBe("string")
      expect(fr.quality.lossCauses[reason].trim().length).toBeGreaterThan(0)

      const key = `quality.lossCauses.${reason}` as MessageKey
      expect(tAr(key)).toBe(ar.quality.lossCauses[reason])
      expect(tFr(key)).toBe(fr.quality.lossCauses[reason])
    }
  })

  it("covers every NURSERY_MOVEMENT_TYPES value in Arabic and French", () => {
    for (const type of NURSERY_MOVEMENT_TYPES) {
      expect(ar.nurseryStock.types[type]).toBeDefined()
      expect(typeof ar.nurseryStock.types[type]).toBe("string")
      expect(ar.nurseryStock.types[type].trim().length).toBeGreaterThan(0)

      expect(fr.nurseryStock.types[type]).toBeDefined()
      expect(typeof fr.nurseryStock.types[type]).toBe("string")
      expect(fr.nurseryStock.types[type].trim().length).toBeGreaterThan(0)

      const key = `nurseryStock.types.${type}` as MessageKey
      expect(tAr(key)).toBe(ar.nurseryStock.types[type])
      expect(tFr(key)).toBe(fr.nurseryStock.types[type])
    }
  })

  it("covers every QUALITY_STATUSES value in Arabic and French", () => {
    for (const status of QUALITY_STATUSES) {
      expect(ar.quality.statuses[status]).toBeDefined()
      expect(typeof ar.quality.statuses[status]).toBe("string")
      expect(ar.quality.statuses[status].trim().length).toBeGreaterThan(0)

      expect(fr.quality.statuses[status]).toBeDefined()
      expect(typeof fr.quality.statuses[status]).toBe("string")
      expect(fr.quality.statuses[status].trim().length).toBeGreaterThan(0)

      const key = `quality.statuses.${status}` as MessageKey
      expect(tAr(key)).toBe(ar.quality.statuses[status])
      expect(tFr(key)).toBe(fr.quality.statuses[status])
    }
  })

  it("covers batch quality statuses (quality_review, ready, closed) in Arabic and French", () => {
    for (const status of BATCH_QUALITY_STATUSES) {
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

  it("covers errors.batch.notEmpty in Arabic and French", () => {
    expect(ar.errors.batch.notEmpty).toBeDefined()
    expect(typeof ar.errors.batch.notEmpty).toBe("string")
    expect(ar.errors.batch.notEmpty.trim().length).toBeGreaterThan(0)

    expect(fr.errors.batch.notEmpty).toBeDefined()
    expect(typeof fr.errors.batch.notEmpty).toBe("string")
    expect(fr.errors.batch.notEmpty.trim().length).toBeGreaterThan(0)

    expect(tAr("errors.batch.notEmpty")).toBe(ar.errors.batch.notEmpty)
    expect(tFr("errors.batch.notEmpty")).toBe(fr.errors.batch.notEmpty)
  })

  it("covers every errors.quality.* and errors.nurseryStock.* key in Arabic and French derived from domain and db", () => {
    const errorKeys = getQualityAndNurseryStockErrorKeys()
    expect(errorKeys.length).toBeGreaterThan(0)

    for (const key of errorKeys) {
      const translatedAr = tAr(key as MessageKey, { available: 100 })
      expect(translatedAr, `Arabic translation missing for ${key}`).toBeDefined()
      expect(typeof translatedAr).toBe("string")
      expect(translatedAr.trim().length).toBeGreaterThan(0)
      expect(translatedAr).not.toBe(key)

      const translatedFr = tFr(key as MessageKey, { available: 100 })
      expect(translatedFr, `French translation missing for ${key}`).toBeDefined()
      expect(typeof translatedFr).toBe("string")
      expect(translatedFr.trim().length).toBeGreaterThan(0)
      expect(translatedFr).not.toBe(key)
    }
  })

  it("covers navigation keys in Arabic and French", () => {
    for (const key of NAV_KEYS) {
      const translatedAr = tAr(key as MessageKey)
      expect(translatedAr).toBeDefined()
      expect(typeof translatedAr).toBe("string")
      expect(translatedAr.trim().length).toBeGreaterThan(0)
      expect(translatedAr).not.toBe(key)

      const translatedFr = tFr(key as MessageKey)
      expect(translatedFr).toBeDefined()
      expect(typeof translatedFr).toBe("string")
      expect(translatedFr.trim().length).toBeGreaterThan(0)
      expect(translatedFr).not.toBe(key)
    }
  })
})
