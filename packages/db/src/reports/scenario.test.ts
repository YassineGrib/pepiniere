import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
  vi,
} from "vitest"
import { and, eq, sql } from "drizzle-orm"

import { createTestDb } from "../client.ts"
import { getBatchCost } from "../costing/batch-cost.ts"
import {
  nurseryStock,
  nurseryStockMovements,
  overheadAllocationLines,
  overheadMonths,
  salesItems,
  stockMovements,
} from "../schema.ts"
import { loadCustomerBalances } from "../sales/shared.ts"
import { runAsTenant } from "../tenant.ts"
import { getAgronomyReport } from "./agronomy.ts"
import { getDashboard } from "./dashboard.ts"
import { getFinanceReport } from "./finance.ts"
import { getProductionReport } from "./production.ts"
import { getSalesReport } from "./sales.ts"
import { getStockReport } from "./stock.ts"
import { seedReportScenario, type ReportScenario } from "./test-fixtures.ts"
import { getWorkersReport } from "./workers.ts"

// Plan Task 3e: the 12-acceptance-criteria scenario (steps 2 to 11) is seeded through the real
// repositories by seedReportScenario; every report must reconcile with the source rows.

let testDb: Awaited<ReturnType<typeof createTestDb>>
let scenario: ReportScenario

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-20T10:00:00+01:00"))
})

afterAll(() => {
  vi.useRealTimers()
})

beforeEach(async () => {
  testDb = await createTestDb()
  scenario = await seedReportScenario(testDb)
})

afterEach(async () => {
  await testDb.close()
})

const SEASON = { from: "2026-10-01", to: "2026-12-31" }
const DECEMBER = { from: "2026-12-01", to: "2026-12-31" }
const YEAR = { from: "2026-01-01", to: "2026-12-31" }

describe("Task 3e: end-to-end report reconciliation", () => {
  test("end-to-end scenario reconciles across reports", async () => {
    const A = scenario.ctx.A

    // --- Stock: material balances = Σ stock movements per material (bags 9 900)
    const stock = await getStockReport(testDb.db, A, {})
    const movementSums = await testDb.asAdmin((admin) =>
      admin
        .select({
          materialId: stockMovements.materialId,
          qty: sql<string>`sum(${stockMovements.qty})::numeric(14, 3)::text`,
        })
        .from(stockMovements)
        .where(eq(stockMovements.tenantId, A.tenantId))
        .groupBy(stockMovements.materialId)
    )
    expect(movementSums.length).toBeGreaterThan(0)
    for (const m of movementSums) {
      const row = stock.balances.rows.find((r) => r.materialId === m.materialId)
      expect(row?.qty).toBe(m.qty)
    }
    const bags = stock.balances.rows.find(
      (r) => r.materialId === scenario.materials.bagsId
    )
    expect(bags?.qty).toBe("9900.000")

    // --- Nursery: on hand per cell = Σ nursery movements (bed 1 200)
    const cells = await testDb.asAdmin((admin) =>
      admin
        .select({
          batchId: nurseryStock.batchId,
          locationId: nurseryStock.locationId,
          onHand: nurseryStock.onHand,
          moved: sql<number>`(
            select coalesce(sum(${nurseryStockMovements.qty}), 0)::int
            from ${nurseryStockMovements}
            where ${nurseryStockMovements.tenantId} = ${nurseryStock.tenantId}
              and ${nurseryStockMovements.batchId} = ${nurseryStock.batchId}
              and ${nurseryStockMovements.locationId} = ${nurseryStock.locationId}
          )`,
        })
        .from(nurseryStock)
        .where(eq(nurseryStock.tenantId, A.tenantId))
    )
    expect(cells.length).toBeGreaterThan(0)
    for (const c of cells) {
      expect(c.onHand).toBe(c.moved)
    }
    const bed = cells.find(
      (c) =>
        c.batchId === scenario.batchA.id &&
        c.locationId === scenario.bedLocationId
    )
    expect(bed?.onHand).toBe(1200)

    // --- Production: healthy 5 200, readyIn 5 200, losses drought 100
    const production = await getProductionReport(testDb.db, A, SEASON)
    const prodA = production.batches.rows.find(
      (r) => r.batchId === scenario.batchA.id
    )
    expect(prodA?.healthy).toBe(5200)
    expect(prodA?.readyIn).toBe(5200)
    expect(prodA?.onHand).toBe(1200)
    const drought = production.lossCauses.find(
      (l) => l.source === "nursery" && l.cause === "drought"
    )
    expect(drought?.qty).toBe(100)

    // --- Sales (December): dispatched 4 000 = Σ order lines dispatched_qty, returned 100, margin 125 352,00 DA
    const sales = await getSalesReport(testDb.db, A, DECEMBER)
    const [orderLines] = await testDb.asAdmin((admin) =>
      admin
        .select({
          dispatched: sql<number>`coalesce(sum(${salesItems.dispatchedQty}), 0)::int`,
          returned: sql<number>`coalesce(sum(${salesItems.returnedQty}), 0)::int`,
        })
        .from(salesItems)
        .where(eq(salesItems.tenantId, A.tenantId))
    )
    expect(sales.totals.dispatched).toBe(4000)
    expect(sales.totals.dispatched).toBe(orderLines?.dispatched)
    expect(sales.totals.returned).toBe(100)
    expect(sales.totals.returned).toBe(orderLines?.returned)
    expect(sales.totals.revenue).toBe(17_550_000n)
    expect(sales.totals.margin).toBe(12_535_200n)
    const salesA = sales.byBatch.rows.find(
      (r) => r.batchId === scenario.batchA.id
    )
    expect(salesA?.margin).toBe(12_535_200n)

    // 5 200 healthy − 100 lost − 4 000 dispatched + 100 returned = 1 200 on hand
    const loss = drought?.qty ?? 0
    expect(
      (prodA?.healthy ?? 0) -
        loss -
        (salesA?.dispatched ?? 0) +
        (salesA?.returned ?? 0)
    ).toBe(prodA?.onHand)

    // --- Workers: 33 300,00 DA = Σ approved labour (amount + bonus)
    const workers = await getWorkersReport(testDb.db, A, YEAR)
    const workersTotal = workers.byWorker.rows.reduce(
      (acc, r) => acc + (r.total ?? 0n),
      0n
    )
    expect(workersTotal).toBe(3_330_000n)
    const taskTotal = workers.byTask.rows.reduce(
      (acc, r) => acc + (r.total ?? 0n),
      0n
    )
    expect(taskTotal).toBe(workersTotal)

    // --- Finance: batch A 66 680,00 DA, 12,82 DA per healthy seedling = getBatchCost
    const finance = await getFinanceReport(testDb.db, A, SEASON)
    const costA = finance.batchCosts.rows.find(
      (r) => r.batchId === scenario.batchA.id
    )
    expect(costA?.total).toBe(6_668_000n)
    expect(costA?.perHealthy).toBe(1_282n)
    const batchCost = await getBatchCost(testDb.db, A, scenario.batchA.id)
    expect(costA?.total).toBe(batchCost.total)

    // Overhead November allocated 12 100,00 DA = Σ allocation lines
    const [lines] = await testDb.asAdmin((admin) =>
      admin
        .select({
          total:
            sql<string>`coalesce(sum(${overheadAllocationLines.amount}), 0)::text`.mapWith(
              BigInt
            ),
        })
        .from(overheadAllocationLines)
        .innerJoin(
          overheadMonths,
          eq(overheadAllocationLines.monthId, overheadMonths.id)
        )
        .where(
          and(
            eq(overheadMonths.tenantId, A.tenantId),
            eq(overheadMonths.month, "2026-11")
          )
        )
    )
    const november = finance.overheadMonths.rows.find(
      (r) => r.month === "2026-11"
    )
    expect(november?.status).toBe("allocated")
    expect(november?.allocated).toBe(1_210_000n)
    expect(november?.allocated).toBe(lines?.total)

    // Receivables 49 125,00 DA = loadCustomerBalances
    expect(finance.receivablesTotal.balance).toBe(4_912_500n)
    const balances = await runAsTenant(testDb.db, A, null, (tx) =>
      loadCustomerBalances(tx, A, [scenario.customerId])
    )
    expect(finance.receivablesTotal.balance).toBe(
      balances.get(scenario.customerId)?.balance
    )

    // --- Dashboard receivables and sales month equal the reports
    const dashboard = await getDashboard(testDb.db, A)
    expect(dashboard.receivables?.balance).toBe(
      finance.receivablesTotal.balance
    )
    expect(dashboard.salesMonth?.month).toBe("2026-12")
    expect(dashboard.salesMonth?.revenue).toBe(sales.totals.revenue)
    expect(dashboard.salesMonth?.dispatchedQty).toBe(sales.totals.dispatched)
    expect(dashboard.salesMonth?.returnedQty).toBe(sales.totals.returned)
  })

  test("reports never leak across tenants", async () => {
    const B = scenario.ctx.B
    const A = scenario.ctx.A

    // Tenant B owner: zero rows / zero KPIs on tenant A data
    const production = await getProductionReport(testDb.db, B, SEASON)
    expect(production.batches.rows).toEqual([])
    expect(production.days.rows).toEqual([])
    expect(production.species.rows).toEqual([])
    expect(production.late.rows).toEqual([])
    expect(production.lossCauses).toEqual([])

    const workers = await getWorkersReport(testDb.db, B, YEAR)
    expect(workers.byWorker.rows).toEqual([])
    expect(workers.byTask.rows).toEqual([])
    expect(workers.byWorkerTask.rows).toEqual([])
    expect(workers.byBatch.rows).toEqual([])
    expect(workers.payroll.rows).toEqual([])
    expect(workers.balances.rows).toEqual([])
    expect(workers.pendingApproval.entries).toBe(0)

    const stock = await getStockReport(testDb.db, B, SEASON)
    expect(stock.balances.rows).toEqual([])
    expect(stock.consumption.rows).toEqual([])
    expect(stock.movements.rows).toEqual([])
    expect(stock.purchases.rows).toEqual([])
    expect(stock.totalValue).toBe(0n)

    const finance = await getFinanceReport(testDb.db, B, SEASON)
    expect(finance.batchCosts.rows).toEqual([])
    expect(finance.speciesCosts.rows).toEqual([])
    expect(finance.overheadByCategory.rows).toEqual([])
    expect(finance.receivables.rows).toEqual([])
    expect(finance.receivablesTotal.balance).toBe(0n)

    const sales = await getSalesReport(testDb.db, B, DECEMBER)
    expect(sales.byCustomer.rows).toEqual([])
    expect(sales.bySpecies.rows).toEqual([])
    expect(sales.byBatch.rows).toEqual([])
    expect(sales.orders.rows).toEqual([])
    expect(sales.totals.revenue).toBe(0n)

    const agronomy = await getAgronomyReport(testDb.db, B, DECEMBER)
    expect(agronomy.germination.rows).toEqual([])
    expect(
      agronomy.care.rows.every(
        (r) => r.done + r.skipped + r.late + r.upcoming === 0
      )
    ).toBe(true)
    expect(agronomy.losses).toEqual([])
    expect(agronomy.readyAndExpected.rows).toEqual([])

    const dashboard = await getDashboard(testDb.db, B)
    expect(dashboard.productionToday).toEqual({
      filledGood: 0,
      filledDamaged: 0,
      sown: 0,
      batches: 0,
    })
    expect(dashboard.batchesByStatus).toEqual({
      in_production: 0,
      growing: 0,
      quality_review: 0,
      ready: 0,
    })
    expect(dashboard.ordersToDeliver?.count).toBe(0)
    expect(dashboard.ordersToDeliver?.oldest).toEqual([])
    expect(dashboard.salesMonth?.revenue).toBe(0n)
    expect(dashboard.receivables?.balance).toBe(0n)
    expect(dashboard.costMargin?.species).toEqual([])

    // Tenant A ids in tenant B filters → still empty
    const bWithAIds = await getProductionReport(testDb.db, B, {
      ...SEASON,
      speciesId: scenario.speciesId,
      batchId: scenario.batchA.id,
    })
    expect(bWithAIds.batches.rows).toEqual([])
    const bSalesWithAIds = await getSalesReport(testDb.db, B, {
      ...DECEMBER,
      customerId: scenario.customerId,
    })
    expect(bSalesWithAIds.byCustomer.rows).toEqual([])
    const bFinanceWithAIds = await getFinanceReport(testDb.db, B, {
      ...SEASON,
      batchId: scenario.batchA.id,
      customerId: scenario.customerId,
    })
    expect(bFinanceWithAIds.batchCosts.rows).toEqual([])
    expect(bFinanceWithAIds.receivables.rows).toEqual([])

    // Tenant B ids in tenant A filters → empty, never tenant A rows
    const bIds = {
      speciesId: scenario.tenantB.speciesId,
      batchId: scenario.tenantB.batchId,
    }
    const aProduction = await getProductionReport(testDb.db, A, {
      ...SEASON,
      ...bIds,
    })
    expect(aProduction.batches.rows).toEqual([])
    expect(aProduction.days.rows).toEqual([])
    expect(aProduction.species.rows).toEqual([])
    const aAgronomy = await getAgronomyReport(testDb.db, A, {
      ...DECEMBER,
      ...bIds,
    })
    expect(aAgronomy.germination.rows).toEqual([])
    expect(aAgronomy.readyAndExpected.rows).toEqual([])
    const aFinance = await getFinanceReport(testDb.db, A, {
      ...SEASON,
      ...bIds,
    })
    expect(aFinance.batchCosts.rows).toEqual([])
    expect(aFinance.speciesCosts.rows).toEqual([])
    const aSales = await getSalesReport(testDb.db, A, { ...DECEMBER, ...bIds })
    expect(aSales.byCustomer.rows).toEqual([])
    expect(aSales.bySpecies.rows).toEqual([])
    expect(aSales.byBatch.rows).toEqual([])
    expect(aSales.totals.revenue).toBe(0n)
    const aWorkers = await getWorkersReport(testDb.db, A, {
      ...YEAR,
      batchId: scenario.tenantB.batchId,
    })
    expect(aWorkers.byBatch.rows).toEqual([])
  })
})
