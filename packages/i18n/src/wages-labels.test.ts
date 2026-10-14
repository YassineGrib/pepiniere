import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import {
  ATTENDANCE_STATUSES,
  PAY_TYPES,
  PAYMENT_KINDS,
  PAYMENT_METHODS,
  PAYMENT_TARGETS,
} from "@workspace/domain"

import { createTranslator } from "./index.ts"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"
import type { MessageKey } from "./messages/types.ts"

const PAYROLL_STATUSES = ["closed", "reopened", "open"] as const

const NAV_KEYS = [
  "nav.groups.workers",
  "nav.workers",
  "nav.workersAttendance",
  "nav.workersPayroll",
  "nav.workersPayments",
] as const

function getWagesErrorKeys(): string[] {
  const keys = new Set<string>([
    "errors.wages.notFound",
    "errors.wages.notMonthly",
    "errors.wages.monthClosed",
    "errors.wages.monthNotClosed",
    "errors.wages.alreadyReversed",
    "errors.wages.inactiveEmployee",
    "errors.wages.termsOverlap",
    "errors.wages.overpayment",
    "errors.wages.termsLocked",
  ])

  const dirUrls = [
    new URL("../../domain/src/wages", import.meta.url),
    new URL("../../db/src/wages", import.meta.url),
  ]

  for (const dirUrl of dirUrls) {
    const dirPath = fileURLToPath(dirUrl)
    if (fs.existsSync(dirPath)) {
      const files = fs.readdirSync(dirPath)
      for (const file of files) {
        if (file.endsWith(".ts") && !file.endsWith(".test.ts")) {
          const filePath = path.join(dirPath, file)
          const content = fs.readFileSync(filePath, "utf-8")
          const matches = content.matchAll(/["'](errors\.wages\.[a-zA-Z0-9_.]+)["']/g)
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

describe("wages labels, pay types, attendance statuses, payment kinds/methods/targets, payroll statuses, errors and nav", () => {
  const tAr = createTranslator("ar")
  const tFr = createTranslator("fr")

  it("covers every PAY_TYPES value in Arabic and French", () => {
    for (const type of PAY_TYPES) {
      expect(ar.wages.payTypes[type]).toBeDefined()
      expect(typeof ar.wages.payTypes[type]).toBe("string")
      expect(ar.wages.payTypes[type].trim().length).toBeGreaterThan(0)

      expect(fr.wages.payTypes[type]).toBeDefined()
      expect(typeof fr.wages.payTypes[type]).toBe("string")
      expect(fr.wages.payTypes[type].trim().length).toBeGreaterThan(0)

      const key = `wages.payTypes.${type}` as MessageKey
      expect(tAr(key)).toBe(ar.wages.payTypes[type])
      expect(tFr(key)).toBe(fr.wages.payTypes[type])
    }
  })

  it("covers every ATTENDANCE_STATUSES value in Arabic and French", () => {
    for (const status of ATTENDANCE_STATUSES) {
      expect(ar.wages.attendanceStatuses[status]).toBeDefined()
      expect(typeof ar.wages.attendanceStatuses[status]).toBe("string")
      expect(ar.wages.attendanceStatuses[status].trim().length).toBeGreaterThan(0)

      expect(fr.wages.attendanceStatuses[status]).toBeDefined()
      expect(typeof fr.wages.attendanceStatuses[status]).toBe("string")
      expect(fr.wages.attendanceStatuses[status].trim().length).toBeGreaterThan(0)

      const key = `wages.attendanceStatuses.${status}` as MessageKey
      expect(tAr(key)).toBe(ar.wages.attendanceStatuses[status])
      expect(tFr(key)).toBe(fr.wages.attendanceStatuses[status])
    }
  })

  it("covers every PAYMENT_KINDS value in Arabic and French", () => {
    for (const kind of PAYMENT_KINDS) {
      expect(ar.wages.paymentKinds[kind]).toBeDefined()
      expect(typeof ar.wages.paymentKinds[kind]).toBe("string")
      expect(ar.wages.paymentKinds[kind].trim().length).toBeGreaterThan(0)

      expect(fr.wages.paymentKinds[kind]).toBeDefined()
      expect(typeof fr.wages.paymentKinds[kind]).toBe("string")
      expect(fr.wages.paymentKinds[kind].trim().length).toBeGreaterThan(0)

      const key = `wages.paymentKinds.${kind}` as MessageKey
      expect(tAr(key)).toBe(ar.wages.paymentKinds[kind])
      expect(tFr(key)).toBe(fr.wages.paymentKinds[kind])
    }
  })

  it("covers every PAYMENT_METHODS value in Arabic and French", () => {
    for (const method of PAYMENT_METHODS) {
      expect(ar.wages.paymentMethods[method]).toBeDefined()
      expect(typeof ar.wages.paymentMethods[method]).toBe("string")
      expect(ar.wages.paymentMethods[method].trim().length).toBeGreaterThan(0)

      expect(fr.wages.paymentMethods[method]).toBeDefined()
      expect(typeof fr.wages.paymentMethods[method]).toBe("string")
      expect(fr.wages.paymentMethods[method].trim().length).toBeGreaterThan(0)

      const key = `wages.paymentMethods.${method}` as MessageKey
      expect(tAr(key)).toBe(ar.wages.paymentMethods[method])
      expect(tFr(key)).toBe(fr.wages.paymentMethods[method])
    }
  })

  it("covers every PAYMENT_TARGETS value in Arabic and French", () => {
    for (const target of PAYMENT_TARGETS) {
      expect(ar.wages.paymentTargets[target]).toBeDefined()
      expect(typeof ar.wages.paymentTargets[target]).toBe("string")
      expect(ar.wages.paymentTargets[target].trim().length).toBeGreaterThan(0)

      expect(fr.wages.paymentTargets[target]).toBeDefined()
      expect(typeof fr.wages.paymentTargets[target]).toBe("string")
      expect(fr.wages.paymentTargets[target].trim().length).toBeGreaterThan(0)

      const key = `wages.paymentTargets.${target}` as MessageKey
      expect(tAr(key)).toBe(ar.wages.paymentTargets[target])
      expect(tFr(key)).toBe(fr.wages.paymentTargets[target])
    }
  })

  it("covers every payroll status in Arabic and French", () => {
    for (const status of PAYROLL_STATUSES) {
      expect(ar.wages.payrollStatuses[status]).toBeDefined()
      expect(typeof ar.wages.payrollStatuses[status]).toBe("string")
      expect(ar.wages.payrollStatuses[status].trim().length).toBeGreaterThan(0)

      expect(fr.wages.payrollStatuses[status]).toBeDefined()
      expect(typeof fr.wages.payrollStatuses[status]).toBe("string")
      expect(fr.wages.payrollStatuses[status].trim().length).toBeGreaterThan(0)

      const key = `wages.payrollStatuses.${status}` as MessageKey
      expect(tAr(key)).toBe(ar.wages.payrollStatuses[status])
      expect(tFr(key)).toBe(fr.wages.payrollStatuses[status])
    }
  })

  it("covers every errors.wages.* key in Arabic and French", () => {
    const errorKeys = getWagesErrorKeys()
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

  it("covers wages navigation keys in Arabic and French", () => {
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

  it("covers wages policy daily_rate_divisor options in Arabic and French", () => {
    const divisorOptions = ["fixed_30", "calendar_days"] as const
    for (const opt of divisorOptions) {
      const key = `settings.policies.wages.daily_rate_divisor.options.${opt}` as MessageKey
      const arVal = tAr(key)
      expect(arVal).toBeDefined()
      expect(typeof arVal).toBe("string")
      expect(arVal.trim().length).toBeGreaterThan(0)

      const frVal = tFr(key)
      expect(frVal).toBeDefined()
      expect(typeof frVal).toBe("string")
      expect(frVal.trim().length).toBeGreaterThan(0)
    }
  })

  it("covers payroll closed success message, placeholders, payment statuses, and overpayment formatting", () => {
    // payroll closed message
    expect(tFr("wages.payroll.closed")).toBe("Mois clôturé avec succès.")
    expect(tAr("wages.payroll.closed")).toBe("تم إقفال الشهر بنجاح.")

    // placeholders
    expect(tFr("wages.payments.amountPlaceholder")).toBe("Ex : 5 000")
    expect(tAr("wages.payments.amountPlaceholder")).toBe("مثال: 5 000")
    expect(tFr("wages.termsDialog.salaryPlaceholder")).toBe("Ex : 35 000")
    expect(tAr("wages.termsDialog.salaryPlaceholder")).toBe("مثال: 35 000")

    // payment statuses
    const paymentStatuses = ["valid", "reversed", "reversal"] as const
    for (const status of paymentStatuses) {
      const key = `wages.payments.statuses.${status}` as MessageKey
      expect(tAr(key)).toBeDefined()
      expect(tAr(key).trim().length).toBeGreaterThan(0)
      expect(tFr(key)).toBeDefined()
      expect(tFr(key).trim().length).toBeGreaterThan(0)
    }
    expect(tFr("wages.payments.statuses.valid")).toBe("Valide")
    expect(tFr("wages.payments.statuses.reversed")).toBe("Contrepassé")
    expect(tFr("wages.payments.statuses.reversal")).toBe("Contrepassation")

    // overpayment and termsLocked errors
    expect(tFr("errors.wages.overpayment", { remaining: "5 000 DA" })).toBe(
      "Montant supérieur au reste à payer (5 000 DA)"
    )
    expect(tAr("errors.wages.overpayment", { remaining: "5 000 دج" })).toBe(
      "المبلغ أكبر من المتبقي للدفع (5 000 دج)"
    )
    expect(tFr("errors.wages.termsLocked")).toBe(
      "Ces conditions changent un mois qui a déjà des pointages, avances ou une clôture — choisissez le 1er d’un mois sans activité"
    )
    expect(tAr("errors.wages.termsLocked")).toBe(
      "تعدل هذه الشروط شهراً يحتوي بالفعل على تسجيلات حضور أو تسبيقات أو إقفال — اختر اليوم الأول من شهر دون نشاط"
    )
  })
})
