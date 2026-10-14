import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import {
  CARE_TASK_STATUSES,
  CARE_STEP_TYPES,
} from "@workspace/domain"

import { createTranslator } from "./index.ts"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"
import type { MessageKey } from "./messages/types.ts"

const NAV_KEYS = [
  "nav.groups.care",
  "nav.careTasks",
  "nav.careRecords",
] as const

function getCareErrorKeys(): string[] {
  const keys = new Set<string>([
    "errors.care.notFound",
    "errors.care.batchNotGrowing",
    "errors.care.taskMismatch",
    "errors.care.taskClosed",
    "errors.care.skipReasonRequired",
    "errors.care.duplicateDay",
    "errors.care.alreadyCancelled",
    "errors.care.taskFuture",
  ])

  const dirUrls = [
    new URL("../../domain/src/care", import.meta.url),
    new URL("../../db/src/care", import.meta.url),
  ]

  for (const dirUrl of dirUrls) {
    const dirPath = fileURLToPath(dirUrl)
    if (fs.existsSync(dirPath)) {
      const files = fs.readdirSync(dirPath)
      for (const file of files) {
        if (file.endsWith(".ts") && !file.endsWith(".test.ts")) {
          const filePath = path.join(dirPath, file)
          const content = fs.readFileSync(filePath, "utf-8")
          const matches = content.matchAll(/["'](errors\.care\.[a-zA-Z0-9_.]+)["']/g)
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

describe("care labels, task statuses, step types, errors and nav", () => {
  const tAr = createTranslator("ar")
  const tFr = createTranslator("fr")

  it("covers every CARE_TASK_STATUSES value in Arabic and French", () => {
    for (const status of CARE_TASK_STATUSES) {
      expect(ar.care.tasks.statuses[status]).toBeDefined()
      expect(typeof ar.care.tasks.statuses[status]).toBe("string")
      expect(ar.care.tasks.statuses[status].trim().length).toBeGreaterThan(0)

      expect(fr.care.tasks.statuses[status]).toBeDefined()
      expect(typeof fr.care.tasks.statuses[status]).toBe("string")
      expect(fr.care.tasks.statuses[status].trim().length).toBeGreaterThan(0)

      const key = `care.tasks.statuses.${status}` as MessageKey
      expect(tAr(key)).toBe(ar.care.tasks.statuses[status])
      expect(tFr(key)).toBe(fr.care.tasks.statuses[status])
    }
  })

  it("covers every CARE_STEP_TYPES value in Arabic and French", () => {
    for (const type of CARE_STEP_TYPES) {
      expect(ar.care.types[type]).toBeDefined()
      expect(typeof ar.care.types[type]).toBe("string")
      expect(ar.care.types[type].trim().length).toBeGreaterThan(0)

      expect(fr.care.types[type]).toBeDefined()
      expect(typeof fr.care.types[type]).toBe("string")
      expect(fr.care.types[type].trim().length).toBeGreaterThan(0)

      const key = `care.types.${type}` as MessageKey
      expect(tAr(key)).toBe(ar.care.types[type])
      expect(tFr(key)).toBe(fr.care.types[type])
    }
  })

  it("covers every errors.care.* key in Arabic and French derived from domain and db", () => {
    const errorKeys = getCareErrorKeys()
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

  it("covers care navigation keys in Arabic and French", () => {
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

  it("covers errors.carePrograms.stepInUse in Arabic and French", () => {
    expect(tAr("errors.carePrograms.stepInUse")).toBe(ar.errors.carePrograms.stepInUse)
    expect(tFr("errors.carePrograms.stepInUse")).toBe(fr.errors.carePrograms.stepInUse)
    expect(tFr("errors.carePrograms.stepInUse")).toBe(
      "Cette étape a déjà des tâches générées — elle ne peut pas être supprimée"
    )
  })

  it("covers new care UI keys in Arabic and French", () => {
    const keys = [
      "care.batchTab.notGrowing",
      "care.recordDialog.tasksLoadError",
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
})
