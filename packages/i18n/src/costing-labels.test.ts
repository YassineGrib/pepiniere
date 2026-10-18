import { describe, expect, it } from "vitest"
import { createTranslator } from "./index.ts"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"

const COMPONENTS = [
  "materials",
  "care_materials",
  "labour",
  "care_labour",
  "upstream_labour",
  "overhead",
] as const

const STAGES = [
  "substrate",
  "filling",
  "sowing",
  "care",
  "overhead",
] as const

const CATEGORIES = [
  "water",
  "energy",
  "fuel",
  "equipment",
  "rent",
  "permanent_staff",
  "transport",
  "other",
] as const

const METHODS = [
  "per_sachet",
  "per_batch_days",
] as const

const SOURCES = [
  "manual",
  "payroll",
] as const

const BATCH_KEYS = [
  "title",
  "total",
  "cumulative",
  "perSownSachet",
  "perHealthy",
  "lossEffect",
  "sownSachets",
  "healthy",
  "pendingLabour",
  "final",
  "toDate",
  "noHealthy",
  "careRecords",
  "contracts",
  "overheadMonths",
  "printSheet",
] as const

const EXPENSES_KEYS = [
  "title",
  "add",
  "reverse",
  "reason",
  "month",
  "category",
  "amount",
  "label",
  "notes",
  "source",
  "reversed",
  "importPayroll",
  "empty",
] as const

const OVERHEAD_KEYS = [
  "title",
  "pool",
  "status",
  "open",
  "allocated",
  "method",
  "policyNone",
  "preview",
  "allocate",
  "reopen",
  "reopenReason",
  "weight",
  "share",
  "amount",
  "lines",
] as const

const ERROR_COSTS_KEYS = [
  "notFound",
  "monthAllocated",
  "monthNotAllocated",
  "futureMonth",
  "overheadDisabled",
  "nothingToAllocate",
  "noActiveBatches",
  "alreadyReversed",
  "cannotReverseReversal",
  "noPayroll",
  "payrollAlreadyImported",
] as const

describe("costing i18n messages", () => {
  it("every costing key exists in fr and ar", () => {
    // Navigation and tab keys
    expect(fr.nav.groups.costs).toBe("Coûts")
    expect(ar.nav.groups.costs).toBe("التكاليف")
    expect(fr.nav.costsExpenses).toBe("Charges et frais")
    expect(ar.nav.costsExpenses).toBe("المصاريف والأعباء")
    expect(fr.production.batches.tabs.costs).toBe("Coûts")
    expect(ar.production.batches.tabs.costs).toBe("التكاليف")

    // Field error for month
    expect(typeof fr.errors.field.month).toBe("string")
    expect(fr.errors.field.month.length).toBeGreaterThan(0)
    expect(typeof ar.errors.field.month).toBe("string")
    expect(ar.errors.field.month.length).toBeGreaterThan(0)
    expect(fr.errors.field.month).not.toBe(ar.errors.field.month)

    // Cost components
    for (const key of COMPONENTS) {
      const frVal = fr.costs.components[key]
      const arVal = ar.costs.components[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // Cost stages
    for (const key of STAGES) {
      const frVal = fr.costs.stages[key]
      const arVal = ar.costs.stages[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // Expense categories
    for (const key of CATEGORIES) {
      const frVal = fr.costs.categories[key]
      const arVal = ar.costs.categories[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // Allocation methods
    for (const key of METHODS) {
      const frVal = fr.costs.methods[key]
      const arVal = ar.costs.methods[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // Sources
    for (const key of SOURCES) {
      const frVal = fr.costs.sources[key]
      const arVal = ar.costs.sources[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // Batch cost keys
    for (const key of BATCH_KEYS) {
      const frVal = fr.costs.batch[key]
      const arVal = ar.costs.batch[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // Expenses keys
    for (const key of EXPENSES_KEYS) {
      const frVal = fr.costs.expenses[key]
      const arVal = ar.costs.expenses[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // Overhead keys
    for (const key of OVERHEAD_KEYS) {
      const frVal = fr.costs.overhead[key]
      const arVal = ar.costs.overhead[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // Error keys (errors.costs.*)
    for (const key of ERROR_COSTS_KEYS) {
      const frVal = fr.errors.costs[key]
      const arVal = ar.errors.costs[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }
  })

  it("createTranslator resolves costing message keys", () => {
    const tFr = createTranslator("fr")
    const tAr = createTranslator("ar")

    expect(tFr("costs.components.materials")).toBe("Matières")
    expect(tAr("costs.components.materials")).toBe("المواد الأولية")

    expect(tFr("costs.stages.substrate")).toBe("Substrat")
    expect(tAr("costs.stages.substrate")).toBe("الركيزة")

    expect(tFr("costs.categories.water")).toBe("Eau")
    expect(tAr("costs.categories.water")).toBe("الماء")

    expect(tFr("costs.methods.per_sachet")).toBe("Par sachet semé")
    expect(tAr("costs.methods.per_sachet")).toBe("لكل ساشي مبذور")

    expect(tFr("errors.costs.monthAllocated")).toBe("Ce mois est déjà réparti et verrouillé.")
    expect(tAr("errors.costs.monthAllocated")).toBe("تم توزيع تكاليف هذا الشهر وهو مجمّد.")
  })
})
