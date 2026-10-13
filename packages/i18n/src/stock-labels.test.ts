import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import {
  STOCK_MOVEMENT_KINDS,
  SCRAP_REASONS,
} from "@workspace/domain"

import { createTranslator } from "./index.ts"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"
import type { MessageKey } from "./messages/types.ts"

const MOVEMENT_TYPES = [
  "opening",
  "receipt",
  "issue",
  "transfer_out",
  "transfer_in",
  "adjustment",
  "scrap",
  "reversal",
] as const

const NAV_KEYS = [
  "nav.groups.stock",
  "nav.stockBalances",
  "nav.stockLots",
  "nav.stockMovements",
  "nav.stockCounts",
] as const

function getStockErrorKeys(): string[] {
  const keys = new Set<string>([
    "errors.stock.insufficient",
    "errors.stock.unitMismatch",
    "errors.stock.lotRequired",
    "errors.stock.expiryRequired",
    "errors.stock.lotMismatch",
    "errors.stock.sameLocation",
    "errors.stock.alreadyReversed",
    "errors.stock.notFound",
    "errors.stock.costRequired",
    "errors.stock.countNotDraft",
    "errors.stock.countNotFound",
    "errors.stock.lotCodeTaken",
    "errors.stock.lotCodeNotAllowed",
    "errors.stock.reverseFromSource",
  ])

  const dirUrls = [
    new URL("../../domain/src/stock", import.meta.url),
    new URL("../../db/src/stock", import.meta.url),
  ]

  for (const dirUrl of dirUrls) {
    const dirPath = fileURLToPath(dirUrl)
    if (fs.existsSync(dirPath)) {
      const files = fs.readdirSync(dirPath)
      for (const file of files) {
        if (file.endsWith(".ts") && !file.endsWith(".test.ts")) {
          const filePath = path.join(dirPath, file)
          const content = fs.readFileSync(filePath, "utf-8")
          const matches = content.matchAll(/["'](errors\.stock\.[a-zA-Z0-9_.]+)["']/g)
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

describe("stock labels, movement types, kinds, scrap reasons, errors and nav", () => {
  const tAr = createTranslator("ar")
  const tFr = createTranslator("fr")

  it("covers every STOCK_MOVEMENT_KINDS value in Arabic and French", () => {
    for (const kind of STOCK_MOVEMENT_KINDS) {
      expect(ar.stock.kinds[kind]).toBeDefined()
      expect(typeof ar.stock.kinds[kind]).toBe("string")
      expect(ar.stock.kinds[kind].trim().length).toBeGreaterThan(0)

      expect(fr.stock.kinds[kind]).toBeDefined()
      expect(typeof fr.stock.kinds[kind]).toBe("string")
      expect(fr.stock.kinds[kind].trim().length).toBeGreaterThan(0)

      const key = `stock.kinds.${kind}` as MessageKey
      expect(tAr(key)).toBe(ar.stock.kinds[kind])
      expect(tFr(key)).toBe(fr.stock.kinds[kind])
    }
  })

  it("covers every movement type in Arabic and French", () => {
    for (const type of MOVEMENT_TYPES) {
      expect(ar.stock.types[type]).toBeDefined()
      expect(typeof ar.stock.types[type]).toBe("string")
      expect(ar.stock.types[type].trim().length).toBeGreaterThan(0)

      expect(fr.stock.types[type]).toBeDefined()
      expect(typeof fr.stock.types[type]).toBe("string")
      expect(fr.stock.types[type].trim().length).toBeGreaterThan(0)

      const key = `stock.types.${type}` as MessageKey
      expect(tAr(key)).toBe(ar.stock.types[type])
      expect(tFr(key)).toBe(fr.stock.types[type])
    }
  })

  it("covers every SCRAP_REASONS value in Arabic and French", () => {
    for (const reason of SCRAP_REASONS) {
      expect(ar.stock.scrapReasons[reason]).toBeDefined()
      expect(typeof ar.stock.scrapReasons[reason]).toBe("string")
      expect(ar.stock.scrapReasons[reason].trim().length).toBeGreaterThan(0)

      expect(fr.stock.scrapReasons[reason]).toBeDefined()
      expect(typeof fr.stock.scrapReasons[reason]).toBe("string")
      expect(fr.stock.scrapReasons[reason].trim().length).toBeGreaterThan(0)

      const key = `stock.scrapReasons.${reason}` as MessageKey
      expect(tAr(key)).toBe(ar.stock.scrapReasons[reason])
      expect(tFr(key)).toBe(fr.stock.scrapReasons[reason])
    }
  })

  it("covers every errors.stock.* key in Arabic and French", () => {
    const errorKeys = getStockErrorKeys()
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

  it("covers stock navigation keys in Arabic and French", () => {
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

  it("covers every stock count status in Arabic and French", () => {
    const statuses = ["draft", "posted", "cancelled"] as const
    for (const status of statuses) {
      expect(ar.stock.counts.status[status]).toBeDefined()
      expect(typeof ar.stock.counts.status[status]).toBe("string")
      expect(ar.stock.counts.status[status].trim().length).toBeGreaterThan(0)

      expect(fr.stock.counts.status[status]).toBeDefined()
      expect(typeof fr.stock.counts.status[status]).toBe("string")
      expect(fr.stock.counts.status[status].trim().length).toBeGreaterThan(0)

      const key = `stock.counts.status.${status}` as MessageKey
      expect(tAr(key)).toBe(ar.stock.counts.status[status])
      expect(tFr(key)).toBe(fr.stock.counts.status[status])
    }
  })

  it("covers stock.counts keys in Arabic and French", () => {
    const keys = [
      "stock.counts.title",
      "stock.counts.subtitle",
      "stock.counts.editorTitle",
      "stock.counts.startCount",
      "stock.counts.allLocations",
      "stock.counts.post",
      "stock.counts.cancel",
      "stock.counts.addLine",
    ] as const

    for (const key of keys) {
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

  it("covers new stock review strings in Arabic and French", () => {
    expect(ar.errors.stock.lotCodeNotAllowed).toBeDefined()
    expect(fr.errors.stock.lotCodeNotAllowed).toBeDefined()
    expect(tAr("errors.stock.lotCodeNotAllowed")).toBe(ar.errors.stock.lotCodeNotAllowed)
    expect(tFr("errors.stock.lotCodeNotAllowed")).toBe(fr.errors.stock.lotCodeNotAllowed)

    expect(ar.stock.reverseDialog.titleGroup).toBeDefined()
    expect(fr.stock.reverseDialog.titleGroup).toBeDefined()
    expect(tAr("stock.reverseDialog.titleGroup", { count: 3 })).toContain("3")
    expect(tFr("stock.reverseDialog.titleGroup", { count: 3 })).toContain("3")

    expect(ar.stock.sheet.unitPriceWithUnit).toBeDefined()
    expect(fr.stock.sheet.unitPriceWithUnit).toBeDefined()
    expect(tAr("stock.sheet.unitPriceWithUnit", { unit: "كغ" })).toContain("كغ")
    expect(tFr("stock.sheet.unitPriceWithUnit", { unit: "kg" })).toContain("kg")

    expect(ar.stock.actions.retry).toBeDefined()
    expect(fr.stock.actions.retry).toBeDefined()
    expect(tAr("stock.actions.retry")).toBe(ar.stock.actions.retry)
    expect(tFr("stock.actions.retry")).toBe(fr.stock.actions.retry)

    expect(ar.stock.movements.loadMoreError).toBeDefined()
    expect(fr.stock.movements.loadMoreError).toBeDefined()
    expect(tAr("stock.movements.loadMoreError")).toBe(ar.stock.movements.loadMoreError)
    expect(tFr("stock.movements.loadMoreError")).toBe(fr.stock.movements.loadMoreError)
  })

  it("covers dashboard.stockAlerts.* keys in Arabic and French", () => {
    const alertKeys = [
      "dashboard.stockAlerts.lowStockTitle",
      "dashboard.stockAlerts.expiringLotsTitle",
      "dashboard.stockAlerts.viewBalances",
      "dashboard.stockAlerts.emptyLowStock",
      "dashboard.stockAlerts.emptyExpiring",
      "dashboard.stockAlerts.inDays",
      "dashboard.stockAlerts.expiredDays",
      "dashboard.stockAlerts.today",
      "dashboard.stockAlerts.retry",
    ] as const

    for (const key of alertKeys) {
      const arVal = tAr(key as MessageKey)
      expect(arVal).toBeDefined()
      expect(typeof arVal).toBe("string")
      expect(arVal.trim().length).toBeGreaterThan(0)

      const frVal = tFr(key as MessageKey)
      expect(frVal).toBeDefined()
      expect(typeof frVal).toBe("string")
      expect(frVal.trim().length).toBeGreaterThan(0)
    }

    expect(tFr("dashboard.stockAlerts.inDays", { days: 5 })).toContain("5")
    expect(tFr("dashboard.stockAlerts.expiredDays", { days: 3 })).toContain("3")
    expect(tAr("dashboard.stockAlerts.inDays", { days: 5 })).toContain("5")
    expect(tAr("dashboard.stockAlerts.expiredDays", { days: 3 })).toContain("3")
  })

  it("covers movements source linking labels and reverseFromSource error in Arabic and French", () => {
    expect(ar.errors.stock.reverseFromSource).toBeDefined()
    expect(fr.errors.stock.reverseFromSource).toBeDefined()
    expect(tAr("errors.stock.reverseFromSource")).toBe(ar.errors.stock.reverseFromSource)
    expect(tFr("errors.stock.reverseFromSource")).toBe(fr.errors.stock.reverseFromSource)

    expect(ar.stock.movements.viewPurchase).toBeDefined()
    expect(fr.stock.movements.viewPurchase).toBeDefined()
    expect(tAr("stock.movements.viewPurchase")).toBe(ar.stock.movements.viewPurchase)
    expect(tFr("stock.movements.viewPurchase")).toBe(fr.stock.movements.viewPurchase)

    expect(ar.stock.movements.viewCount).toBeDefined()
    expect(fr.stock.movements.viewCount).toBeDefined()
    expect(tAr("stock.movements.viewCount")).toBe(ar.stock.movements.viewCount)
    expect(tFr("stock.movements.viewCount")).toBe(fr.stock.movements.viewCount)

    expect(ar.stock.movements.linkedToPurchaseReceipt).toBeDefined()
    expect(fr.stock.movements.linkedToPurchaseReceipt).toBeDefined()
    expect(tAr("stock.movements.linkedToPurchaseReceipt")).toBe(ar.stock.movements.linkedToPurchaseReceipt)
    expect(tFr("stock.movements.linkedToPurchaseReceipt")).toBe(fr.stock.movements.linkedToPurchaseReceipt)
  })
})
