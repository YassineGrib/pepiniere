import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"

import { DEFAULT_ROLES } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import { tenants } from "../schema.ts"
import { postStock } from "../stock/posting.ts"
import { recordCare } from "../care/records.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { allocateOverhead } from "./overhead.ts"
import { computeBatchCost, getBatchCost, getBatchUnitCost } from "./batch-cost.ts"
import {
  seedBatchA,
  seedMaterial,
  seedSownBatch,
  seedStandardNovemberExpenses,
} from "./test-fixtures.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([{ name: "Pépinière A", slug: `pepiniere-a-${crypto.randomUUID()}` }])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  if (!tenantA) throw new Error("failed to seed tenant")

  A = {
    tenantId: tenantA,
    userId: "owner-a",
    permissions: DEFAULT_ROLES.owner,
  }
})

afterEach(async () => {
  await testDb.close()
})

// The worked example lives in November 2026: freeze the clock after it (Date only).
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"))
})
afterAll(() => {
  vi.useRealTimers()
})

describe("AC-09 costing integration", () => {
  test("AC-09 batch shows materials, labour and overhead", async () => {
    // 1. Batch A and B fixture without pre-computed overhead
    const fixture = await seedBatchA(testDb, A, { skipOverhead: true })

    // 2. Extra batch C: 2 000 sachets closed 2026-11-10 seeded by seedSownBatch
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00011",
      sachets: 2000,
      sowDate: "2026-09-01",
      status: "closed",
      closedAt: new Date("2026-11-10T12:00:00+01:00"),
    })

    // 3. Real November expenses: pool 12 100,00 DA = 1 210 000n centimes
    await seedStandardNovemberExpenses(testDb, A)

    // 4. Real overhead allocation for November 2026
    const allocated = await allocateOverhead(testDb.db, A, { month: "2026-11" })
    expect(allocated.month).toBe("2026-11")
    expect(allocated.status).toBe("allocated")
    expect(allocated.method).toBe("per_sachet")
    expect(allocated.pool).toBe(1_210_000n)

    // 5. Query batch A cost through read model repository
    const cost = await getBatchCost(testDb.db, A, fixture.batchA.id)

    // Components reconciliation (spec §4.5, Review Focus 2)
    expect(cost.components.materials).toBe(3_315_000n)
    expect(cost.components.care_materials).toBe(450_000n)
    expect(cost.components.labour).toBe(1_800_000n)
    expect(cost.components.care_labour).toBe(150_000n)
    expect(cost.components.upstream_labour).toBe(348_000n)
    expect(cost.components.overhead).toBe(605_000n)

    // Total = 66 680,00 DA = 6 668 000 centimes
    expect(cost.total).toBe(6_668_000n)

    // Stages running total (substrate -> filling -> sowing -> care -> overhead)
    expect(cost.stages).toHaveLength(5)
    expect(cost.stages[0]).toEqual({
      stage: "substrate",
      amount: 348_000n,
      cumulative: 348_000n,
    })
    expect(cost.stages[1]).toEqual({
      stage: "filling",
      amount: 3_315_000n,
      cumulative: 3_663_000n,
    })
    expect(cost.stages[2]).toEqual({
      stage: "sowing",
      amount: 1_800_000n,
      cumulative: 5_463_000n,
    })
    expect(cost.stages[3]).toEqual({
      stage: "care",
      amount: 600_000n,
      cumulative: 6_063_000n,
    })
    expect(cost.stages[4]).toEqual({
      stage: "overhead",
      amount: 605_000n,
      cumulative: 6_668_000n,
    })

    // Sown sachets and unit costs
    expect(cost.sownSachets).toBe(6000)
    expect(cost.healthy).toBe(5200)
    expect(cost.perSownSachet).toBe(1111n)
    expect(cost.perHealthy).toBe(1282n)
    expect(cost.lossEffect).toBe(171n)

    // Internal helper taking tx (wrapped in runAsTenant)
    const unitCostSnapshot = await runAsTenant(testDb.db, A, null, (tx) =>
      getBatchUnitCost(tx, A, fixture.batchA.id)
    )
    expect(unitCostSnapshot).toBe(1282n)

    const directCost = await runAsTenant(testDb.db, A, null, (tx) =>
      computeBatchCost(tx, A, fixture.batchA.id)
    )
    expect(directCost.total).toBe(6_668_000n)
  })

  test("late care raises the live cost only", async () => {
    // 1. Seed exact AC-09 state
    const fixture = await seedBatchA(testDb, A, { skipOverhead: true })
    await seedSownBatch(testDb, A, {
      number: "NUR-2026-00011",
      sachets: 2000,
      sowDate: "2026-09-01",
      status: "closed",
      closedAt: new Date("2026-11-10T12:00:00+01:00"),
    })
    await seedStandardNovemberExpenses(testDb, A)
    await allocateOverhead(testDb.db, A, { month: "2026-11" })

    // 2. Caller freezes the unit cost before (e.g. for dispatch snapshot)
    const frozenUnitCost = await runAsTenant(testDb.db, A, null, (tx) =>
      getBatchUnitCost(tx, A, fixture.batchA.id)
    )
    expect(frozenUnitCost).toBe(1282n)

    // 3. Late care record on A alone worth 520,00 DA (52 000 centimes = 52_000_000_000 micro-centimes)
    const lateCareMat = await seedMaterial(
      testDb,
      A.tenantId,
      "Late Care Treatment",
      "fertilizer",
      "unit",
      false
    )
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-late-care-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: lateCareMat,
          locationId: fixture.warehouseId,
          qty: "10",
          unit: "unit",
          costMicro: 52_000_000_000n, // 520,00 DA per unit
        },
      ],
    })

    await recordCare(testDb.db, A, {
      idempotencyKey: `care-late-${crypto.randomUUID()}`,
      recordDate: "2026-11-20",
      type: "treatment",
      batchIds: [fixture.batchA.id],
      materials: [
        {
          materialId: lateCareMat,
          locationId: fixture.warehouseId,
          qty: "1",
          unit: "unit",
        },
      ],
    })

    // 4. Live unit cost after the care record: 6 720 000 / 5 200 = 1 292n centimes
    const liveUnitCost = await runAsTenant(testDb.db, A, null, (tx) =>
      getBatchUnitCost(tx, A, fixture.batchA.id)
    )
    expect(liveUnitCost).toBe(1292n)

    // The earlier frozen value remains unchanged
    expect(frozenUnitCost).toBe(1282n)

    // Verify batch cost details
    const liveCost = await getBatchCost(testDb.db, A, fixture.batchA.id)
    expect(liveCost.total).toBe(6_720_000n)
    expect(liveCost.components.care_materials).toBe(450_000n + 52_000n)
    expect(liveCost.perHealthy).toBe(1292n)
  })
})
