import { describe, expect, it } from "vitest"
import { createTranslator, type MessageKey } from "./index.ts"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"

// Hard-coded key lists from docs/superpowers/plans/2026-10-18-phase-5c-dashboard-reports.md
// Must not import from packages/domain/src/reports or apps.
const DASHBOARD_ROOT_KEYS = [
  "title",
  "subtitle",
  "viewReports",
] as const

const DASHBOARD_KPI_KEYS = [
  "productionToday",
  "filled",
  "sown",
  "damaged",
  "batches",
  "batchesByStatus",
  "ordersToDeliver",
  "remainingPlants",
  "salesMonth",
  "revenue",
  "vsPreviousMonth",
  "receivables",
  "balance",
  "overdue",
  "overdueInvoices",
  "overdueAmount",
  "costMargin",
  "perHealthy",
  "margin",
  "lastSixMonths",
  "last12Months",
  "noData",
] as const

const REPORT_ROOT_KEYS = [
  "title",
  "subtitle",
  "noAccess",
  "empty",
  "export",
  "exporting",
  "exportFailed",
  "truncated",
] as const

const REPORT_TABS = [
  "production",
  "workers",
  "stock",
  "finance",
] as const

const REPORT_FILTERS = [
  "period",
  "preset",
  "from",
  "to",
  "species",
  "batch",
  "customer",
  "worker",
  "material",
  "supplier",
  "all",
  "reset",
] as const

const REPORT_PRESETS = [
  "this_month",
  "last_month",
  "this_year",
  "last_12_months",
] as const

const REPORT_SECTIONS = [
  "productionBatches",
  "productionDays",
  "productionSpecies",
  "productionLate",
  "productionLosses",
  "workersByWorker",
  "workersByTask",
  "workersWorkerTask",
  "workersByBatch",
  "workersPayroll",
  "workersBalances",
  "stockBalances",
  "stockConsumption",
  "stockMovements",
  "stockPurchases",
  "stockLow",
  "stockExpiring",
  "financeBatchCosts",
  "financeSpeciesCosts",
  "financeOverhead",
  "financeOverheadMonths",
  "financeReceivables",
  "salesCustomers",
  "salesSpecies",
  "salesBatches",
  "salesOrders",
  "agronomyGermination",
  "agronomyCare",
  "agronomyLosses",
  "agronomyReady",
] as const

const REPORT_COLUMNS = [
  "batch",
  "species",
  "status",
  "planned",
  "filledGood",
  "filledDamaged",
  "sown",
  "resown",
  "germinated",
  "germinationRate",
  "healthy",
  "yieldRate",
  "lossRate",
  "readyIn",
  "onHand",
  "reserved",
  "available",
  "expected",
  "expectedDate",
  "lateDays",
  "date",
  "cause",
  "source",
  "qty",
  "worker",
  "task",
  "entries",
  "quantity",
  "amount",
  "bonus",
  "total",
  "topUps",
  "month",
  "gross",
  "net",
  "balanceDue",
  "material",
  "unit",
  "minStock",
  "value",
  "qtyOut",
  "movements",
  "lot",
  "location",
  "type",
  "reference",
  "supplier",
  "purchases",
  "ordered",
  "received",
  "lastOrdered",
  "expiresOn",
  "daysLeft",
  "perSownSachet",
  "perHealthy",
  "final",
  "category",
  "pool",
  "allocated",
  "unallocated",
  "customer",
  "segment",
  "dispatched",
  "returned",
  "netQty",
  "revenue",
  "costOfSales",
  "margin",
  "marginRate",
  "order",
  "orderDate",
  "remaining",
  "credits",
  "balance",
  "overdueCount",
  "done",
  "skipped",
  "late",
  "upcoming",
  "completionRate",
] as const

const AGEING_BUCKETS = [
  "d0_30",
  "d31_60",
  "d61_90",
  "d90_plus",
] as const

const LOSS_SOURCES = [
  "quality",
  "nursery",
  "return",
] as const

const OVERHEAD_STATUSES = [
  "open",
  "allocated",
] as const

const PRINT_BATCH_LABEL_KEYS = [
  "title",
  "copies",
  "sowingDate",
  "sachets",
  "location",
  "expectedReady",
  "print",
] as const

const PRINT_BATCH_COST_KEYS = [
  "title",
  "generatedOn",
  "finalCost",
  "costToDate",
] as const

describe("reports, dashboard, and print i18n messages", () => {
  it("every report key exists in fr and ar", () => {
    // 1. Dashboard root keys
    for (const key of DASHBOARD_ROOT_KEYS) {
      const frVal = fr.dashboard[key]
      const arVal = ar.dashboard[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // 2. Dashboard KPI keys
    for (const key of DASHBOARD_KPI_KEYS) {
      const frVal = fr.dashboard.kpi[key]
      const arVal = ar.dashboard.kpi[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // 3. Report root keys
    for (const key of REPORT_ROOT_KEYS) {
      const frVal = fr.reports[key]
      const arVal = ar.reports[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // 4. Report tabs
    for (const key of REPORT_TABS) {
      const frVal = fr.reports.tabs[key]
      const arVal = ar.reports.tabs[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // 5. Report filters
    for (const key of REPORT_FILTERS) {
      const frVal = fr.reports.filters[key]
      const arVal = ar.reports.filters[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // 6. Report presets
    for (const key of REPORT_PRESETS) {
      const frVal = fr.reports.presets[key]
      const arVal = ar.reports.presets[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // 7. Report sections (30 sections)
    for (const key of REPORT_SECTIONS) {
      const frVal = fr.reports.sections[key]
      const arVal = ar.reports.sections[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // 8. Report columns
    for (const key of REPORT_COLUMNS) {
      const frVal = fr.reports.columns[key]
      const arVal = ar.reports.columns[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // 9. Ageing buckets
    for (const key of AGEING_BUCKETS) {
      const frVal = fr.reports.ageing[key]
      const arVal = ar.reports.ageing[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // 10. Loss sources
    for (const key of LOSS_SOURCES) {
      const frVal = fr.reports.lossSources[key]
      const arVal = ar.reports.lossSources[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // 11. Overhead statuses
    for (const key of OVERHEAD_STATUSES) {
      const frVal = fr.reports.overheadStatus[key]
      const arVal = ar.reports.overheadStatus[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // 12. Print batch label
    for (const key of PRINT_BATCH_LABEL_KEYS) {
      const frVal = fr.print.batchLabel[key]
      const arVal = ar.print.batchLabel[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // 13. Print batch cost
    for (const key of PRINT_BATCH_COST_KEYS) {
      const frVal = fr.print.batchCost[key]
      const arVal = ar.print.batchCost[key]
      expect(typeof frVal).toBe("string")
      expect(frVal.length).toBeGreaterThan(0)
      expect(typeof arVal).toBe("string")
      expect(arVal.length).toBeGreaterThan(0)
      expect(frVal).not.toBe(arVal)
    }

    // 14. Batch print actions/links
    expect(typeof fr.production.batches.printLabel).toBe("string")
    expect(fr.production.batches.printLabel.length).toBeGreaterThan(0)
    expect(typeof ar.production.batches.printLabel).toBe("string")
    expect(ar.production.batches.printLabel.length).toBeGreaterThan(0)
    expect(fr.production.batches.printLabel).not.toBe(ar.production.batches.printLabel)

    expect(typeof fr.costs.batchCost.printSheet).toBe("string")
    expect(fr.costs.batchCost.printSheet.length).toBeGreaterThan(0)
    expect(typeof ar.costs.batchCost.printSheet).toBe("string")
    expect(ar.costs.batchCost.printSheet.length).toBeGreaterThan(0)
    expect(fr.costs.batchCost.printSheet).not.toBe(ar.costs.batchCost.printSheet)

    // 15. Error key
    expect(typeof fr.errors.reports.periodTooLong).toBe("string")
    expect(fr.errors.reports.periodTooLong.length).toBeGreaterThan(0)
    expect(typeof ar.errors.reports.periodTooLong).toBe("string")
    expect(ar.errors.reports.periodTooLong.length).toBeGreaterThan(0)
    expect(fr.errors.reports.periodTooLong).not.toBe(ar.errors.reports.periodTooLong)
    expect(fr.errors.reports.periodTooLong).toBe("La période ne peut pas dépasser {max} jours.")
    expect(ar.errors.reports.periodTooLong).toBe("لا يمكن أن تتجاوز الفترة {max} يومًا.")

    // 16. Placeholder checks ({max} kept in both languages)
    expect(fr.reports.truncated).toContain("{max}")
    expect(ar.reports.truncated).toContain("{max}")
    expect(fr.errors.reports.periodTooLong).toContain("{max}")
    expect(ar.errors.reports.periodTooLong).toContain("{max}")
    expect(fr.print.batchCost.generatedOn).toContain("{date}")
    expect(ar.print.batchCost.generatedOn).toContain("{date}")
  })

  it("createTranslator resolves reports and dashboard message keys with interpolation", () => {
    const tFr = createTranslator("fr")
    const tAr = createTranslator("ar")

    // Dashboard keys
    expect(tFr("dashboard.title")).toBe("Tableau de bord")
    expect(tAr("dashboard.title")).toBe("لوحة التحكم")
    expect(tFr("dashboard.kpi.productionToday")).toBe("Production du jour")
    expect(tAr("dashboard.kpi.productionToday")).toBe("إنتاج اليوم")

    // Tabs
    expect(tFr("reports.tabs.production")).toBe("Production")
    expect(tAr("reports.tabs.production")).toBe("الإنتاج")
    expect(tFr("reports.tabs.finance")).toBe("Financier et agronomique")
    expect(tAr("reports.tabs.finance")).toBe("المالي والزراعي")

    // Interpolation of {max}
    const truncFr = tFr("reports.truncated" as MessageKey, { max: 2000 })
    const truncAr = tAr("reports.truncated" as MessageKey, { max: 2000 })
    expect(truncFr).toBe("Seules les 2000 premières lignes sont affichées ; réduisez la période.")
    expect(truncAr).toBe("يتم عرض أول 2000 سطر فقط؛ يُرجى تقليص الفترة.")

    const errFr = tFr("errors.reports.periodTooLong" as MessageKey, { max: 366 })
    const errAr = tAr("errors.reports.periodTooLong" as MessageKey, { max: 366 })
    expect(errFr).toBe("La période ne peut pas dépasser 366 jours.")
    expect(errAr).toBe("لا يمكن أن تتجاوز الفترة 366 يومًا.")

    // Print keys
    expect(tFr("print.batchLabel.title")).toBe("Étiquette de lot")
    expect(tAr("print.batchLabel.title")).toBe("ملصق الدفعة")

    const dateFr = tFr("print.batchCost.generatedOn" as MessageKey, { date: "2026-10-18" })
    const dateAr = tAr("print.batchCost.generatedOn" as MessageKey, { date: "2026-10-18" })
    expect(dateFr).toBe("Éditée le 2026-10-18")
    expect(dateAr).toBe("حررت بتاريخ 2026-10-18")

    // Action links
    expect(tFr("production.batches.printLabel")).toBe("Imprimer l'étiquette")
    expect(tAr("production.batches.printLabel")).toBe("طباعة الملصق")
    expect(tFr("costs.batchCost.printSheet")).toBe("Imprimer la fiche de coût")
    expect(tAr("costs.batchCost.printSheet")).toBe("طباعة بطاقة التكلفة")
  })
})
