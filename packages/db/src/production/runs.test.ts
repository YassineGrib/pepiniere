import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { and, eq } from "drizzle-orm"

import {
  DEFAULT_ROLES,
  ValidationError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  materialLots,
  materials,
  soilRecipeItems,
  soilRecipes,
  stockBalances,
  stockLocations,
  stockMovements,
  tenantPolicies,
  tenants,
} from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import { postStock, reverseStock } from "../stock/posting.ts"
import {
  approveRun,
  cancelRun,
  createMixingRun,
  createSievingRun,
  getRun,
  listRuns,
  rejectRun,
} from "./runs.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let viewerA: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([{ name: "Pépinière A", slug: "pepiniere-a" }])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  if (!tenantA) throw new Error("failed to seed tenant")

  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  viewerA = {
    tenantId: tenantA,
    userId: "viewer-a",
    permissions: DEFAULT_ROLES.viewer,
  }
})

afterEach(async () => {
  await testDb.close()
})

async function seedMaterial(
  tenantId: string,
  name: string,
  baseUnit: string = "g",
  tracksLots = false,
  tracksExpiry = false
): Promise<string> {
  return testDb.asAdmin(async (admin) => {
    const [mat] = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `${name}-${crypto.randomUUID()}`,
        category: "soil",
        baseUnit,
        tracksLots,
        tracksExpiry,
      })
      .returning({ id: materials.id })
    if (!mat) throw new Error("Failed to seed material")
    return mat.id
  })
}

async function seedLocation(tenantId: string, name = "Warehouse"): Promise<string> {
  return testDb.asAdmin(async (admin) => {
    const [loc] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `${name}-${crypto.randomUUID()}`,
        type: "warehouse",
      })
      .returning({ id: stockLocations.id })
    if (!loc) throw new Error("Failed to seed location")
    return loc.id
  })
}

async function seedRecipe(
  tenantId: string,
  name: string,
  items: { materialId: string; quantityG: number }[],
  expectedLossPct = 5
): Promise<string> {
  return testDb.asAdmin(async (admin) => {
    const [recipe] = await admin
      .insert(soilRecipes)
      .values({
        tenantId,
        name: `${name}-${crypto.randomUUID()}`,
        version: 1,
        status: "approved",
        fertilizerStage: "initial",
        expectedLossPct,
        approvedAt: new Date(),
        approvedBy: "owner",
      })
      .returning({ id: soilRecipes.id })
    if (!recipe) throw new Error("Failed to seed recipe")

    if (items.length > 0) {
      await admin.insert(soilRecipeItems).values(
        items.map((it, idx) => ({
          tenantId,
          recipeId: recipe.id,
          materialId: it.materialId,
          quantityG: it.quantityG,
          position: idx + 1,
        }))
      )
    }
    return recipe.id
  })
}

describe("production runs repository", () => {
  test("sieving output carries the input value", async () => {
    const rawSoilId = await seedMaterial(A.tenantId, "Raw Soil", "g")
    const sievedSoilId = await seedMaterial(A.tenantId, "Sieved Soil", "g")
    const locationId = await seedLocation(A.tenantId, "Hangar")

    // 1 000 kg raw soil opened at 5 000 DZD/t i.e. 0.5 centime/g = costMicro 500 000
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: rawSoilId,
          locationId,
          qty: "1000",
          unit: "kg",
          costMicro: 500_000n,
        },
      ],
    })

    // Usable 850 kg
    const run = await createSievingRun(testDb.db, A, {
      idempotencyKey: `run-sieve-${crypto.randomUUID()}`,
      runDate: "2026-10-13",
      inputs: [
        {
          materialId: rawSoilId,
          locationId,
          qty: "1000",
          unit: "kg",
        },
      ],
      outputMaterialId: sievedSoilId,
      outputLocationId: locationId,
      usableQty: "850",
      usableUnit: "kg",
    })

    expect(run.status).toBe("posted")
    expect(run.number).toMatch(/^RUN-2026-\d{5}$/)

    const detail = await getRun(testDb.db, A, run.id)
    expect(detail.status).toBe("posted")
    expect(detail.outputQty).toBe("850000.000")
    expect(detail.wasteQty).toBe("150000.000")
    expect(detail.outputLot).not.toBeNull()
    const outputLotId = detail.outputLot?.id
    if (!outputLotId) throw new Error("Missing output lot id")

    // Output lot unit_cost 0.588235
    const [outputLot] = await testDb.asAdmin((admin) =>
      admin.select().from(materialLots).where(eq(materialLots.id, outputLotId))
    )
    expect(outputLot?.unitCost).toBe("0.588235")

    // Output movement value within 1 centime of 500 000
    const inGroupId = detail.inGroupId
    if (!inGroupId) throw new Error("Missing inGroupId")
    const [inMovement] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(stockMovements)
        .where(
          and(
            eq(stockMovements.groupId, inGroupId),
            eq(stockMovements.type, "production_in")
          )
        )
    )
    if (!inMovement) throw new Error("Missing in movement")
    expect(Math.abs(Number(inMovement.value) - 500_000)).toBeLessThanOrEqual(1)

    // Viewer with costs sees totalValue and unitCostMicro
    expect(detail.totalValue).toBe("500000")
    expect(detail.unitCostMicro).toBe("588235")
  })

  test("over-consumption follows the policy", async () => {
    const soilId = await seedMaterial(A.tenantId, "Soil", "g")
    const sandId = await seedMaterial(A.tenantId, "Sand", "g")
    const substrateId = await seedMaterial(A.tenantId, "Substrate", "g")
    const locationId = await seedLocation(A.tenantId, "Yard")

    // Recipe: 60 kg Soil + 40 kg Sand. 5% expected loss.
    const recipeId = await seedRecipe(
      A.tenantId,
      "Standard Mix",
      [
        { materialId: soilId, quantityG: 60_000 },
        { materialId: sandId, quantityG: 40_000 },
      ],
      5
    )

    // Seed stock of ingredients: 500 kg each
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-soil-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: soilId,
          locationId,
          qty: "500",
          unit: "kg",
          costMicro: 1_000_000n,
        },
      ],
    })
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-sand-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: sandId,
          locationId,
          qty: "500",
          unit: "kg",
          costMicro: 1_000_000n,
        },
      ],
    })

    // Batch size 100 kg. Expected Soil = 60 kg, Sand = 40 kg.
    // Batch size 100 kg. Expected Soil = 60 kg, Sand = 40 kg.
    // Over-consumption: Soil 65 kg (> 60 kg).
    const makeOverConsumptionPayload = () => ({
      idempotencyKey: `run-over-${crypto.randomUUID()}`,
      runDate: "2026-10-13",
      recipeId,
      batchSize: "100",
      batchSizeUnit: "kg",
      inputs: [
        {
          materialId: soilId,
          locationId,
          qty: "65",
          unit: "kg",
        },
        {
          materialId: sandId,
          locationId,
          qty: "40",
          unit: "kg",
        },
      ],
      outputMaterialId: substrateId,
      outputLocationId: locationId,
    })

    // 1. Policy "block" -> throws ValidationError errors.production.overConsumptionBlocked
    await testDb.asAdmin((admin) =>
      admin
        .insert(tenantPolicies)
        .values({
          tenantId: A.tenantId,
          key: "production.over_consumption",
          value: "block",
        })
        .onConflictDoUpdate({
          target: [tenantPolicies.tenantId, tenantPolicies.key],
          set: { value: "block" },
        })
    )

    let blockError: unknown = null
    try {
      await createMixingRun(testDb.db, A, makeOverConsumptionPayload())
    } catch (err) {
      blockError = err
    }
    expect(blockError).toBeInstanceOf(ValidationError)
    expect((blockError as ValidationError).fieldErrors.inputs).toBe(
      "errors.production.overConsumptionBlocked"
    )

    // 2. Policy "allow" -> posts immediately
    await testDb.asAdmin((admin) =>
      admin
        .insert(tenantPolicies)
        .values({
          tenantId: A.tenantId,
          key: "production.over_consumption",
          value: "allow",
        })
        .onConflictDoUpdate({
          target: [tenantPolicies.tenantId, tenantPolicies.key],
          set: { value: "allow" },
        })
    )

    const runAllow = await createMixingRun(testDb.db, A, makeOverConsumptionPayload())
    expect(runAllow.status).toBe("posted")

    const detailAllow = await getRun(testDb.db, A, runAllow.id)
    expect(detailAllow.status).toBe("posted")
    expect(detailAllow.overConsumption).toBe(true)
    expect(detailAllow.outGroupId).not.toBeNull()
    expect(detailAllow.inGroupId).not.toBeNull()

    // 3. Policy "needs_approval" -> pending with NO movements -> approve posts
    await testDb.asAdmin((admin) =>
      admin
        .insert(tenantPolicies)
        .values({
          tenantId: A.tenantId,
          key: "production.over_consumption",
          value: "needs_approval",
        })
        .onConflictDoUpdate({
          target: [tenantPolicies.tenantId, tenantPolicies.key],
          set: { value: "needs_approval" },
        })
    )

    const runPending = await createMixingRun(testDb.db, A, makeOverConsumptionPayload())
    expect(runPending.status).toBe("pending_approval")

    // No stock movements posted for runPending
    const mvs = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(stockMovements)
        .where(eq(stockMovements.refId, runPending.id))
    )
    expect(mvs).toHaveLength(0)

    // Approve posts the pending run
    const approveRes = await approveRun(testDb.db, A, runPending.id)
    expect(approveRes.status).toBe("posted")

    const detailApproved = await getRun(testDb.db, A, runPending.id)
    expect(detailApproved.status).toBe("posted")
    expect(detailApproved.outGroupId).not.toBeNull()
    expect(detailApproved.inGroupId).not.toBeNull()
    expect(detailApproved.outputLot).not.toBeNull()

    // 4. Reject cancels the pending run
    const runToReject = await createMixingRun(testDb.db, A, makeOverConsumptionPayload())
    expect(runToReject.status).toBe("pending_approval")

    const rejectRes = await rejectRun(
      testDb.db,
      A,
      runToReject.id,
      "Exceeded budget allowance"
    )
    expect(rejectRes.status).toBe("cancelled")

    const detailRejected = await getRun(testDb.db, A, runToReject.id)
    expect(detailRejected.status).toBe("cancelled")
    expect(detailRejected.cancelReason).toBe("Exceeded budget allowance")
  })

  test("run cancel refused when output consumed", async () => {
    const rawSoilId = await seedMaterial(A.tenantId, "Raw Soil", "g")
    const sievedSoilId = await seedMaterial(A.tenantId, "Sieved Soil", "g")
    const locationId = await seedLocation(A.tenantId, "Depot")

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-raw-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: rawSoilId,
          locationId,
          qty: "1000",
          unit: "kg",
          costMicro: 500_000n,
        },
      ],
    })

    const run = await createSievingRun(testDb.db, A, {
      idempotencyKey: `run-sieve-${crypto.randomUUID()}`,
      runDate: "2026-10-13",
      inputs: [
        {
          materialId: rawSoilId,
          locationId,
          qty: "1000",
          unit: "kg",
        },
      ],
      outputMaterialId: sievedSoilId,
      outputLocationId: locationId,
      usableQty: "850",
      usableUnit: "kg",
    })
    expect(run.status).toBe("posted")

    // Issue part of the output (100 kg out of 850 kg)
    const issueRes = await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-consume-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: sievedSoilId,
          locationId,
          qty: "100",
          unit: "kg",
        },
      ],
    })
    expect(issueRes.movementIds).toHaveLength(1)

    // Attempting to cancelRun now fails because output was partially consumed
    let cancelError: unknown = null
    try {
      await cancelRun(testDb.db, A, run.id, "Cancel attempt while consumed")
    } catch (err) {
      cancelError = err
    }
    expect(cancelError).toBeInstanceOf(ValidationError)
    expect((cancelError as ValidationError).fieldErrors.movementId).toBe(
      "errors.stock.insufficient"
    )

    // Verify run is still posted
    const detailAfterFailedCancel = await getRun(testDb.db, A, run.id)
    expect(detailAfterFailedCancel.status).toBe("posted")

    // Reverse the issue movement
    const issueMovementId = issueRes.movementIds[0]
    if (!issueMovementId) throw new Error("Missing issue movement id")
    await reverseStock(testDb.db, A, issueMovementId, "Restoring stock for run cancel")

    // Now cancelRun succeeds
    const cancelRes = await cancelRun(testDb.db, A, run.id, "Valid cancel after reversal")
    expect(cancelRes.status).toBe("cancelled")

    const detailCancelled = await getRun(testDb.db, A, run.id)
    expect(detailCancelled.status).toBe("cancelled")
    expect(detailCancelled.cancelReason).toBe("Valid cancel after reversal")
  })

  test("mixing scales the recipe to the batch size", async () => {
    const soilId = await seedMaterial(A.tenantId, "Soil", "g")
    const sandId = await seedMaterial(A.tenantId, "Sand", "g")
    const substrateId = await seedMaterial(A.tenantId, "Substrate", "g")
    const locationId = await seedLocation(A.tenantId, "Station")

    // Recipe: 60 kg Soil + 40 kg Sand = 100 kg recipe. 5% expected loss.
    const recipeId = await seedRecipe(
      A.tenantId,
      "Formula A",
      [
        { materialId: soilId, quantityG: 60_000 },
        { materialId: sandId, quantityG: 40_000 },
      ],
      5
    )

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-soil-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: soilId,
          locationId,
          qty: "500",
          unit: "kg",
          costMicro: 1_000_000n,
        },
      ],
    })
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-sand-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: sandId,
          locationId,
          qty: "500",
          unit: "kg",
          costMicro: 1_000_000n,
        },
      ],
    })

    // Batch size 250 kg.
    // Expected Soil = 60/100 * 250 = 150 kg (150 000 g).
    // Expected Sand = 40/100 * 250 = 100 kg (100 000 g).
    const run = await createMixingRun(testDb.db, A, {
      idempotencyKey: `run-mix-${crypto.randomUUID()}`,
      recipeId,
      batchSize: "250",
      batchSizeUnit: "kg",
      runDate: "2026-10-13",
      inputs: [
        {
          materialId: soilId,
          locationId,
          qty: "150",
          unit: "kg",
        },
        {
          materialId: sandId,
          locationId,
          qty: "100",
          unit: "kg",
        },
      ],
      outputMaterialId: substrateId,
      outputLocationId: locationId,
    })

    expect(run.status).toBe("posted")

    const detail = await getRun(testDb.db, A, run.id)
    expect(detail.status).toBe("posted")

    const soilInput = detail.inputs.find((inp) => inp.materialId === soilId)
    const sandInput = detail.inputs.find((inp) => inp.materialId === sandId)

    expect(soilInput).toBeDefined()
    expect(soilInput?.qty).toBe("150000.000")
    expect(soilInput?.expectedQty).toBe("150000.000")

    expect(sandInput).toBeDefined()
    expect(sandInput?.qty).toBe("100000.000")
    expect(sandInput?.expectedQty).toBe("100000.000")

    // Default output after 5% loss = 250 * 0.95 = 237.5 kg = 237500 g
    expect(detail.outputQty).toBe("237500.000")
    expect(detail.wasteQty).toBe("12500.000")
  })

  test("approve posts with the stock as it is now", async () => {
    const soilId = await seedMaterial(A.tenantId, "Soil", "g")
    const sandId = await seedMaterial(A.tenantId, "Sand", "g")
    const substrateId = await seedMaterial(A.tenantId, "Substrate", "g")
    const locationId = await seedLocation(A.tenantId, "Silo")

    const recipeId = await seedRecipe(
      A.tenantId,
      "Mix Policy",
      [
        { materialId: soilId, quantityG: 60_000 },
        { materialId: sandId, quantityG: 40_000 },
      ],
      5
    )

    // Set policy to needs_approval
    await testDb.asAdmin((admin) =>
      admin
        .insert(tenantPolicies)
        .values({
          tenantId: A.tenantId,
          key: "production.over_consumption",
          value: "needs_approval",
        })
        .onConflictDoUpdate({
          target: [tenantPolicies.tenantId, tenantPolicies.key],
          set: { value: "needs_approval" },
        })
    )

    // Initial stock: 100 kg Soil, 100 kg Sand
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-soil-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: soilId,
          locationId,
          qty: "100",
          unit: "kg",
          costMicro: 1_000_000n,
        },
      ],
    })
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-sand-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: sandId,
          locationId,
          qty: "100",
          unit: "kg",
          costMicro: 1_000_000n,
        },
      ],
    })

    // Create mixing run requiring 80 kg Soil (over-consumption: expected is 60 kg)
    const run = await createMixingRun(testDb.db, A, {
      idempotencyKey: `run-mix-${crypto.randomUUID()}`,
      recipeId,
      batchSize: "100",
      batchSizeUnit: "kg",
      runDate: "2026-10-13",
      inputs: [
        {
          materialId: soilId,
          locationId,
          qty: "80",
          unit: "kg",
        },
        {
          materialId: sandId,
          locationId,
          qty: "40",
          unit: "kg",
        },
      ],
      outputMaterialId: substrateId,
      outputLocationId: locationId,
    })
    expect(run.status).toBe("pending_approval")

    // Consume 50 kg of Soil meanwhile -> on-hand is now 50 kg (< 80 kg required)
    await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-soil-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: soilId,
          locationId,
          qty: "50",
          unit: "kg",
        },
      ],
    })

    // approveRun fails due to insufficient stock
    let approveError: unknown = null
    try {
      await approveRun(testDb.db, A, run.id)
    } catch (err) {
      approveError = err
    }
    expect(approveError).toBeInstanceOf(ValidationError)
    expect((approveError as ValidationError).fieldErrors["inputs.0.qty"]).toBe(
      "errors.stock.insufficient"
    )

    // Run stays pending_approval
    const detailPending = await getRun(testDb.db, A, run.id)
    expect(detailPending.status).toBe("pending_approval")

    // Replenish stock by opening 100 kg of Soil
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-soil-replenish-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: soilId,
          locationId,
          qty: "100",
          unit: "kg",
          costMicro: 1_000_000n,
        },
      ],
    })

    // Now approveRun succeeds with the stock as it is now
    const approveRes = await approveRun(testDb.db, A, run.id)
    expect(approveRes.status).toBe("posted")

    const detailPosted = await getRun(testDb.db, A, run.id)
    expect(detailPosted.status).toBe("posted")
    expect(detailPosted.outputLot).not.toBeNull()
  })

  test("viewer cannot create runs", async () => {
    const rawSoilId = await seedMaterial(A.tenantId, "Raw Soil", "g")
    const sievedSoilId = await seedMaterial(A.tenantId, "Sieved Soil", "g")
    const locationId = await seedLocation(A.tenantId, "Hangar")

    // Viewer fails to create sieving run
    let sievingError: unknown = null
    try {
      await createSievingRun(testDb.db, viewerA, {
        idempotencyKey: `run-viewer-sieve-${crypto.randomUUID()}`,
        runDate: "2026-10-13",
        inputs: [
          {
            materialId: rawSoilId,
            locationId,
            qty: "100",
            unit: "kg",
          },
        ],
        outputMaterialId: sievedSoilId,
        outputLocationId: locationId,
        usableQty: "85",
        usableUnit: "kg",
      })
    } catch (err) {
      sievingError = err
    }
    expect(sievingError).toBeInstanceOf(PermissionDeniedError)
    expect((sievingError as PermissionDeniedError).permission).toBe("batch.create")

    // Viewer fails to create mixing run
    const recipeId = await seedRecipe(
      A.tenantId,
      "Test Mix",
      [{ materialId: rawSoilId, quantityG: 100_000 }],
      0
    )

    let mixingError: unknown = null
    try {
      await createMixingRun(testDb.db, viewerA, {
        idempotencyKey: `run-viewer-mix-${crypto.randomUUID()}`,
        recipeId,
        batchSize: "100",
        batchSizeUnit: "kg",
        runDate: "2026-10-13",
        inputs: [
          {
            materialId: rawSoilId,
            locationId,
            qty: "100",
            unit: "kg",
          },
        ],
        outputMaterialId: sievedSoilId,
        outputLocationId: locationId,
      })
    } catch (err) {
      mixingError = err
    }
    expect(mixingError).toBeInstanceOf(PermissionDeniedError)
    expect((mixingError as PermissionDeniedError).permission).toBe("batch.create")

    // Owner creates a run
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-raw-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: rawSoilId,
          locationId,
          qty: "100",
          unit: "kg",
          costMicro: 500_000n,
        },
      ],
    })

    const run = await createSievingRun(testDb.db, A, {
      idempotencyKey: `run-owner-sieve-${crypto.randomUUID()}`,
      runDate: "2026-10-13",
      inputs: [
        {
          materialId: rawSoilId,
          locationId,
          qty: "100",
          unit: "kg",
        },
      ],
      outputMaterialId: sievedSoilId,
      outputLocationId: locationId,
      usableQty: "85",
      usableUnit: "kg",
    })

    // Viewer can list runs
    const list = await listRuns(testDb.db, viewerA)
    expect(list.some((r) => r.id === run.id)).toBe(true)

    // Viewer can get run, but costs are hidden (null)
    const detailViewer = await getRun(testDb.db, viewerA, run.id)
    expect(detailViewer.id).toBe(run.id)
    expect(detailViewer.totalValue).toBeNull()
    expect(detailViewer.unitCostMicro).toBeNull()

    // Owner can see costs
    const detailOwner = await getRun(testDb.db, A, run.id)
    expect(detailOwner.totalValue).not.toBeNull()
    expect(detailOwner.unitCostMicro).not.toBeNull()
  })

  test("R3: mixing run into tracksLots + tracksExpiry output material posts and creates an auto lot", async () => {
    const soilId = await seedMaterial(A.tenantId, "Soil R3", "g")
    const sandId = await seedMaterial(A.tenantId, "Sand R3", "g")
    const trackedOutputId = await seedMaterial(A.tenantId, "Tracked Output", "g", true, true)
    const locationId = await seedLocation(A.tenantId, "Yard R3")

    const recipeId = await seedRecipe(
      A.tenantId,
      "Formula R3",
      [
        { materialId: soilId, quantityG: 60_000 },
        { materialId: sandId, quantityG: 40_000 },
      ],
      0
    )

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-soil-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: soilId,
          locationId,
          qty: "100",
          unit: "kg",
          costMicro: 1_000_000n,
        },
      ],
    })
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-sand-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: sandId,
          locationId,
          qty: "100",
          unit: "kg",
          costMicro: 1_000_000n,
        },
      ],
    })

    const run = await createMixingRun(testDb.db, A, {
      idempotencyKey: `run-mix-r3-${crypto.randomUUID()}`,
      recipeId,
      batchSize: "100",
      batchSizeUnit: "kg",
      runDate: "2026-10-13",
      inputs: [
        {
          materialId: soilId,
          locationId,
          qty: "60",
          unit: "kg",
        },
        {
          materialId: sandId,
          locationId,
          qty: "40",
          unit: "kg",
        },
      ],
      outputMaterialId: trackedOutputId,
      outputLocationId: locationId,
    })

    expect(run.status).toBe("posted")
    const detail = await getRun(testDb.db, A, run.id)
    expect(detail.outputLot).not.toBeNull()
    expect(detail.outputLot?.lotCode).toMatch(/^AUTO-\d{8}-\d+$/)

    const [lotRow] = await testDb.asAdmin((admin) =>
      admin.select().from(materialLots).where(eq(materialLots.id, detail.outputLot!.id))
    )
    expect(lotRow?.isAuto).toBe(true)
  })

  test("R4: sieving with more input than in stock maps to inputs.0.qty = errors.stock.insufficient with params.available", async () => {
    const rawSoilId = await seedMaterial(A.tenantId, "Raw Soil R4", "g")
    const sievedSoilId = await seedMaterial(A.tenantId, "Sieved Soil R4", "g")
    const locationId = await seedLocation(A.tenantId, "Hangar R4")

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-raw-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: rawSoilId,
          locationId,
          qty: "500",
          unit: "kg",
          costMicro: 500_000n,
        },
      ],
    })

    let err: unknown = null
    try {
      await createSievingRun(testDb.db, A, {
        idempotencyKey: `run-sieve-r4-${crypto.randomUUID()}`,
        runDate: "2026-10-13",
        inputs: [
          {
            materialId: rawSoilId,
            locationId,
            qty: "1000",
            unit: "kg",
          },
        ],
        outputMaterialId: sievedSoilId,
        outputLocationId: locationId,
        usableQty: "400",
        usableUnit: "kg",
      })
    } catch (e) {
      err = e
    }

    expect(err).toBeInstanceOf(ValidationError)
    const valErr = err as ValidationError
    expect(valErr.fieldErrors["inputs.0.qty"]).toBe("errors.stock.insufficient")
    expect(valErr.params?.available).toBe("500000.000")
  })

  test("R7: client idempotency for creations: same key twice returns existing run and consumes stock once", async () => {
    const rawSoilId = await seedMaterial(A.tenantId, "Raw Soil R7", "g")
    const sievedSoilId = await seedMaterial(A.tenantId, "Sieved Soil R7", "g")
    const locationId = await seedLocation(A.tenantId, "Depot R7")

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-r7-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: rawSoilId,
          locationId,
          qty: "1000",
          unit: "kg",
          costMicro: 500_000n,
        },
      ],
    })

    const idempotencyKey = `idem-run-${crypto.randomUUID()}`
    const payload = {
      idempotencyKey,
      runDate: "2026-10-13",
      inputs: [
        {
          materialId: rawSoilId,
          locationId,
          qty: "200",
          unit: "kg",
        },
      ],
      outputMaterialId: sievedSoilId,
      outputLocationId: locationId,
      usableQty: "150",
      usableUnit: "kg",
    }

    const run1 = await createSievingRun(testDb.db, A, payload)
    const run2 = await createSievingRun(testDb.db, A, payload)

    expect(run1.id).toBe(run2.id)
    expect(run1.number).toBe(run2.number)

    // Verify stock consumed only once: 1000 - 200 = 800 kg remaining
    const [balance] = await testDb.asAdmin((admin) =>
      admin.select().from(stockBalances).where(eq(stockBalances.materialId, rawSoilId))
    )
    expect(balance?.onHand).toBe("800000.000")
  })

  test("R9: approveRun posts with batch.approve alone", async () => {
    const soilId = await seedMaterial(A.tenantId, "Soil R9", "g")
    const sandId = await seedMaterial(A.tenantId, "Sand R9", "g")
    const substrateId = await seedMaterial(A.tenantId, "Substrate R9", "g")
    const locationId = await seedLocation(A.tenantId, "Silo R9")

    const recipeId = await seedRecipe(
      A.tenantId,
      "Mix R9",
      [
        { materialId: soilId, quantityG: 60_000 },
        { materialId: sandId, quantityG: 40_000 },
      ],
      0
    )

    // Set policy to needs_approval
    await testDb.asAdmin((admin) =>
      admin
        .insert(tenantPolicies)
        .values({
          tenantId: A.tenantId,
          key: "production.over_consumption",
          value: "needs_approval",
        })
        .onConflictDoUpdate({
          target: [tenantPolicies.tenantId, tenantPolicies.key],
          set: { value: "needs_approval" },
        })
    )

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-soil-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: soilId,
          locationId,
          qty: "100",
          unit: "kg",
          costMicro: 1_000_000n,
        },
      ],
    })
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-sand-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: sandId,
          locationId,
          qty: "100",
          unit: "kg",
          costMicro: 1_000_000n,
        },
      ],
    })

    // Create over-consumption run (expected 60 soil, actual 70 soil)
    const run = await createMixingRun(testDb.db, A, {
      idempotencyKey: `run-mix-r9-${crypto.randomUUID()}`,
      recipeId,
      batchSize: "100",
      batchSizeUnit: "kg",
      runDate: "2026-10-13",
      inputs: [
        {
          materialId: soilId,
          locationId,
          qty: "70",
          unit: "kg",
        },
        {
          materialId: sandId,
          locationId,
          qty: "40",
          unit: "kg",
        },
      ],
      outputMaterialId: substrateId,
      outputLocationId: locationId,
    })
    expect(run.status).toBe("pending_approval")

    // Custom ctx with batch.approve alone (no batch.create)
    const approverAlone: TenantContext = {
      tenantId: A.tenantId,
      userId: "approver-alone",
      permissions: ["batch.approve", "reports.view.production"],
    }

    const approved = await approveRun(testDb.db, approverAlone, run.id)
    expect(approved.status).toBe("posted")

    const detail = await getRun(testDb.db, approverAlone, run.id)
    expect(detail.status).toBe("posted")
    expect(detail.approvedBy).toBe("approver-alone")
  })
})
