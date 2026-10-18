import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { eq } from "drizzle-orm"

import { createTestDb } from "../client.ts"
import { productionBatches } from "../schema.ts"
import { PermissionDeniedError } from "../tenant.ts"
import { getAgronomyReport } from "./agronomy.ts"
import { seedReportScenario, type ReportScenario } from "./test-fixtures.ts"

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

describe("Task 3b: Agronomy Report (getAgronomyReport)", () => {
  test("germination and loss rates per batch", async () => {
    const report = await getAgronomyReport(testDb.db, scenario.ctx.A, {})

    // Batch A: 6 000 sown, 5 400 germinated (9 000 bp), 5 200 healthy (8 667 bp yield), 1 333 bp loss
    const rowA = report.germination.rows.find((r) => r.batchId === scenario.batchA.id)
    expect(rowA).toBeDefined()
    expect(rowA?.sown).toBe(6000)
    expect(rowA?.germinated).toBe(5400)
    expect(rowA?.germinationBp).toBe(9000)
    expect(rowA?.healthy).toBe(5200)
    expect(rowA?.yieldBp).toBe(8667)
    expect(rowA?.lossBp).toBe(1333)

    // Batch B: 4 000 sown, no counts, healthy 0 -> lossBp is null
    const rowB = report.germination.rows.find((r) => r.batchId === scenario.batchB.id)
    expect(rowB).toBeDefined()
    expect(rowB?.sown).toBe(4000)
    expect(rowB?.germinated).toBeNull()
    expect(rowB?.germinationBp).toBeNull()
    expect(rowB?.healthy).toBe(0)
    expect(rowB?.lossBp).toBeNull()

    // Losses table from loadLossCauses
    const droughtLoss = report.losses.find(
      (l) => l.cause === "drought" && l.source === "nursery"
    )
    expect(droughtLoss).toBeDefined()
    expect(droughtLoss?.qty).toBe(100)
  })

  test("care done versus late", async () => {
    // Period 2026-12-01..2026-12-31, today 2026-12-20
    const report = await getAgronomyReport(testDb.db, scenario.ctx.A, {
      from: "2026-12-01",
      to: "2026-12-31",
    })

    // Irrigation: done 1, skipped 1, late 1, upcoming 0, completion 5 000 bp (1 / (1 + 1))
    const irrigation = report.care.rows.find((r) => r.type === "irrigation")
    expect(irrigation).toBeDefined()
    expect(irrigation?.done).toBe(1)
    expect(irrigation?.skipped).toBe(1)
    expect(irrigation?.late).toBe(1)
    expect(irrigation?.upcoming).toBe(0)
    expect(irrigation?.completionBp).toBe(5000)

    // Fertilization: done 0, skipped 0, late 0, upcoming 1, completion null
    const fertilization = report.care.rows.find((r) => r.type === "fertilization")
    expect(fertilization).toBeDefined()
    expect(fertilization?.done).toBe(0)
    expect(fertilization?.skipped).toBe(0)
    expect(fertilization?.late).toBe(0)
    expect(fertilization?.upcoming).toBe(1)
    expect(fertilization?.completionBp).toBeNull()
  })

  test("ready and expected seedlings", async () => {
    // Set batch B expected ready date to 2027-02-01
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ expectedReadyDate: "2027-02-01" })
        .where(eq(productionBatches.id, scenario.batchB.id))
    )

    // Query for period 2026-12-01..2027-03-31
    const report = await getAgronomyReport(testDb.db, scenario.ctx.A, {
      from: "2026-12-01",
      to: "2027-03-31",
    })

    const alep = report.readyAndExpected.rows.find(
      (r) => r.speciesId === scenario.speciesId
    )
    expect(alep).toBeDefined()
    expect(alep?.onHand).toBe(1200)
    expect(alep?.reserved).toBe(500)
    expect(alep?.available).toBe(700)
    expect(alep?.expected).toBe(4000)
    expect(alep?.expectedBatches).toBe(1)
  })

  test("agronomy report needs reports.view.agronomy", async () => {
    await expect(
      getAgronomyReport(testDb.db, scenario.ctx.sales, {})
    ).rejects.toThrow(PermissionDeniedError)

    // Agronomist ok
    const agronomistReport = await getAgronomyReport(testDb.db, scenario.ctx.agronomist, {})
    expect(agronomistReport.germination.rows.length).toBeGreaterThan(0)

    // Viewer ok
    const viewerReport = await getAgronomyReport(testDb.db, scenario.ctx.viewer, {})
    expect(viewerReport.germination.rows.length).toBeGreaterThan(0)

    // Tenant B is empty
    const tenantBReport = await getAgronomyReport(testDb.db, scenario.ctx.B, {})
    expect(tenantBReport.germination.rows).toEqual([])
    expect(tenantBReport.care.rows).toEqual([])
    expect(tenantBReport.losses).toEqual([])
    expect(tenantBReport.readyAndExpected.rows).toEqual([])
  })
})
