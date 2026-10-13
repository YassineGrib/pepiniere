import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import {
  PURCHASE_STATUSES,
  PURCHASE_ACTIONS,
} from "@workspace/domain"

import { createTranslator } from "./index.ts"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"
import type { MessageKey } from "./messages/types.ts"

const NAV_KEYS = [
  "nav.stockPurchases",
  "nav.stockSuppliers",
] as const

function getPurchasingErrorKeys(): string[] {
  const keys = new Set<string>([
    "errors.purchase.notFound",
    "errors.purchase.notDraft",
    "errors.purchase.invalidStatus",
    "errors.purchase.overReceipt",
    "errors.purchase.noItems",
    "errors.purchase.alreadyReceived",
    "errors.purchase.receiptConsumed",
    "errors.purchase.receiptNotFound",
    "errors.purchase.idempotencyMismatch",
    "errors.purchase.numberTaken",
    "errors.purchase.yearLocked",
  ])

  const dirUrls = [
    new URL("../../domain/src/purchasing", import.meta.url),
    new URL("../../db/src/purchasing", import.meta.url),
  ]

  for (const dirUrl of dirUrls) {
    const dirPath = fileURLToPath(dirUrl)
    if (fs.existsSync(dirPath)) {
      const files = fs.readdirSync(dirPath)
      for (const file of files) {
        if (file.endsWith(".ts") && !file.endsWith(".test.ts")) {
          const filePath = path.join(dirPath, file)
          const content = fs.readFileSync(filePath, "utf-8")
          const matches = content.matchAll(/["'](errors\.purchase\.[a-zA-Z0-9_.]+)["']/g)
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

describe("purchasing labels, statuses, actions, errors and nav", () => {
  const tAr = createTranslator("ar")
  const tFr = createTranslator("fr")

  it("covers every PURCHASE_STATUSES value in Arabic and French", () => {
    for (const status of PURCHASE_STATUSES) {
      expect(ar.purchasing.statuses[status]).toBeDefined()
      expect(typeof ar.purchasing.statuses[status]).toBe("string")
      expect(ar.purchasing.statuses[status].trim().length).toBeGreaterThan(0)

      expect(fr.purchasing.statuses[status]).toBeDefined()
      expect(typeof fr.purchasing.statuses[status]).toBe("string")
      expect(fr.purchasing.statuses[status].trim().length).toBeGreaterThan(0)

      const key = `purchasing.statuses.${status}` as MessageKey
      expect(tAr(key)).toBe(ar.purchasing.statuses[status])
      expect(tFr(key)).toBe(fr.purchasing.statuses[status])
    }
  })

  it("covers every PURCHASE_ACTIONS value in Arabic and French", () => {
    for (const action of PURCHASE_ACTIONS) {
      expect(ar.purchasing.actions[action]).toBeDefined()
      expect(typeof ar.purchasing.actions[action]).toBe("string")
      expect(ar.purchasing.actions[action].trim().length).toBeGreaterThan(0)

      expect(fr.purchasing.actions[action]).toBeDefined()
      expect(typeof fr.purchasing.actions[action]).toBe("string")
      expect(fr.purchasing.actions[action].trim().length).toBeGreaterThan(0)

      const key = `purchasing.actions.${action}` as MessageKey
      expect(tAr(key)).toBe(ar.purchasing.actions[action])
      expect(tFr(key)).toBe(fr.purchasing.actions[action])
    }
  })

  it("covers every errors.purchase.* key derived from domain and db sources in Arabic and French", () => {
    const errorKeys = getPurchasingErrorKeys()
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
  })

  it("covers purchasing navigation keys in Arabic and French", () => {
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

  it("covers closedShort badge label in Arabic and French", () => {
    expect(ar.purchasing.closedShort).toBeDefined()
    expect(fr.purchasing.closedShort).toBeDefined()
    expect(tAr("purchasing.closedShort")).toBe(ar.purchasing.closedShort)
    expect(tFr("purchasing.closedShort")).toBe(fr.purchasing.closedShort)
  })

  it("covers overReceipt error interpolation in Arabic and French", () => {
    const remainingText = "1,5 kg"
    expect(tFr("errors.purchase.overReceipt", { remaining: remainingText })).toContain(remainingText)
    expect(tAr("errors.purchase.overReceipt", { remaining: remainingText })).toContain(remainingText)
  })

  it("covers new purchase error keys in Arabic and French", () => {
    const keys = [
      "errors.purchase.idempotencyMismatch",
      "errors.purchase.numberTaken",
      "errors.purchase.yearLocked",
    ] as const

    for (const key of keys) {
      expect(tAr(key)).toBeDefined()
      expect(tFr(key)).toBeDefined()
      expect(tAr(key).trim().length).toBeGreaterThan(0)
      expect(tFr(key).trim().length).toBeGreaterThan(0)
    }
  })
})
