import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { eq } from "drizzle-orm"

import { DEFAULT_ROLES } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  laborEntries,
  overheadMonths,
  productionBatches,
  tenants,
  wageContracts,
} from "../schema.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { createEmployee } from "../wages/employees.ts"
import { postStock } from "../stock/posting.ts"
import { createBatch, finishProduction, planBatch } from "../production/batches.ts"
import { addFilling, addSowing, cancelOperation } from "../production/operations.ts"
import { cancelCareRecord, recordCare } from "../care/records.ts"
import {
  computeBatchCost,
  getBatchCost,
  getBatchUnitCost,
} from "./batch-cost.ts"
import { CostsNotFoundError } from "./shared.ts"
import { seedBatchA, seedMaterial } from "./test-fixtures.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let B: TenantContext
let pmA: TenantContext
let viewerA: TenantContext
let accountantA: TenantContext
let stockManagerA: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([
        { name: "Pépinière A", slug: "pepiniere-a" },
        { name: "Pépinière B", slug: "pepiniere-b" },
      ])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  const tenantB = rows[1]?.id
  if (!tenantA || !tenantB) throw new Error("failed to seed tenants")

  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  B = { tenantId: tenantB, userId: "owner-b", permissions: DEFAULT_ROLES.owner }

  pmA = {
    tenantId: tenantA,
    userId: "pm-a",
    permissions: DEFAULT_ROLES.production_manager,
  }
  viewerA = {
    tenantId: tenantA,
    userId: "viewer-a",
    permissions: DEFAULT_ROLES.viewer,
  }
  accountantA = {
    tenantId: tenantA,
    userId: "accountant-a",
    permissions: DEFAULT_ROLES.accountant,
  }
  stockManagerA = {
    tenantId: tenantA,
    userId: "stock-manager-a",
    permissions: DEFAULT_ROLES.stock_manager,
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

describe("batch cost read model repository", () => {
  test("batch A cost reconciles", async () => {
    const fixture = await seedBatchA(testDb, A)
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

    // Snapshot function
    const unitCostSnapshot = await runAsTenant(testDb.db, A, null, (tx) =>
      getBatchUnitCost(tx, A, fixture.batchA.id)
    )
    expect(unitCostSnapshot).toBe(1282n)

    // computeBatchCost direct call
    const directCost = await runAsTenant(testDb.db, A, null, (tx) =>
      computeBatchCost(tx, A, fixture.batchA.id)
    )
    expect(directCost.total).toBe(6_668_000n)
  })

  test("batch B gets the other part of the care record", async () => {
    const fixture = await seedBatchA(testDb, A)
    const costB = await getBatchCost(testDb.db, A, fixture.batchB.id)

    expect(costB.components.care_materials).toBe(300_000n)
    expect(costB.components.care_labour).toBe(100_000n)
  })

  test("three-way care split keeps the centimes", async () => {
    const fixture = await seedBatchA(testDb, A)

    // Create 3 batches of 1 000 sachets each
    const c1 = await createBatch(testDb.db, A, {
      speciesId: fixture.species.id,
      sachetTypeId: fixture.sachetType.id,
      plannedSachets: 1000,
      locationId: fixture.bedLocationId,
    })
    await planBatch(testDb.db, A, c1.id)
    await addFilling(testDb.db, A, c1.id, {
      idempotencyKey: `fill-c1-${crypto.randomUUID()}`,
      opDate: "2026-10-10",
      bagMaterialId: fixture.materials.bagsId,
      bagLocationId: fixture.warehouseId,
      substrateMaterialId: fixture.materials.mixMId,
      substrateLocationId: fixture.warehouseId,
      substrateQty: "500",
      substrateUnit: "kg",
      goodSachets: 1000,
      damagedSachets: 0,
    })
    await addSowing(testDb.db, A, c1.id, {
      idempotencyKey: `sow-c1-${crypto.randomUUID()}`,
      opDate: "2026-10-11",
      sachetsSown: 1000,
      seedsPerSachet: 2,
      seedLotId: fixture.seedLot.id,
      seedLocationId: fixture.warehouseId,
    })
    await finishProduction(testDb.db, A, c1.id)

    const c2 = await createBatch(testDb.db, A, {
      speciesId: fixture.species.id,
      sachetTypeId: fixture.sachetType.id,
      plannedSachets: 1000,
      locationId: fixture.bedLocationId,
    })
    await planBatch(testDb.db, A, c2.id)
    await addFilling(testDb.db, A, c2.id, {
      idempotencyKey: `fill-c2-${crypto.randomUUID()}`,
      opDate: "2026-10-10",
      bagMaterialId: fixture.materials.bagsId,
      bagLocationId: fixture.warehouseId,
      substrateMaterialId: fixture.materials.mixMId,
      substrateLocationId: fixture.warehouseId,
      substrateQty: "500",
      substrateUnit: "kg",
      goodSachets: 1000,
      damagedSachets: 0,
    })
    await addSowing(testDb.db, A, c2.id, {
      idempotencyKey: `sow-c2-${crypto.randomUUID()}`,
      opDate: "2026-10-11",
      sachetsSown: 1000,
      seedsPerSachet: 2,
      seedLotId: fixture.seedLot.id,
      seedLocationId: fixture.warehouseId,
    })
    await finishProduction(testDb.db, A, c2.id)

    const c3 = await createBatch(testDb.db, A, {
      speciesId: fixture.species.id,
      sachetTypeId: fixture.sachetType.id,
      plannedSachets: 1000,
      locationId: fixture.bedLocationId,
    })
    await planBatch(testDb.db, A, c3.id)
    await addFilling(testDb.db, A, c3.id, {
      idempotencyKey: `fill-c3-${crypto.randomUUID()}`,
      opDate: "2026-10-10",
      bagMaterialId: fixture.materials.bagsId,
      bagLocationId: fixture.warehouseId,
      substrateMaterialId: fixture.materials.mixMId,
      substrateLocationId: fixture.warehouseId,
      substrateQty: "500",
      substrateUnit: "kg",
      goodSachets: 1000,
      damagedSachets: 0,
    })
    await addSowing(testDb.db, A, c3.id, {
      idempotencyKey: `sow-c3-${crypto.randomUUID()}`,
      opDate: "2026-10-11",
      sachetsSown: 1000,
      seedsPerSachet: 2,
      seedLotId: fixture.seedLot.id,
      seedLocationId: fixture.warehouseId,
    })
    await finishProduction(testDb.db, A, c3.id)

    // Seed a specific fertilizer material worth 100,00 DA (10 000 centimes)
    // 1 unit at 100,00 DA -> 100 000 000 micro-centimes/unit
    const fertMaterial = await seedMaterial(testDb, A.tenantId, "Split Fertilizer", "fertilizer", "unit", false)
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-split-fert-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: fertMaterial,
          locationId: fixture.warehouseId,
          qty: "10",
          unit: "unit",
          costMicro: 10_000_000_000n, // 100,00 DA per unit
        },
      ],
    })

    // Care record covering the 3 batches with 1 unit = 100,00 DA (10 000 centimes)
    await recordCare(testDb.db, A, {
      idempotencyKey: `care-c123-${crypto.randomUUID()}`,
      recordDate: "2026-10-21",
      type: "fertilization",
      batchIds: [c1.id, c2.id, c3.id],
      materials: [
        {
          materialId: fertMaterial,
          locationId: fixture.warehouseId,
          qty: "1",
          unit: "unit",
        },
      ],
    })

    // Order by batch number determines who gets the bonus centime
    const batches = [
      { id: c1.id, number: c1.number },
      { id: c2.id, number: c2.number },
      { id: c3.id, number: c3.number },
    ].sort((a, b) => a.number.localeCompare(b.number))

    const b0 = batches[0]
    const b1 = batches[1]
    const b2 = batches[2]
    if (!b0 || !b1 || !b2) throw new Error("Missing batch")

    const cost0 = await getBatchCost(testDb.db, A, b0.id)
    const cost1 = await getBatchCost(testDb.db, A, b1.id)
    const cost2 = await getBatchCost(testDb.db, A, b2.id)

    expect(cost0.components.care_materials).toBe(3334n)
    expect(cost1.components.care_materials).toBe(3333n)
    expect(cost2.components.care_materials).toBe(3333n)
  })

  test("cancelled filling nets out", async () => {
    const fixture = await seedBatchA(testDb, A)

    // Temporarily set batch A status to in_production to allow addFilling
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "in_production" })
        .where(eq(productionBatches.id, fixture.batchA.id))
    )

    // Extra filling: 100 good, 100 bags, 50 kg mix, labour 200 DA (20 000 centimes)
    const extraFilling = await addFilling(testDb.db, A, fixture.batchA.id, {
      idempotencyKey: `fill-extra-${crypto.randomUUID()}`,
      opDate: "2026-10-08",
      bagMaterialId: fixture.materials.bagsId,
      bagLocationId: fixture.warehouseId,
      substrateMaterialId: fixture.materials.mixMId,
      substrateLocationId: fixture.warehouseId,
      substrateQty: "50",
      substrateUnit: "kg",
      goodSachets: 100,
      damagedSachets: 0,
      labor: {
        perWorker: [
          {
            employeeId: fixture.w1.id,
            qtyProduced: "100",
            qtyAccepted: "100",
          },
        ],
      },
    })

    // Cancel that filling operation
    await cancelOperation(testDb.db, A, extraFilling.id, "Erreur de saisie")

    // Restore ready status
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "ready" })
        .where(eq(productionBatches.id, fixture.batchA.id))
    )

    // Batch A totals remain unchanged
    const cost = await getBatchCost(testDb.db, A, fixture.batchA.id)
    expect(cost.components.materials).toBe(3_315_000n)
    expect(cost.components.labour).toBe(1_800_000n)
    expect(cost.components.upstream_labour).toBe(348_000n)
    expect(cost.total).toBe(6_668_000n)
  })

  test("cancelled care record nets out", async () => {
    const fixture = await seedBatchA(testDb, A)

    // Extra treatment record on A (2 kg fertilizer + labour)
    const extraCare = await recordCare(testDb.db, A, {
      idempotencyKey: `care-extra-${crypto.randomUUID()}`,
      recordDate: "2026-10-22",
      type: "treatment",
      batchIds: [fixture.batchA.id],
      materials: [
        {
          materialId: fixture.materials.fertilizerId,
          locationId: fixture.warehouseId,
          qty: "2",
          unit: "kg",
        },
      ],
      labor: {
        perWorker: [{ employeeId: fixture.w2.id, qtyProduced: "1" }],
      },
    })

    // Cancel that care record
    await cancelCareRecord(testDb.db, A, extraCare.id, "Erreur de traitement")

    // Care components remain unchanged
    const cost = await getBatchCost(testDb.db, A, fixture.batchA.id)
    expect(cost.components.care_materials).toBe(450_000n)
    expect(cost.components.care_labour).toBe(150_000n)
  })

  test("draft labour is pending, not cost", async () => {
    const fixture = await seedBatchA(testDb, A)

    // Insert a draft labour entry directly linked to batch A's filling operation
    await testDb.asAdmin((admin) =>
      admin.insert(laborEntries).values({
        tenantId: A.tenantId,
        employeeId: fixture.w1.id,
        workDate: "2026-10-05",
        task: "filling",
        sourceType: "operation",
        sourceId: fixture.fillingOpA.id,
        qtyProduced: "500",
        qtyAccepted: "500",
        amount: 100_000n, // 1 000 DA
        bonus: 0n,
        paid: true,
        status: "draft",
      })
    )

    const cost = await getBatchCost(testDb.db, A, fixture.batchA.id)
    expect(cost.pendingLabour).toEqual({
      count: 1,
      amount: 100_000n,
    })
    // Approved labour remains unchanged
    expect(cost.components.labour).toBe(1_800_000n)
  })

  test("monthly worker on an operation adds nothing", async () => {
    const fixture = await seedBatchA(testDb, A)

    const monthlyWorker = await createEmployee(testDb.db, A, {
      name: "Permanent Staff Worker",
      terms: {
        payType: "monthly",
        monthlySalaryDzd: "30000",
        effectiveFrom: "2026-01-01",
      },
    })

    // Monthly worker entry recorded with amount 0 and paid = false
    await testDb.asAdmin((admin) =>
      admin.insert(laborEntries).values({
        tenantId: A.tenantId,
        employeeId: monthlyWorker.id,
        workDate: "2026-10-06",
        task: "sowing",
        sourceType: "operation",
        sourceId: fixture.sowingOpA.id,
        qtyProduced: "1000",
        qtyAccepted: "1000",
        amount: 0n,
        bonus: 0n,
        paid: false,
        status: "approved",
      })
    )

    const cost = await getBatchCost(testDb.db, A, fixture.batchA.id)
    expect(cost.components.labour).toBe(1_800_000n)
  })

  test("completed contract linked to the batch is labour", async () => {
    const fixture = await seedBatchA(testDb, A)

    // Contract 4 800,00 DA (480 000 centimes) linked to batch A, completed
    const [contract] = await testDb.asAdmin((admin) =>
      admin
        .insert(wageContracts)
        .values({
          tenantId: A.tenantId,
          employeeId: fixture.w1.id,
          description: "Travaux d'ombrage",
          agreedAmount: 480_000n,
          startDate: "2026-10-01",
          deadline: "2026-10-15",
          batchId: fixture.batchA.id,
          status: "completed",
          completedAt: new Date(),
        })
        .returning()
    )
    if (!contract) throw new Error("Failed to insert contract")

    // Open contract linked to batch A (adds nothing)
    await testDb.asAdmin((admin) =>
      admin.insert(wageContracts).values({
        tenantId: A.tenantId,
        employeeId: fixture.w1.id,
        description: "Contrat en cours",
        agreedAmount: 200_000n,
        startDate: "2026-10-16",
        deadline: "2026-10-31",
        batchId: fixture.batchA.id,
        status: "open",
      })
    )

    const cost = await getBatchCost(testDb.db, A, fixture.batchA.id)
    // Labour: 1 800 000 + 480 000 = 2 280 000 centimes
    expect(cost.components.labour).toBe(2_280_000n)
    expect(cost.contracts).toEqual([
      {
        id: contract.id,
        description: "Travaux d'ombrage",
        amount: 480_000n,
      },
    ])
  })

  test("reopened month overhead is not counted", async () => {
    const fixture = await seedBatchA(testDb, A)

    // Set the overhead month to "open"
    const monthRow = fixture.overheadMonthRow
    if (!monthRow) throw new Error("Missing overhead month")
    await testDb.asAdmin((admin) =>
      admin
        .update(overheadMonths)
        .set({ status: "open" })
        .where(eq(overheadMonths.id, monthRow.id))
    )

    const cost = await getBatchCost(testDb.db, A, fixture.batchA.id)
    expect(cost.components.overhead).toBe(0n)
    expect(cost.overheadMonths).toEqual([])
  })

  test("no approved check gives no healthy cost", async () => {
    const fixture = await seedBatchA(testDb, A)

    // Batch B has no quality checks
    const costB = await getBatchCost(testDb.db, A, fixture.batchB.id)

    expect(costB.perHealthy).toBeNull()
    expect(costB.lossEffect).toBeNull()
    expect(costB.sownSachets).toBe(4000)
    expect(costB.perSownSachet).not.toBeNull()
  })

  test("costs are hidden without permission", async () => {
    const fixture = await seedBatchA(testDb, A)

    // production_manager fails with PermissionDeniedError("reports.view.finance")
    await expect(getBatchCost(testDb.db, pmA, fixture.batchA.id)).rejects.toThrow(
      PermissionDeniedError
    )

    // viewer fails with PermissionDeniedError("reports.view.finance")
    await expect(getBatchCost(testDb.db, viewerA, fixture.batchA.id)).rejects.toThrow(
      PermissionDeniedError
    )

    // accountant succeeds
    const accountantCost = await getBatchCost(testDb.db, accountantA, fixture.batchA.id)
    expect(accountantCost.total).toBe(6_668_000n)

    // stock_manager succeeds
    const stockManagerCost = await getBatchCost(testDb.db, stockManagerA, fixture.batchA.id)
    expect(stockManagerCost.total).toBe(6_668_000n)
  })

  test("another tenant's batch is not found", async () => {
    const fixture = await seedBatchA(testDb, A)

    // Tenant B cannot see tenant A's batch
    await expect(getBatchCost(testDb.db, B, fixture.batchA.id)).rejects.toBeInstanceOf(
      CostsNotFoundError
    )
    await expect(getBatchCost(testDb.db, B, fixture.batchA.id)).rejects.toThrow(
      "errors.costs.notFound"
    )

    // Invalid UUID is not found
    await expect(getBatchCost(testDb.db, A, "not-a-uuid")).rejects.toBeInstanceOf(
      CostsNotFoundError
    )
    await expect(getBatchCost(testDb.db, A, "not-a-uuid")).rejects.toThrow(
      "errors.costs.notFound"
    )
  })
})
