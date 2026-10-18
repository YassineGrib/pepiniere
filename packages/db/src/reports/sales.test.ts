import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"

import { createTestDb } from "../client.ts"
import { computeMargin } from "../sales/margin.ts"
import { PermissionDeniedError, runAsTenant } from "../tenant.ts"
import { getSalesReport } from "./sales.ts"
import { seedReportScenario } from "./test-fixtures.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-20T10:00:00+01:00"))
})

afterAll(() => {
  vi.useRealTimers()
})

beforeEach(async () => {
  testDb = await createTestDb()
})

afterEach(async () => {
  await testDb.close()
})

describe("Sales report (Task 3c)", () => {
  test("sales and margin by customer", async () => {
    const scenario = await seedReportScenario(testDb)
    const { accountant } = scenario.ctx

    const report = await getSalesReport(testDb.db, accountant, {
      from: "2026-12-01",
      to: "2026-12-31",
    })

    const customerRow = report.byCustomer.rows.find(
      (r) => r.customerId === scenario.customerId
    )
    expect(customerRow).toBeDefined()
    if (!customerRow) throw new Error("customer row missing")

    expect(customerRow.customerName).toBe("Conservation des forêts de Blida")
    expect(customerRow.segment).toBe("administration")
    expect(customerRow.ordered).toBe(4500)
    expect(customerRow.dispatched).toBe(4000)
    expect(customerRow.returned).toBe(100)
    expect(customerRow.netQty).toBe(3900)
    expect(customerRow.revenue).toBe(17_550_000n)
    expect(customerRow.costOfSales).toBe(5_014_800n)
    expect(customerRow.margin).toBe(12_535_200n)
    expect(customerRow.marginBp).toBe(7143)

    // equals computeMargin({ customerId })
    const margin = await runAsTenant(testDb.db, accountant, null, (tx) =>
      computeMargin(tx, accountant, { customerId: scenario.customerId })
    )
    expect(customerRow.revenue).toBe(margin.revenue)
    expect(customerRow.costOfSales).toBe(margin.costOfSales)
    expect(customerRow.margin).toBe(margin.margin)
  })

  test("sales by species and batch", async () => {
    const scenario = await seedReportScenario(testDb)
    const { accountant } = scenario.ctx

    const report = await getSalesReport(testDb.db, accountant, {
      from: "2026-12-01",
      to: "2026-12-31",
    })

    // Pin d'Alep / batch A same figures
    const speciesRow = report.bySpecies.rows.find(
      (r) => r.speciesId === scenario.speciesId
    )
    expect(speciesRow).toBeDefined()
    if (!speciesRow) throw new Error("species row missing")
    expect(speciesRow.speciesNameFr).toBe("Pin d'Alep")
    expect(speciesRow.ordered).toBe(4500)
    expect(speciesRow.dispatched).toBe(4000)
    expect(speciesRow.returned).toBe(100)
    expect(speciesRow.netQty).toBe(3900)
    expect(speciesRow.revenue).toBe(17_550_000n)
    expect(speciesRow.costOfSales).toBe(5_014_800n)
    expect(speciesRow.margin).toBe(12_535_200n)
    expect(speciesRow.marginBp).toBe(7143)

    const batchRow = report.byBatch.rows.find(
      (r) => r.batchId === scenario.batchA.id
    )
    expect(batchRow).toBeDefined()
    if (!batchRow) throw new Error("batch row missing")
    expect(batchRow.batchNumber).toBe("NUR-2026-00001")
    expect(batchRow.ordered).toBe(4500)
    expect(batchRow.dispatched).toBe(4000)
    expect(batchRow.returned).toBe(100)
    expect(batchRow.netQty).toBe(3900)
    expect(batchRow.revenue).toBe(17_550_000n)
    expect(batchRow.costOfSales).toBe(5_014_800n)
    expect(batchRow.margin).toBe(12_535_200n)
    expect(batchRow.marginBp).toBe(7143)
  })

  test("orders to deliver in the period", async () => {
    const scenario = await seedReportScenario(testDb)
    const { accountant } = scenario.ctx

    const report = await getSalesReport(testDb.db, accountant, {
      from: "2026-12-01",
      to: "2026-12-31",
    })

    // CMD-2026-00001 delivered, remaining 0
    const cmd1 = report.orders.rows.find((o) => o.orderId === scenario.orderIds.cmd1)
    expect(cmd1).toBeDefined()
    if (!cmd1) throw new Error("CMD-1 row missing")
    expect(cmd1.status).toBe("delivered")
    expect(cmd1.qty).toBe(4000)
    expect(cmd1.dispatched).toBe(4000)
    expect(cmd1.remaining).toBe(0)

    // CMD-2026-00002 confirmed, qty 500, remaining 500, total 2 250 000n
    const cmd2 = report.orders.rows.find((o) => o.orderId === scenario.orderIds.cmd2)
    expect(cmd2).toBeDefined()
    if (!cmd2) throw new Error("CMD-2 row missing")
    expect(cmd2.status).toBe("confirmed")
    expect(cmd2.qty).toBe(500)
    expect(cmd2.remaining).toBe(500)
    expect(cmd2.total).toBe(2_250_000n)
  })

  test("period follows dispatch and return dates", async () => {
    const scenario = await seedReportScenario(testDb)
    const { accountant } = scenario.ctx

    const report = await getSalesReport(testDb.db, accountant, {
      from: "2026-12-02",
      to: "2026-12-31",
    })

    // 2026-12-02..2026-12-31 -> dispatched 1 500, returned 100, revenue 6 300 000n, cost 1 809 800n (1 938 000 − 128 200), margin 4 490 200n
    expect(report.totals.dispatched).toBe(1500)
    expect(report.totals.returned).toBe(100)
    expect(report.totals.netQty).toBe(1400)
    expect(report.totals.revenue).toBe(6_300_000n)
    expect(report.totals.costOfSales).toBe(1_809_800n)
    expect(report.totals.margin).toBe(4_490_200n)
  })

  test("margin hidden without finance", async () => {
    const scenario = await seedReportScenario(testDb)
    const { sales, viewer, accountant, stockManager, B } = scenario.ctx

    // sales role: revenue present, margin absent, marginVisible false
    const salesReport = await getSalesReport(testDb.db, sales, {
      from: "2026-12-01",
      to: "2026-12-31",
    })
    expect(salesReport.marginVisible).toBe(false)
    expect(salesReport.totals.revenue).toBe(17_550_000n)
    expect("margin" in salesReport.totals).toBe(false)
    expect("costOfSales" in salesReport.totals).toBe(false)
    expect("marginBp" in salesReport.totals).toBe(false)

    const customerRowSales = salesReport.byCustomer.rows[0]
    expect(customerRowSales).toBeDefined()
    if (!customerRowSales) throw new Error("sales customer row missing")
    expect("margin" in customerRowSales).toBe(false)
    expect("costOfSales" in customerRowSales).toBe(false)
    expect("marginBp" in customerRowSales).toBe(false)

    // viewer: same, margin hidden
    const viewerReport = await getSalesReport(testDb.db, viewer, {
      from: "2026-12-01",
      to: "2026-12-31",
    })
    expect(viewerReport.marginVisible).toBe(false)
    expect("margin" in viewerReport.totals).toBe(false)

    // accountant sees them
    const accountantReport = await getSalesReport(testDb.db, accountant, {
      from: "2026-12-01",
      to: "2026-12-31",
    })
    expect(accountantReport.marginVisible).toBe(true)
    expect("margin" in accountantReport.totals).toBe(true)
    expect("costOfSales" in accountantReport.totals).toBe(true)
    expect(accountantReport.totals.margin).toBe(12_535_200n)

    // stock_manager -> PermissionDeniedError reports.view.sales
    await expect(
      getSalesReport(testDb.db, stockManager, {
        from: "2026-12-01",
        to: "2026-12-31",
      })
    ).rejects.toThrow(PermissionDeniedError)

    // tenant B empty
    const reportB = await getSalesReport(testDb.db, B, {
      from: "2026-12-01",
      to: "2026-12-31",
    })
    expect(reportB.byCustomer.rows).toEqual([])
    expect(reportB.bySpecies.rows).toEqual([])
    expect(reportB.byBatch.rows).toEqual([])
    expect(reportB.orders.rows).toEqual([])
    expect(reportB.totals.ordered).toBe(0)
    expect(reportB.totals.dispatched).toBe(0)
    expect(reportB.totals.returned).toBe(0)
    expect(reportB.totals.netQty).toBe(0)
    expect(reportB.totals.revenue).toBe(0n)
  })
})
