import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { eq } from "drizzle-orm"

import { createTestDb } from "../client.ts"
import { computeBatchCost } from "../costing/batch-cost.ts"
import { createExpense } from "../costing/expenses.ts"
import { loadCustomerBalances } from "../sales/shared.ts"
import { batchOperations, productionBatches, sachetTypes } from "../schema.ts"
import { PermissionDeniedError, runAsTenant } from "../tenant.ts"
import { getFinanceReport } from "./finance.ts"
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

describe("Finance report (Task 3c)", () => {
  test("batch costs match the batch cost read model", async () => {
    const scenario = await seedReportScenario(testDb)
    const { accountant } = scenario.ctx

    // period 2026-10-01..2026-12-31
    const report = await getFinanceReport(testDb.db, accountant, {
      from: "2026-10-01",
      to: "2026-12-31",
    })

    // Batch A assertions
    const rowA = report.batchCosts.rows.find((r) => r.batchId === scenario.batchA.id)
    expect(rowA).toBeDefined()
    if (!rowA) throw new Error("batch A row missing")

    expect(rowA.components.materials).toBe(3_315_000n)
    expect(rowA.components.care_materials).toBe(450_000n)
    expect(rowA.components.labour).toBe(1_800_000n)
    expect(rowA.components.care_labour).toBe(150_000n)
    expect(rowA.components.upstream_labour).toBe(348_000n)
    expect(rowA.components.overhead).toBe(605_000n)
    expect(rowA.total).toBe(6_668_000n)
    expect(rowA.perSownSachet).toBe(1111n)
    expect(rowA.perHealthy).toBe(1282n)
    expect(rowA.sown).toBe(6000)
    expect(rowA.healthy).toBe(5200)
    expect(rowA.final).toBe(false)

    // every row equals computeBatchCost for that batch
    await runAsTenant(testDb.db, accountant, null, async (tx) => {
      for (const row of report.batchCosts.rows) {
        const cost = await computeBatchCost(tx, accountant, row.batchId)
        expect(row.total).toBe(cost.total)
        expect(row.perHealthy).toBe(cost.perHealthy)
        expect(row.perSownSachet).toBe(cost.perSownSachet)
        expect(row.sown).toBe(cost.sownSachets)
        expect(row.healthy).toBe(cost.healthy)
        expect(row.final).toBe(cost.final)
        expect(row.components).toEqual(cost.components)
      }
    })

    // C (closed 2026-11-10) present, final true
    const rowC = report.batchCosts.rows.find((r) => r.batchId === scenario.batchC.id)
    expect(rowC).toBeDefined()
    if (!rowC) throw new Error("batch C row missing")
    expect(rowC.final).toBe(true)

    // period 2026-12-01..2026-12-31 -> C absent
    const reportDec = await getFinanceReport(testDb.db, accountant, {
      from: "2026-12-01",
      to: "2026-12-31",
    })
    const rowCDec = reportDec.batchCosts.rows.find((r) => r.batchId === scenario.batchC.id)
    expect(rowCDec).toBeUndefined()
  })

  test("cost per healthy seedling by species", async () => {
    const scenario = await seedReportScenario(testDb)
    const { accountant } = scenario.ctx

    const report = await getFinanceReport(testDb.db, accountant, {
      from: "2026-10-01",
      to: "2026-12-31",
    })

    // Pin d'Alep: batchesWithHealthy 1, perHealthy 1 282n (B, without healthy seedlings, counted in batches and total only)
    const speciesRow = report.speciesCosts.rows.find((s) => s.speciesId === scenario.speciesId)
    expect(speciesRow).toBeDefined()
    if (!speciesRow) throw new Error("species row missing")

    expect(speciesRow.batchesWithHealthy).toBe(1)
    expect(speciesRow.perHealthy).toBe(1282n)
    expect(speciesRow.healthy).toBe(5200)
    // Both batch A, B, C are counted in batches
    expect(speciesRow.batches).toBe(3)
  })

  test("overhead by month and category", async () => {
    const scenario = await seedReportScenario(testDb)
    const { accountant } = scenario.ctx

    // Add a December rent expense of 5 000,00 DA -> 500 000 centimes
    await createExpense(testDb.db, accountant, {
      month: "2026-12",
      category: "rent",
      amount: "5 000,00",
      label: "Loyer Décembre",
    })

    const report = await getFinanceReport(testDb.db, accountant, {
      from: "2026-11-01",
      to: "2026-12-31",
    })

    // November: water 120 000n, energy 180 000n, fuel 60 000n (reversed 500,00 nets to 0), permanent_staff 850 000n
    const novExpenses = report.overheadByCategory.rows.filter((r) => r.month === "2026-11")
    const getNovNet = (category: string) => novExpenses.find((r) => r.category === category)?.net
    expect(getNovNet("water")).toBe(120_000n)
    expect(getNovNet("energy")).toBe(180_000n)
    expect(getNovNet("fuel")).toBe(60_000n)
    expect(getNovNet("permanent_staff")).toBe(850_000n)

    // month allocated, pool 1 210 000n, allocated 1 210 000n, unallocated 0n
    const novMonth = report.overheadMonths.rows.find((m) => m.month === "2026-11")
    expect(novMonth).toBeDefined()
    if (!novMonth) throw new Error("November month row missing")
    expect(novMonth.status).toBe("allocated")
    expect(novMonth.pool).toBe(1_210_000n)
    expect(novMonth.allocated).toBe(1_210_000n)
    expect(novMonth.unallocated).toBe(0n)

    // December: open, net 500 000n, unallocated 500 000n
    const decRent = report.overheadByCategory.rows.find(
      (r) => r.month === "2026-12" && r.category === "rent"
    )
    expect(decRent?.net).toBe(500_000n)

    const decMonth = report.overheadMonths.rows.find((m) => m.month === "2026-12")
    expect(decMonth).toBeDefined()
    if (!decMonth) throw new Error("December month row missing")
    expect(decMonth.status).toBe("open")
    expect(decMonth.pool).toBe(500_000n)
    expect(decMonth.allocated).toBe(0n)
    expect(decMonth.unallocated).toBe(500_000n)
  })

  test("receivables ageing", async () => {
    const scenario = await seedReportScenario(testDb)
    const { accountant } = scenario.ctx

    // time 2027-01-15: FAC-1 open 5 362 500n in d31_60 (45 days), credits 450 000n, balance 4 912 500n = loadCustomerBalances, overdueCount 1
    vi.setSystemTime(new Date("2027-01-15T10:00:00+01:00"))

    const reportJan = await getFinanceReport(testDb.db, accountant, {})
    const rowCustomerJan = reportJan.receivables.rows.find((r) => r.customerId === scenario.customerId)
    expect(rowCustomerJan).toBeDefined()
    if (!rowCustomerJan) throw new Error("customer receivables row missing")

    expect(rowCustomerJan.d31_60).toBe(5_362_500n)
    expect(rowCustomerJan.d0_30).toBe(0n)
    expect(rowCustomerJan.credits).toBe(450_000n)
    expect(rowCustomerJan.balance).toBe(4_912_500n)
    expect(rowCustomerJan.overdueCount).toBe(1)

    const balances = await runAsTenant(testDb.db, accountant, null, (tx) =>
      loadCustomerBalances(tx, accountant, [scenario.customerId])
    )
    expect(rowCustomerJan.balance).toBe(balances.get(scenario.customerId)?.balance)

    // time 2026-12-20 -> d0_30
    vi.setSystemTime(new Date("2026-12-20T10:00:00+01:00"))
    const reportDec = await getFinanceReport(testDb.db, accountant, {})
    const rowCustomerDec = reportDec.receivables.rows.find((r) => r.customerId === scenario.customerId)
    expect(rowCustomerDec).toBeDefined()
    if (!rowCustomerDec) throw new Error("customer receivables row missing")

    expect(rowCustomerDec.d0_30).toBe(5_362_500n)
    expect(rowCustomerDec.d31_60).toBe(0n)
    expect(rowCustomerDec.credits).toBe(450_000n)
    expect(rowCustomerDec.balance).toBe(4_912_500n)
  })

  test("finance report needs reports.view.finance", async () => {
    const scenario = await seedReportScenario(testDb)
    const { viewer, sales, accountant, B } = scenario.ctx

    // viewer and sales -> PermissionDeniedError reports.view.finance
    await expect(getFinanceReport(testDb.db, viewer, {})).rejects.toThrow(PermissionDeniedError)
    await expect(getFinanceReport(testDb.db, sales, {})).rejects.toThrow(PermissionDeniedError)

    // accountant ok
    const report = await getFinanceReport(testDb.db, accountant, {})
    expect(report.batchCosts).toBeDefined()

    // tenant B empty
    const reportB = await getFinanceReport(testDb.db, B, {})
    expect(reportB.batchCosts.rows).toEqual([])
    expect(reportB.speciesCosts.rows).toEqual([])
    expect(reportB.overheadByCategory.rows).toEqual([])
    expect(reportB.overheadMonths.rows).toEqual([])
    expect(reportB.receivables.rows).toEqual([])
    expect(reportB.receivablesTotal).toEqual({
      open: 0n,
      credits: 0n,
      balance: 0n,
    })
  })

  test("batch cost rows are capped", async () => {
    const scenario = await seedReportScenario(testDb)
    const { accountant, A } = scenario.ctx

    // Find sachet type
    const [stRow] = await testDb.asAdmin((admin) =>
      admin
        .select({ id: sachetTypes.id })
        .from(sachetTypes)
        .where(eq(sachetTypes.tenantId, A.tenantId))
        .limit(1)
    )
    if (!stRow) throw new Error("sachet type missing")

    // Insert batches and operations to reach 201 eligible batches
    // Scenario already has A, B, C (3 batches). Insert 198 more.
    const batchInserts: Array<typeof productionBatches.$inferInsert> = []
    const opInserts: Array<typeof batchOperations.$inferInsert> = []
    for (let i = 1; i <= 198; i++) {
      const bId = crypto.randomUUID()
      const bNum = `CAP-${String(i).padStart(5, "0")}`
      batchInserts.push({
        id: bId,
        tenantId: A.tenantId,
        number: bNum,
        speciesId: scenario.speciesId,
        sachetTypeId: stRow.id,
        plannedSachets: 100,
        status: "growing",
        createdBy: A.userId,
      })
      opInserts.push({
        tenantId: A.tenantId,
        batchId: bId,
        type: "sowing",
        opDate: "2026-10-01",
        status: "posted",
        resowing: false,
        movementGroupId: crypto.randomUUID(),
        sachetsSown: 100,
        createdBy: A.userId,
      })
    }

    await testDb.asAdmin(async (admin) => {
      await admin.insert(productionBatches).values(batchInserts)
      await admin.insert(batchOperations).values(opInserts)
    })

    const report = await getFinanceReport(testDb.db, accountant, {
      from: "2026-09-01",
      to: "2026-12-31",
    })

    expect(report.batchCosts.rows.length).toBe(200)
    expect(report.batchCosts.truncated).toBe(true)
  })
})
