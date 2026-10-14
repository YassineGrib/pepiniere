import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

import {
  ATTENDANCE_STATUSES,
  CONTRACT_STATUSES,
  LABOR_STATUSES,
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

const WAGE_TASKS = [
  "sieving",
  "mixing",
  "filling",
  "sowing",
  "irrigation",
  "treatment",
  "weeding",
  "sorting",
  "misc",
] as const

const NAV_KEYS = [
  "nav.groups.workers",
  "nav.workers",
  "nav.workersAttendance",
  "nav.workersPayroll",
  "nav.workersPayments",
  "nav.workersContracts",
  "nav.workersLabor",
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
    expect(tFr("wages.workerDetail.phonePlaceholder")).toBe("0550 00 00 00")
    expect(tAr("wages.workerDetail.phonePlaceholder")).toBe("0550 00 00 00")
    expect(tFr("wages.contracts.agreedAmountPlaceholder")).toBe("Ex : 45 000")
    expect(tAr("wages.contracts.agreedAmountPlaceholder")).toBe("مثال: 45 000")

    // manual labor dialog placeholders
    expect(tFr("wages.labor.manualDialog.teamQtyPlaceholder")).toBe("Ex : 1 000")
    expect(tAr("wages.labor.manualDialog.teamQtyPlaceholder")).toBe("مثال: 1 000")
    expect(tFr("wages.labor.manualDialog.teamAcceptedPlaceholder")).toBe("Ex : 950")
    expect(tAr("wages.labor.manualDialog.teamAcceptedPlaceholder")).toBe("مثال: 950")
    expect(tFr("wages.labor.manualDialog.teamBonusPlaceholder")).toBe("Ex : 500")
    expect(tAr("wages.labor.manualDialog.teamBonusPlaceholder")).toBe("مثال: 500")
    expect(tFr("wages.labor.manualDialog.workerQtyPlaceholder")).toBe("Ex : 300")
    expect(tAr("wages.labor.manualDialog.workerQtyPlaceholder")).toBe("مثال: 300")
    expect(tFr("wages.labor.manualDialog.workerAcceptedPlaceholder")).toBe("Ex : 290")
    expect(tAr("wages.labor.manualDialog.workerAcceptedPlaceholder")).toBe("مثال: 290")
    expect(tFr("wages.labor.manualDialog.workerBonusPlaceholder")).toBe("Ex : 500")
    expect(tAr("wages.labor.manualDialog.workerBonusPlaceholder")).toBe("مثال: 500")

    // laborSection placeholders & count
    expect(tFr("wages.laborSection.selectedWorkersCount", { count: 3 })).toBe("3 ouvrier(s) sélectionné(s)")
    expect(tAr("wages.laborSection.selectedWorkersCount", { count: 3 })).toBe("3 عمال محددين")
    expect(tFr("wages.laborSection.teamQtyPlaceholder")).toBe("Ex : 1 200")
    expect(tAr("wages.laborSection.teamQtyPlaceholder")).toBe("مثال: 1 200")
    expect(tFr("wages.laborSection.teamAcceptedPlaceholder")).toBe("Ex : 1 000")
    expect(tAr("wages.laborSection.teamAcceptedPlaceholder")).toBe("مثال: 1 000")
    expect(tFr("wages.laborSection.producedPlaceholder")).toBe("Ex : 300")
    expect(tAr("wages.laborSection.producedPlaceholder")).toBe("مثال: 300")
    expect(tFr("wages.laborSection.acceptedPlaceholder")).toBe("Ex : 290")
    expect(tAr("wages.laborSection.acceptedPlaceholder")).toBe("مثال: 290")
    expect(tFr("wages.laborSection.bonusPlaceholder")).toBe("Ex : 500")
    expect(tAr("wages.laborSection.bonusPlaceholder")).toBe("مثال: 500")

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

  it("covers every CONTRACT_STATUSES value in Arabic and French", () => {
    for (const status of CONTRACT_STATUSES) {
      expect(ar.wages.contractStatuses[status]).toBeDefined()
      expect(typeof ar.wages.contractStatuses[status]).toBe("string")
      expect(ar.wages.contractStatuses[status].trim().length).toBeGreaterThan(0)

      expect(fr.wages.contractStatuses[status]).toBeDefined()
      expect(typeof fr.wages.contractStatuses[status]).toBe("string")
      expect(fr.wages.contractStatuses[status].trim().length).toBeGreaterThan(0)

      const key = `wages.contractStatuses.${status}` as MessageKey
      expect(tAr(key)).toBe(ar.wages.contractStatuses[status])
      expect(tFr(key)).toBe(fr.wages.contractStatuses[status])
    }
  })

  it("covers every LABOR_STATUSES value in Arabic and French", () => {
    for (const status of LABOR_STATUSES) {
      expect(ar.wages.laborStatuses[status]).toBeDefined()
      expect(typeof ar.wages.laborStatuses[status]).toBe("string")
      expect(ar.wages.laborStatuses[status].trim().length).toBeGreaterThan(0)

      expect(fr.wages.laborStatuses[status]).toBeDefined()
      expect(typeof fr.wages.laborStatuses[status]).toBe("string")
      expect(fr.wages.laborStatuses[status].trim().length).toBeGreaterThan(0)

      const key = `wages.laborStatuses.${status}` as MessageKey
      expect(tAr(key)).toBe(ar.wages.laborStatuses[status])
      expect(tFr(key)).toBe(fr.wages.laborStatuses[status])
    }
  })

  it("covers every wage task in Arabic and French", () => {
    for (const task of WAGE_TASKS) {
      expect(ar.wages.tasks[task]).toBeDefined()
      expect(typeof ar.wages.tasks[task]).toBe("string")
      expect(ar.wages.tasks[task].trim().length).toBeGreaterThan(0)

      expect(fr.wages.tasks[task]).toBeDefined()
      expect(typeof fr.wages.tasks[task]).toBe("string")
      expect(fr.wages.tasks[task].trim().length).toBeGreaterThan(0)

      const key = `wages.tasks.${task}` as MessageKey
      expect(tAr(key)).toBe(ar.wages.tasks[task])
      expect(tFr(key)).toBe(fr.wages.tasks[task])
    }
  })

  it("covers new wage error keys and laborOnPendingRun in Arabic and French", () => {
    expect(tFr("errors.wages.notContract")).toBe(
      "Cet ouvrier n'est pas sous contrat à la tâche à cette date."
    )
    expect(tAr("errors.wages.notContract")).toBe(
      "هذا العامل ليس لديه عقد عمل بالمهام في هذا التاريخ."
    )

    expect(tFr("errors.wages.notPiece")).toBe(
      "Cet ouvrier n'est pas rémunéré à la tâche à cette date."
    )
    expect(tAr("errors.wages.notPiece")).toBe(
      "هذا العامل لا يتقاضى أجراً على القطعة في هذا التاريخ."
    )

    expect(tFr("errors.wages.contractNotCompleted")).toBe(
      "Le contrat doit être marqué terminé avant d'effectuer le paiement du solde."
    )
    expect(tAr("errors.wages.contractNotCompleted")).toBe(
      "يجب تحديد العقد كمكتمل قبل دفع الرصيد المتبقي."
    )

    expect(tFr("errors.wages.contractClosed")).toBe(
      "Le contrat est fermé et ne peut plus être modifié."
    )
    expect(tAr("errors.wages.contractClosed")).toBe(
      "العقد مغلق ولا يمكن تعديله."
    )

    expect(tFr("errors.wages.contractHasPayments")).toBe(
      "Impossible d'annuler un contrat ayant des paiements ou avances non contrepassés."
    )
    expect(tAr("errors.wages.contractHasPayments")).toBe(
      "لا يمكن إلغاء عقد به مدفوعات أو تسبيقات غير ملغاة."
    )

    expect(tFr("errors.wages.notDraft")).toBe(
      "Seule une ligne en brouillon peut être modifiée ou approuvée."
    )
    expect(tAr("errors.wages.notDraft")).toBe(
      "يمكن فقط تعديل أو اعتماد السجلات في حالة المسودة."
    )

    expect(tFr("errors.wages.noRule", { task: "criblage" })).toBe(
      "Aucune règle de rémunération définie pour la tâche criblage."
    )
    expect(tAr("errors.wages.noRule", { task: "غربلة" })).toBe(
      "لا توجد قاعدة أجور محددة لمهمة غربلة."
    )

    expect(tFr("errors.production.laborOnPendingRun")).toBe(
      "L'enregistrement de la main d'œuvre n'est pas autorisé sur un cycle en attente d'approbation."
    )
    expect(tAr("errors.production.laborOnPendingRun")).toBe(
      "لا يمكن تسجيل العمالة في دورة قيد الاعتماد."
    )
  })

  it("covers wage placeholders and new label keys in Arabic and French", () => {
    const placeholderKeys: MessageKey[] = [
      "wages.workerDetail.phonePlaceholder",
      "wages.contracts.agreedAmountPlaceholder",
      "wages.labor.editDialog.bonusPlaceholder",
      "wages.labor.manualDialog.teamQtyPlaceholder",
      "wages.labor.manualDialog.teamAcceptedPlaceholder",
      "wages.labor.manualDialog.teamBonusPlaceholder",
      "wages.labor.manualDialog.workerQtyPlaceholder",
      "wages.labor.manualDialog.workerAcceptedPlaceholder",
      "wages.labor.manualDialog.workerBonusPlaceholder",
      "wages.laborSection.teamQtyPlaceholder",
      "wages.laborSection.teamAcceptedPlaceholder",
      "wages.laborSection.producedPlaceholder",
      "wages.laborSection.acceptedPlaceholder",
      "wages.laborSection.bonusPlaceholder",
    ]

    for (const key of placeholderKeys) {
      const frVal = tFr(key)
      const arVal = tAr(key)
      expect(frVal).toBeDefined()
      expect(frVal.trim().length).toBeGreaterThan(0)
      expect(arVal).toBeDefined()
      expect(arVal.trim().length).toBeGreaterThan(0)
    }

    const frCount = tFr("wages.laborSection.selectedWorkersCount", { count: 3 })
    const arCount = tAr("wages.laborSection.selectedWorkersCount", { count: 3 })
    expect(frCount).toBeDefined()
    expect(frCount.trim().length).toBeGreaterThan(0)
    expect(frCount).toContain("3")
    expect(arCount).toBeDefined()
    expect(arCount.trim().length).toBeGreaterThan(0)
    expect(arCount).toContain("3")
  })
})

