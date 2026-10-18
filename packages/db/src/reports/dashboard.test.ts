import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"

import { createTestDb } from "../client.ts"
import { getDashboard } from "./dashboard.ts"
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
  vi.setSystemTime(new Date("2026-12-20T10:00:00+01:00"))
  testDb = await createTestDb()
})

afterEach(async () => {
  await testDb.close()
})

describe("Dashboard read model (Task 3d)", () => {
  test("owner sees every section", async () => {
    const scenario = await seedReportScenario(testDb)
    const data = await getDashboard(testDb.db, scenario.ctx.A)

    expect(data.today).toBe("2026-12-20")

    // productionToday 0 / 0 / 0; batches 0
    expect(data.productionToday).toEqual({
      filledGood: 0,
      filledDamaged: 0,
      sown: 0,
      batches: 0,
    })

    // batchesByStatus ready 1, growing 1
    expect(data.batchesByStatus).toEqual({
      in_production: 0,
      growing: 1,
      quality_review: 0,
      ready: 1,
    })

    // ordersToDeliver count 1, remaining 500 (CMD-2026-00002)
    expect(data.ordersToDeliver).toBeDefined()
    expect(data.ordersToDeliver?.count).toBe(1)
    expect(data.ordersToDeliver?.remainingQty).toBe(500)
    expect(data.ordersToDeliver?.oldest).toHaveLength(1)
    expect(data.ordersToDeliver?.oldest[0]).toEqual({
      orderId: scenario.orderIds.cmd2,
      number: "CMD-2026-00002",
      customerName: "Conservation des forêts de Blida",
      orderDate: "2026-12-15",
      remaining: 500,
    })

    // salesMonth 2026-12 dispatched 4 000, returned 100, revenue 17 550 000n, previous 0n, six months ending 2026-12
    expect(data.salesMonth).toBeDefined()
    expect(data.salesMonth?.month).toBe("2026-12")
    expect(data.salesMonth?.dispatchedQty).toBe(4000)
    expect(data.salesMonth?.returnedQty).toBe(100)
    expect(data.salesMonth?.revenue).toBe(17_550_000n)
    expect(data.salesMonth?.previousRevenue).toBe(0n)
    expect(data.salesMonth?.lastSixMonths).toEqual([
      { month: "2026-07", revenue: 0n },
      { month: "2026-08", revenue: 0n },
      { month: "2026-09", revenue: 0n },
      { month: "2026-10", revenue: 0n },
      { month: "2026-11", revenue: 0n },
      { month: "2026-12", revenue: 17_550_000n },
    ])

    // receivables balance 4 912 500n, openInvoices 1, overdueCount 1, overdueAmount 5 362 500n
    expect(data.receivables).toEqual({
      balance: 4_912_500n,
      openInvoices: 1,
      overdueCount: 1,
      overdueAmount: 5_362_500n,
    })

    // costMargin Pin d'Alep perHealthy 1 282n, revenue 17 550 000n, margin 12 535 200n
    expect(data.costMargin).toBeDefined()
    expect(data.costMargin?.species).toHaveLength(1)
    expect(data.costMargin?.species[0]).toEqual({
      speciesId: scenario.speciesId,
      speciesNameAr: "صنوبر حلبي",
      speciesNameFr: "Pin d'Alep",
      perHealthy: 1282n,
      revenue: 17_550_000n,
      margin: 12_535_200n,
    })
  })

  test("today's production follows the Algeria date", async () => {
    const scenario = await seedReportScenario(testDb)

    // time 2026-10-06T09:00:00+01:00 → sown 6 000, filled 0
    vi.setSystemTime(new Date("2026-10-06T09:00:00+01:00"))
    const data1 = await getDashboard(testDb.db, scenario.ctx.A)
    expect(data1.today).toBe("2026-10-06")
    expect(data1.productionToday?.sown).toBe(6000)
    expect(data1.productionToday?.filledGood).toBe(0)
    expect(data1.productionToday?.batches).toBe(1)

    // time 2026-11-15 → filled 4 000
    vi.setSystemTime(new Date("2026-11-15T12:00:00+01:00"))
    const data2 = await getDashboard(testDb.db, scenario.ctx.A)
    expect(data2.today).toBe("2026-11-15")
    expect(data2.productionToday?.filledGood).toBe(4000)
    expect(data2.productionToday?.sown).toBe(0)
    expect(data2.productionToday?.batches).toBe(1)

    // time 2026-10-05T23:30:00Z (00:30 in Algiers on 10-06) → sown 6 000
    vi.setSystemTime(new Date("2026-10-05T23:30:00Z"))
    const data3 = await getDashboard(testDb.db, scenario.ctx.A)
    expect(data3.today).toBe("2026-10-06")
    expect(data3.productionToday?.sown).toBe(6000)
    expect(data3.productionToday?.filledGood).toBe(0)
    expect(data3.productionToday?.batches).toBe(1)
  })

  test("sections follow permissions", async () => {
    const scenario = await seedReportScenario(testDb)

    // sales: only ordersToDeliver, salesMonth
    const salesData = await getDashboard(testDb.db, scenario.ctx.sales)
    expect(salesData.today).toBe("2026-12-20")
    expect("ordersToDeliver" in salesData).toBe(true)
    expect("salesMonth" in salesData).toBe(true)
    expect("productionToday" in salesData).toBe(false)
    expect("batchesByStatus" in salesData).toBe(false)
    expect("receivables" in salesData).toBe(false)
    expect("costMargin" in salesData).toBe(false)

    // viewer: productionToday, batchesByStatus, ordersToDeliver, salesMonth
    const viewerData = await getDashboard(testDb.db, scenario.ctx.viewer)
    expect("productionToday" in viewerData).toBe(true)
    expect("batchesByStatus" in viewerData).toBe(true)
    expect("ordersToDeliver" in viewerData).toBe(true)
    expect("salesMonth" in viewerData).toBe(true)
    expect("receivables" in viewerData).toBe(false)
    expect("costMargin" in viewerData).toBe(false)

    // accountant (reports.view.production, .sales, .finance): all six
    const accountantData = await getDashboard(testDb.db, scenario.ctx.accountant)
    expect("productionToday" in accountantData).toBe(true)
    expect("batchesByStatus" in accountantData).toBe(true)
    expect("ordersToDeliver" in accountantData).toBe(true)
    expect("salesMonth" in accountantData).toBe(true)
    expect("receivables" in accountantData).toBe(true)
    expect("costMargin" in accountantData).toBe(true)

    // stock_manager: none (Object.keys = ["today"])
    const stockManagerData = await getDashboard(testDb.db, scenario.ctx.stockManager)
    expect(Object.keys(stockManagerData)).toEqual(["today"])

    // agronomist (batch.create): productionToday only
    const agronomistData = await getDashboard(testDb.db, scenario.ctx.agronomist)
    expect("productionToday" in agronomistData).toBe(true)
    expect("batchesByStatus" in agronomistData).toBe(false)
    expect("ordersToDeliver" in agronomistData).toBe(false)
    expect("salesMonth" in agronomistData).toBe(false)
    expect("receivables" in agronomistData).toBe(false)
    expect("costMargin" in agronomistData).toBe(false)
  })

  test("tenant B dashboard is empty", async () => {
    const scenario = await seedReportScenario(testDb)
    const data = await getDashboard(testDb.db, scenario.ctx.B)

    expect(data.today).toBe("2026-12-20")
    expect(data.productionToday).toEqual({
      filledGood: 0,
      filledDamaged: 0,
      sown: 0,
      batches: 0,
    })
    expect(data.batchesByStatus).toEqual({
      in_production: 0,
      growing: 0,
      quality_review: 0,
      ready: 0,
    })
    expect(data.ordersToDeliver).toEqual({
      count: 0,
      remainingQty: 0,
      oldest: [],
    })
    expect(data.salesMonth).toBeDefined()
    expect(data.salesMonth?.dispatchedQty).toBe(0)
    expect(data.salesMonth?.returnedQty).toBe(0)
    expect(data.salesMonth?.revenue).toBe(0n)
    expect(data.salesMonth?.previousRevenue).toBe(0n)
    expect(data.salesMonth?.lastSixMonths).toHaveLength(6)
    expect(data.salesMonth?.lastSixMonths.every((m) => m.revenue === 0n)).toBe(true)
    expect(data.receivables).toEqual({
      balance: 0n,
      openInvoices: 0,
      overdueCount: 0,
      overdueAmount: 0n,
    })
    expect(data.costMargin).toEqual({
      species: [],
    })
  })
})
