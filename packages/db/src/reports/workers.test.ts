import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { and, eq, gte, lte, sql } from "drizzle-orm"

import { createTestDb } from "../client.ts"
import { laborEntries } from "../schema.ts"
import { PermissionDeniedError } from "../tenant.ts"
import { seedReportScenario } from "./test-fixtures.ts"
import { getWorkersReport } from "./workers.ts"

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

describe("Workers report (Task 3a)", () => {
  test("labour by worker", async () => {
    const scenario = await seedReportScenario(testDb)
    const report = await getWorkersReport(testDb.db, scenario.ctx.A, {
      from: "2026-01-01",
      to: "2026-12-31",
    })

    // W1 22 800,00 DA (sieving 4 800,00 + filling 12 000,00 + sowing 6 000,00),
    // W2 5 250,00 (mixing 4 000,00 + care 1 250,00),
    // W3 5 250,00;
    // total 33 300,00 DA = Σ approved labor_entries amount + bonus (asserted by a direct SQL sum).
    const w1Row = report.byWorker.rows.find((r) => r.employeeId === scenario.workers.w1.id)
    const w2Row = report.byWorker.rows.find((r) => r.employeeId === scenario.workers.w2.id)
    const w3Row = report.byWorker.rows.find((r) => r.employeeId === scenario.workers.w3.id)

    expect(w1Row).toBeDefined()
    expect(w1Row?.total).toBe(2_280_000n)
    expect(w1Row?.amount).toBe(2_280_000n)
    expect(w1Row?.bonus).toBe(0n)

    expect(w2Row).toBeDefined()
    expect(w2Row?.total).toBe(525_000n)
    expect(w2Row?.amount).toBe(525_000n)
    expect(w2Row?.bonus).toBe(0n)

    expect(w3Row).toBeDefined()
    expect(w3Row?.total).toBe(525_000n)
    expect(w3Row?.amount).toBe(525_000n)
    expect(w3Row?.bonus).toBe(0n)

    const sumTotals = report.byWorker.rows.reduce(
      (acc, r) => acc + (r.total ?? 0n),
      0n
    )
    expect(sumTotals).toBe(3_330_000n)

    const [sqlSum] = await testDb.asAdmin((admin) =>
      admin
        .select({
          total: sql<bigint>`coalesce(sum(${laborEntries.amount} + ${laborEntries.bonus}), 0)::bigint`.mapWith(BigInt),
        })
        .from(laborEntries)
        .where(
          and(
            eq(laborEntries.tenantId, scenario.ctx.A.tenantId),
            eq(laborEntries.status, "approved"),
            gte(laborEntries.workDate, "2026-01-01"),
            lte(laborEntries.workDate, "2026-12-31")
          )
        )
    )
    expect(sumTotals).toBe(sqlSum?.total)
  })

  test("labour by task", async () => {
    const scenario = await seedReportScenario(testDb)
    const report = await getWorkersReport(testDb.db, scenario.ctx.A, {
      from: "2026-01-01",
      to: "2026-12-31",
    })

    // sieving 4 800,00, mixing 8 000,00, filling 12 000,00, sowing 6 000,00, care task (as seeded: treatment) 2 500,00
    const taskMap = new Map(report.byTask.rows.map((r) => [r.task, r.total]))
    expect(taskMap.get("sieving")).toBe(480_000n)
    expect(taskMap.get("mixing")).toBe(800_000n)
    expect(taskMap.get("filling")).toBe(1_200_000n)
    expect(taskMap.get("sowing")).toBe(600_000n)
    expect(taskMap.get("treatment")).toBe(250_000n)
  })

  test("labour cost per batch", async () => {
    const scenario = await seedReportScenario(testDb)
    const report = await getWorkersReport(testDb.db, scenario.ctx.A, {
      from: "2026-01-01",
      to: "2026-12-31",
    })

    // batch A 18 000,00 DA (filling + sowing entries)
    const batchARow = report.byBatch.rows.find((r) => r.batchId === scenario.batchA.id)
    expect(batchARow).toBeDefined()
    expect(batchARow?.entries).toBe(2)
    expect(batchARow?.total).toBe(1_800_000n)
  })

  test("amounts hidden without wages.view", async () => {
    const scenario = await seedReportScenario(testDb)

    // wagesClerk: rows present, "total" in row === false, moneyVisible false
    const clerkReport = await getWorkersReport(testDb.db, scenario.ctx.wagesClerk, {
      from: "2026-01-01",
      to: "2026-12-31",
    })
    expect(clerkReport.moneyVisible).toBe(false)
    expect(clerkReport.byWorker.rows.length).toBeGreaterThan(0)
    for (const row of clerkReport.byWorker.rows) {
      expect("total" in row).toBe(false)
      expect("amount" in row).toBe(false)
      expect("bonus" in row).toBe(false)
      expect("topUps" in row).toBe(false)
    }
    for (const row of clerkReport.byTask.rows) {
      expect("total" in row).toBe(false)
    }
    for (const row of clerkReport.byWorkerTask.rows) {
      expect("total" in row).toBe(false)
      expect("amount" in row).toBe(false)
      expect("bonus" in row).toBe(false)
    }
    for (const row of clerkReport.byBatch.rows) {
      expect("total" in row).toBe(false)
    }
    for (const row of clerkReport.payroll.rows) {
      expect("gross" in row).toBe(false)
      expect("net" in row).toBe(false)
    }
    for (const row of clerkReport.balances.rows) {
      expect("balanceDue" in row).toBe(false)
    }
    expect("total" in clerkReport.pendingApproval).toBe(false)

    // viewer -> PermissionDeniedError wages.view
    await expect(
      getWorkersReport(testDb.db, scenario.ctx.viewer, {
        from: "2026-01-01",
        to: "2026-12-31",
      })
    ).rejects.toThrow(PermissionDeniedError)
  })

  test("draft labour is pending, not counted", async () => {
    const scenario = await seedReportScenario(testDb)
    const initialReport = await getWorkersReport(testDb.db, scenario.ctx.A, {
      from: "2026-01-01",
      to: "2026-12-31",
    })

    // one draft entry 1 000,00 -> byWorker unchanged, pendingApproval 1 entry / 1 000,00
    await testDb.asAdmin((admin) =>
      admin.insert(laborEntries).values({
        tenantId: scenario.ctx.A.tenantId,
        employeeId: scenario.workers.w1.id,
        workDate: "2026-10-15",
        task: "misc",
        sourceType: "manual",
        qtyProduced: "1.000",
        amount: 100_000n, // 1 000,00 DA
        bonus: 0n,
        status: "draft",
        paid: false,
        createdBy: scenario.ctx.A.userId,
      })
    )

    const updatedReport = await getWorkersReport(testDb.db, scenario.ctx.A, {
      from: "2026-01-01",
      to: "2026-12-31",
    })

    expect(updatedReport.byWorker.rows).toEqual(initialReport.byWorker.rows)
    expect(updatedReport.pendingApproval.entries).toBe(1)
    expect(updatedReport.pendingApproval.total).toBe(100_000n)
  })

  test("tenant B sees an empty workers report", async () => {
    const scenario = await seedReportScenario(testDb)
    const report = await getWorkersReport(testDb.db, scenario.ctx.B, {
      from: "2026-01-01",
      to: "2026-12-31",
    })

    expect(report.byWorker.rows).toHaveLength(0)
    expect(report.byTask.rows).toHaveLength(0)
    expect(report.byWorkerTask.rows).toHaveLength(0)
    expect(report.byBatch.rows).toHaveLength(0)
    expect(report.payroll.rows).toHaveLength(0)
    expect(report.balances.rows).toHaveLength(0)
    expect(report.pendingApproval.entries).toBe(0)
    expect(report.pendingApproval.total).toBe(0n)
  })
})
