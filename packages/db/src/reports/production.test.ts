import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { eq } from "drizzle-orm"

import { ValidationError } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import { productionBatches } from "../schema.ts"
import { PermissionDeniedError } from "../tenant.ts"
import { getProductionReport } from "./production.ts"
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

describe("Production report (Task 3a)", () => {
  test("batches of the period with germination and yield", async () => {
    const scenario = await seedReportScenario(testDb)
    const report = await getProductionReport(testDb.db, scenario.ctx.A, {
      from: "2026-10-01",
      to: "2026-11-30",
    })

    // Batch A: filled 6 000 good / 100 damaged, sown 6 000, germinated 5 400, germination 9 000 bp, healthy 5 200, yield 8 667 bp, readyIn 5 200, onHand 1 200
    const batchA = report.batches.rows.find((r) => r.batchId === scenario.batchA.id)
    expect(batchA).toBeDefined()
    expect(batchA?.filledGood).toBe(6000)
    expect(batchA?.filledDamaged).toBe(100)
    expect(batchA?.sown).toBe(6000)
    expect(batchA?.resown).toBe(0)
    expect(batchA?.germinated).toBe(5400)
    expect(batchA?.germinationBp).toBe(9000)
    expect(batchA?.healthy).toBe(5200)
    expect(batchA?.yieldBp).toBe(8667)
    expect(batchA?.readyIn).toBe(5200)
    expect(batchA?.onHand).toBe(1200)

    // Batch B: filled 4 000, sown 4 000, germinated null, healthy 0, yield 0
    const batchB = report.batches.rows.find((r) => r.batchId === scenario.batchB.id)
    expect(batchB).toBeDefined()
    expect(batchB?.filledGood).toBe(4000)
    expect(batchB?.filledDamaged).toBe(0)
    expect(batchB?.sown).toBe(4000)
    expect(batchB?.resown).toBe(0)
    expect(batchB?.germinated).toBeNull()
    expect(batchB?.germinationBp).toBeNull()
    expect(batchB?.healthy).toBe(0)
    expect(batchB?.yieldBp).toBe(0)
    expect(batchB?.readyIn).toBe(0)
    expect(batchB?.onHand).toBe(0)

    // Batch C is absent (sown 2026-09-01, outside period)
    const batchC = report.batches.rows.find((r) => r.batchId === scenario.batchC.id)
    expect(batchC).toBeUndefined()
  })

  test("sachets filled and sown per day", async () => {
    const scenario = await seedReportScenario(testDb)
    const report = await getProductionReport(testDb.db, scenario.ctx.A, {
      from: "2026-10-01",
      to: "2026-11-30",
    })

    expect(report.days.rows).toEqual([
      { date: "2026-10-05", filledGood: 6000, filledDamaged: 100, sown: 0 },
      { date: "2026-10-06", filledGood: 0, filledDamaged: 0, sown: 6000 },
      { date: "2026-11-15", filledGood: 4000, filledDamaged: 0, sown: 0 },
      { date: "2026-11-16", filledGood: 0, filledDamaged: 0, sown: 4000 },
    ])
  })

  test("production by species", async () => {
    const scenario = await seedReportScenario(testDb)
    const report = await getProductionReport(testDb.db, scenario.ctx.A, {
      from: "2026-10-01",
      to: "2026-11-30",
    })

    expect(report.species.rows).toHaveLength(1)
    const sp = report.species.rows[0]
    expect(sp?.speciesId).toBe(scenario.speciesId)
    expect(sp?.batches).toBe(2)
    expect(sp?.planned).toBe(10000)
    expect(sp?.sown).toBe(10000)
    expect(sp?.germinated).toBe(5400)
    expect(sp?.healthy).toBe(5200)
    expect(sp?.yieldBp).toBe(5200)
    expect(sp?.germinationBp).toBe(5400)
  })

  test("species and batch filters", async () => {
    const scenario = await seedReportScenario(testDb)

    // batchId = B -> only B
    const reportB = await getProductionReport(testDb.db, scenario.ctx.A, {
      from: "2026-10-01",
      to: "2026-11-30",
      batchId: scenario.batchB.id,
    })
    expect(reportB.batches.rows.map((r) => r.batchId)).toEqual([scenario.batchB.id])

    // speciesId of tenant B's species -> empty
    const reportTenantBSpecies = await getProductionReport(testDb.db, scenario.ctx.A, {
      from: "2026-10-01",
      to: "2026-11-30",
      speciesId: scenario.tenantB.speciesId,
    })
    expect(reportTenantBSpecies.batches.rows).toHaveLength(0)
    expect(reportTenantBSpecies.species.rows).toHaveLength(0)
  })

  test("batches by status", async () => {
    const scenario = await seedReportScenario(testDb)
    const report = await getProductionReport(testDb.db, scenario.ctx.A, {
      from: "2026-10-01",
      to: "2026-11-30",
    })

    const statusCounts = Object.fromEntries(
      report.statuses.map((s) => [s.status, s.count])
    )
    expect(statusCounts.ready).toBe(1)
    expect(statusCounts.growing).toBe(1)
    expect(statusCounts.closed).toBe(1)
  })

  test("late batches", async () => {
    const scenario = await seedReportScenario(testDb)

    // B expected_ready_date 2026-12-01 (asAdmin) -> late, lateDays 19; A ready -> not late
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ expectedReadyDate: "2026-12-01" })
        .where(eq(productionBatches.id, scenario.batchB.id))
    )

    const report = await getProductionReport(testDb.db, scenario.ctx.A, {
      from: "2026-10-01",
      to: "2026-11-30",
    })

    const lateB = report.late.rows.find((r) => r.batchId === scenario.batchB.id)
    expect(lateB).toBeDefined()
    expect(lateB?.lateDays).toBe(19)

    const lateA = report.late.rows.find((r) => r.batchId === scenario.batchA.id)
    expect(lateA).toBeUndefined()
  })

  test("losses by cause", async () => {
    const scenario = await seedReportScenario(testDb)
    const report = await getProductionReport(testDb.db, scenario.ctx.A, {
      from: "2026-12-01",
      to: "2026-12-31",
    })

    expect(report.lossCauses).toEqual([
      { source: "nursery", cause: "drought", qty: 100 },
    ])
  })

  test("production report needs reports.view.production", async () => {
    const scenario = await seedReportScenario(testDb)

    // sales role -> PermissionDeniedError reports.view.production
    await expect(
      getProductionReport(testDb.db, scenario.ctx.sales, {})
    ).rejects.toThrow(PermissionDeniedError)

    // viewer ok
    const viewerReport = await getProductionReport(testDb.db, scenario.ctx.viewer, {})
    expect(viewerReport).toBeDefined()

    // 367-day period -> errors.reports.periodTooLong
    await expect(
      getProductionReport(testDb.db, scenario.ctx.viewer, {
        from: "2025-12-01",
        to: "2026-12-31",
      })
    ).rejects.toThrow(ValidationError)
  })

  test("tenant B sees an empty production report", async () => {
    const scenario = await seedReportScenario(testDb)
    const report = await getProductionReport(testDb.db, scenario.ctx.B, {})

    expect(report.batches.rows).toHaveLength(0)
    expect(report.days.rows).toHaveLength(0)
    expect(report.species.rows).toHaveLength(0)
    expect(report.late.rows).toHaveLength(0)
    expect(report.lossCauses).toHaveLength(0)
  })
})
