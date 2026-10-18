import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { and, eq } from "drizzle-orm"

import {
  DEFAULT_ROLES,
  parseScaled,
  QTY_SCALE,
  NotFoundError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  careProgramSteps,
  carePrograms,
  careSchedules,
  germinationCounts,
  materials,
  nurseryStock,
  nurseryStockMovements,
  productionBatches,
  productionRuns,
  qualityChecks,
  sachetTypes,
  seedProfiles,
  soilRecipes,
  stockBalances,
  stockLocations,
  stockMovements,
  tenants,
  treeSpecies,
  wageRules,
} from "../schema.ts"
import { createEmployee } from "../wages/employees.ts"
import { approveLaborEntries, listLaborEntries } from "../wages/labor.ts"
import { getPieceBalance } from "../wages/piece.ts"
import { postStock } from "../stock/posting.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import {
  BatchHasReservationsError,
  BatchNoSowingError,
  BatchNotEmptyError,
  cancelBatch,
  closeBatch,
  createBatch,
  finishProduction,
  getBatch,
  listBatches,
  planBatch,
  updateBatch,
} from "./batches.ts"
import { addFilling, addSowing } from "./operations.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let approverA: TenantContext
let creatorA: TenantContext
let viewerA: TenantContext
let B: TenantContext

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
  approverA = {
    tenantId: tenantA,
    userId: "approver-a",
    permissions: ["batch.approve", "reports.view.production"],
  }
  creatorA = {
    tenantId: tenantA,
    userId: "creator-a",
    permissions: ["batch.create", "reports.view.production"],
  }
  viewerA = {
    tenantId: tenantA,
    userId: "viewer-a",
    permissions: DEFAULT_ROLES.viewer,
  }
  B = { tenantId: tenantB, userId: "owner-b", permissions: DEFAULT_ROLES.owner }
})

afterEach(async () => {
  await testDb.close()
})

async function seedPrerequisites(tenantId: string, ctxOwner: TenantContext) {
  return testDb.asAdmin(async (admin) => {
    const [species] = await admin
      .insert(treeSpecies)
      .values({
        tenantId,
        nameAr: "صنوبر حلبي",
        nameFr: "Pin d'Alep",
        scientificName: "Pinus halepensis",
        category: "conifer",
        active: true,
      })
      .returning({ id: treeSpecies.id })
    if (!species) throw new Error("Failed to insert species")

    const [profile] = await admin
      .insert(seedProfiles)
      .values({
        tenantId,
        speciesId: species.id,
        seedsPerKg: 12000,
        seedsPerSachet: 2,
        expectedGerminationPct: 85,
        pretreatment: "soak",
        germinationDays: 14,
        thinningRule: "keep_one",
        active: true,
      })
      .returning({ id: seedProfiles.id })
    if (!profile) throw new Error("Failed to insert profile")

    const [sachetType] = await admin
      .insert(sachetTypes)
      .values({
        tenantId,
        code: `ST-${crypto.randomUUID().slice(0, 8)}`,
        name: "Sachet standard 1.5kg",
        fillWeightG: 1500,
        active: true,
      })
      .returning({ id: sachetTypes.id })
    if (!sachetType) throw new Error("Failed to insert sachetType")

    const [depot] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `Hangar-${crypto.randomUUID().slice(0, 8)}`,
        type: "warehouse",
        active: true,
      })
      .returning({ id: stockLocations.id })
    if (!depot) throw new Error("Failed to insert depot")

    const [bagMat] = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `Sachets polyéthylène-${crypto.randomUUID().slice(0, 8)}`,
        category: "bag",
        baseUnit: "unit",
        tracksLots: false,
        active: true,
      })
      .returning({ id: materials.id })
    if (!bagMat) throw new Error("Failed to insert bagMat")

    const [substrateMat] = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `Substrat préparé-${crypto.randomUUID().slice(0, 8)}`,
        category: "soil",
        baseUnit: "g",
        tracksLots: false,
        active: true,
      })
      .returning({ id: materials.id })
    if (!substrateMat) throw new Error("Failed to insert substrateMat")

    const [seedMat] = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `Graines de Pin d'Alep-${crypto.randomUUID().slice(0, 8)}`,
        category: "seed",
        baseUnit: "g",
        tracksLots: true,
        active: true,
      })
      .returning({ id: materials.id })
    if (!seedMat) throw new Error("Failed to insert seedMat")

    // Initialize stock opening balances
    // bags 5 DZD each -> costMicro 500_000_000n per unit
    await postStock(testDb.db, ctxOwner, {
      kind: "opening",
      idempotencyKey: `init-bags-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: bagMat.id,
          locationId: depot.id,
          qtyMilli: 20_000_000n, // 20 000 units
          costMicro: 500_000_000n,
        },
      ],
    })

    // substrate 0,5 centime/g -> 500_000n
    await postStock(testDb.db, ctxOwner, {
      kind: "opening",
      idempotencyKey: `init-substrate-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: substrateMat.id,
          locationId: depot.id,
          qtyMilli: 50_000_000_000n, // 50 000 kg = 50 000 000 g
          costMicro: 500_000n,
        },
      ],
    })

    // Register a posted mixing run with substrateMat as output material
    const [mixingRecipe] = await admin
      .insert(soilRecipes)
      .values({
        tenantId,
        name: `Recette standard-${crypto.randomUUID().slice(0, 8)}`,
        version: 1,
        status: "approved",
        fertilizerStage: "none",
      })
      .returning({ id: soilRecipes.id })
    if (!mixingRecipe) throw new Error("Failed to insert mixingRecipe")

    await admin.insert(productionRuns).values({
      tenantId,
      number: `RUN-MIX-${crypto.randomUUID().slice(0, 8)}`,
      type: "mixing",
      runDate: "2026-10-10",
      status: "posted",
      recipeId: mixingRecipe.id,
      outputMaterialId: substrateMat.id,
      outputLocationId: depot.id,
      outputQty: "50000000.000",
    })

    // seeds 100 DZD/kg -> 10 centimes/g -> 10_000_000n; pass lotCode and germinationPct
    const seedLotCode = `LOT-SEED-${crypto.randomUUID().slice(0, 8)}`
    const seedPostRes = await postStock(testDb.db, ctxOwner, {
      kind: "opening",
      idempotencyKey: `init-seeds-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: seedMat.id,
          locationId: depot.id,
          lotCode: seedLotCode,
          germinationPct: 85,
          qtyMilli: 10_000_000n, // 10 kg
          costMicro: 10_000_000n,
        },
      ],
    })

    const firstSeedMovementId = seedPostRes.lines[0]?.movementIds[0]
    if (!firstSeedMovementId) {
      throw new Error("No movement id returned for seed opening")
    }

    const [seedMovement] = await admin
      .select({ lotId: stockMovements.lotId })
      .from(stockMovements)
      .where(eq(stockMovements.id, firstSeedMovementId))

    if (!seedMovement) {
      throw new Error("No seed movement found")
    }

    const seedLotId = seedMovement.lotId

    return {
      speciesId: species.id,
      sachetTypeId: sachetType.id,
      locationId: depot.id,
      bagMaterialId: bagMat.id,
      substrateMaterialId: substrateMat.id,
      seedMaterialId: seedMat.id,
      seedLotId,
    }
  })
}

describe("production batches", () => {
  test("createBatch and updateBatch manage lifecycle under lock", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const created = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 5000,
      notes: "Test draft batch",
    })

    expect(created.id).toBeDefined()
    expect(created.number).toMatch(/^NUR-\d{4}-\d{5}$/)

    const updated = await updateBatch(testDb.db, creatorA, created.id, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 6000,
      notes: "Updated batch notes",
    })

    expect(updated.id).toBe(created.id)

    const batch = await getBatch(testDb.db, creatorA, created.id)
    expect(batch.plannedSachets).toBe(6000)
    expect(batch.notes).toBe("Updated batch notes")
    expect(batch.status).toBe("draft")
  })

  test("planBatch returns availability for substrate, sachets, and seeds without blocking", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const created = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 1000,
    })

    const res = await planBatch(testDb.db, creatorA, created.id)
    expect(res.status).toBe("planned")
    expect(res.availability).toBeDefined()

    // 1000 sachets * 1.5 kg (1500 g) = 1 500 000 g
    expect(res.availability.substrate.needed).toBe("1500000.000")
    expect(parseScaled(res.availability.substrate.available, QTY_SCALE)).toBeGreaterThanOrEqual(1_500_000_000n)
    expect(res.availability.substrate.short).toBe("0.000")

    // 1000 sachets
    expect(res.availability.sachets.needed).toBe("1000.000")
    expect(parseScaled(res.availability.sachets.available, QTY_SCALE)).toBeGreaterThanOrEqual(1_000_000n)
    expect(res.availability.sachets.short).toBe("0.000")

    // 1000 sachets * 2 seeds / 12000 seeds/kg = 166.667 g
    expect(res.availability.seeds.needed).toBe("166.667")
    expect(parseScaled(res.availability.seeds.available, QTY_SCALE)).toBeGreaterThanOrEqual(166_667n)
    expect(res.availability.seeds.short).toBe("0.000")
  })

  test("finish needs a sowing", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const created = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 1000,
    })

    // Add filling moves it to in_production
    await addFilling(testDb.db, creatorA, created.id, {
      idempotencyKey: "fill-finish-test-1",
      opDate: "2026-10-15",
      goodSachets: 1000,
      damagedSachets: 0,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    // Try finish before any sowing -> fails with errors.production.noSowing
    let noSowingErr: unknown = null
    try {
      await finishProduction(testDb.db, creatorA, created.id)
    } catch (err) {
      noSowingErr = err
    }
    expect(noSowingErr).toBeInstanceOf(BatchNoSowingError)
    expect((noSowingErr as BatchNoSowingError).key).toBe("errors.production.noSowing")

    // Add sowing
    await addSowing(testDb.db, creatorA, created.id, {
      idempotencyKey: "sow-finish-test-1",
      opDate: "2026-10-16",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 1000,
    })

    // Now finish succeeds
    const finished = await finishProduction(testDb.db, creatorA, created.id)
    expect(finished.status).toBe("growing")
    // Expected ready date defaulted: 2026-10-16 + 14 days = 2026-10-30
    expect(finished.expectedReadyDate).toBe("2026-10-30")

    const batch = await getBatch(testDb.db, creatorA, created.id)
    expect(batch.status).toBe("growing")
    expect(batch.expectedReadyDate).toBe("2026-10-30")
  })

  test("cancelling a started batch reverses its operations", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    // Check balances before
    const [bagBalanceBefore] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: stockBalances.onHand })
        .from(stockBalances)
        .where(eq(stockBalances.materialId, pre.bagMaterialId))
    )
    if (!bagBalanceBefore) throw new Error("No bag balance before")

    const [subBalanceBefore] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: stockBalances.onHand })
        .from(stockBalances)
        .where(eq(stockBalances.materialId, pre.substrateMaterialId))
    )
    if (!subBalanceBefore) throw new Error("No substrate balance before")

    const [seedBalanceBefore] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: stockBalances.onHand })
        .from(stockBalances)
        .where(eq(stockBalances.materialId, pre.seedMaterialId))
    )
    if (!seedBalanceBefore) throw new Error("No seed balance before")

    const created = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 1000,
    })

    // Add filling (1000 good, 20 damaged)
    await addFilling(testDb.db, creatorA, created.id, {
      idempotencyKey: "fill-cancel-test-1",
      opDate: "2026-10-15",
      goodSachets: 1000,
      damagedSachets: 20,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    // Add sowing (500 sachets)
    await addSowing(testDb.db, creatorA, created.id, {
      idempotencyKey: "sow-cancel-test-1",
      opDate: "2026-10-16",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 500,
    })

    // Cancel by creator without batch.approve -> denied
    await expect(
      cancelBatch(testDb.db, creatorA, created.id, "Annulation erreur de planning")
    ).rejects.toThrow(PermissionDeniedError)

    // Cancel by approver with batch.approve -> succeeds
    const cancelled = await cancelBatch(
      testDb.db,
      approverA,
      created.id,
      "Annulation validée par responsable"
    )
    expect(cancelled.status).toBe("cancelled")

    // Check batch status and counts: all counts should be 0, all operations cancelled
    const batch = await getBatch(testDb.db, approverA, created.id)
    expect(batch.status).toBe("cancelled")
    expect(batch.cancelReason).toBe("Annulation validée par responsable")
    expect(batch.counts).toEqual({
      filledGood: 0,
      filledDamaged: 0,
      sown: 0,
      resown: 0,
      germinated: null,
    })
    expect(batch.operations.length).toBe(2)
    expect(batch.operations.every((op) => op.status === "cancelled")).toBe(true)

    // Check stock balances: restored exactly back to initial values
    const [bagBalanceAfter] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: stockBalances.onHand })
        .from(stockBalances)
        .where(eq(stockBalances.materialId, pre.bagMaterialId))
    )
    if (!bagBalanceAfter) throw new Error("No bag balance after")

    const [subBalanceAfter] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: stockBalances.onHand })
        .from(stockBalances)
        .where(eq(stockBalances.materialId, pre.substrateMaterialId))
    )
    if (!subBalanceAfter) throw new Error("No substrate balance after")

    const [seedBalanceAfter] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: stockBalances.onHand })
        .from(stockBalances)
        .where(eq(stockBalances.materialId, pre.seedMaterialId))
    )
    if (!seedBalanceAfter) throw new Error("No seed balance after")

    expect(bagBalanceAfter.onHand).toBe(bagBalanceBefore.onHand)
    expect(subBalanceAfter.onHand).toBe(subBalanceBefore.onHand)
    expect(seedBalanceAfter.onHand).toBe(seedBalanceBefore.onHand)
  })

  test("listBatches and getBatch return detailed views and enforce read permissions", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const created = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 2000,
    })

    await addFilling(testDb.db, creatorA, created.id, {
      idempotencyKey: crypto.randomUUID(),
      opDate: "2026-10-15",
      goodSachets: 1200,
      damagedSachets: 30,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    await addSowing(testDb.db, creatorA, created.id, {
      idempotencyKey: crypto.randomUUID(),
      opDate: "2026-10-16",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 800,
    })

    const list = await listBatches(testDb.db, creatorA)
    expect(list.length).toBeGreaterThanOrEqual(1)
    const found = list.find((b) => b.id === created.id)
    expect(found).toBeDefined()
    expect(found?.planned).toBe(2000)
    expect(found?.filledGood).toBe(1200)
    expect(found?.sown).toBe(800)
    expect(found?.status).toBe("in_production")

    // Owner (has finance view) gets values
    const detailedOwner = await getBatch(testDb.db, A, created.id)
    expect(detailedOwner.counts).toEqual({
      filledGood: 1200,
      filledDamaged: 30,
      sown: 800,
      resown: 0,
      germinated: null,
    })
    expect(detailedOwner.operations.length).toBe(2)
    const fillingOp = detailedOwner.operations.find((op) => op.type === "filling")
    expect(fillingOp?.consumedMaterials.length).toBe(2)
    expect(fillingOp?.consumedMaterials[0]?.value).not.toBeNull()

    // Viewer (no finance permission) has values masked (null)
    const detailedViewer = await getBatch(testDb.db, viewerA, created.id)
    const viewerFillingOp = detailedViewer.operations.find((op) => op.type === "filling")
    expect(viewerFillingOp?.consumedMaterials[0]?.value).toBeNull()
  })

  test("operations of another nursery are rejected", async () => {
    const preA = await seedPrerequisites(A.tenantId, A)

    const batchA = await createBatch(testDb.db, creatorA, {
      speciesId: preA.speciesId,
      sachetTypeId: preA.sachetTypeId,
      plannedSachets: 1000,
    })

    // Tenant B cannot read or modify Tenant A's batch
    await expect(getBatch(testDb.db, B, batchA.id)).rejects.toThrow(NotFoundError)
    await expect(
      updateBatch(testDb.db, B, batchA.id, {
        speciesId: preA.speciesId,
        sachetTypeId: preA.sachetTypeId,
        plannedSachets: 500,
      })
    ).rejects.toThrow(NotFoundError)
    await expect(planBatch(testDb.db, B, batchA.id)).rejects.toThrow(NotFoundError)
    await expect(finishProduction(testDb.db, B, batchA.id)).rejects.toThrow(NotFoundError)
    await expect(cancelBatch(testDb.db, B, batchA.id, "Cross-tenant cancel")).rejects.toThrow(
      NotFoundError
    )
  })

  test("availability counts mixing outputs as substrate and seed-category lots as seeds", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    // Sieved soil material (category "soil") with 700 kg on-hand, from a posted SIEVING run
    const [sievedSoilMat] = await testDb.asAdmin((admin) =>
      admin
        .insert(materials)
        .values({
          tenantId: A.tenantId,
          name: `Terre tamisée 700kg-${crypto.randomUUID().slice(0, 8)}`,
          category: "soil",
          baseUnit: "g",
          active: true,
        })
        .returning({ id: materials.id })
    )
    if (!sievedSoilMat) throw new Error("Failed to insert sievedSoilMat")

    await testDb.asAdmin((admin) =>
      admin.insert(productionRuns).values({
        tenantId: A.tenantId,
        number: `RUN-SIEV-${crypto.randomUUID().slice(0, 8)}`,
        type: "sieving",
        runDate: "2026-10-11",
        status: "posted",
        outputMaterialId: sievedSoilMat.id,
        outputLocationId: pre.locationId,
        outputQty: "700000.000",
      })
    )

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `init-sieved-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: sievedSoilMat.id,
          locationId: pre.locationId,
          qtyMilli: 700_000_000n, // 700 kg = 700 000 g
          costMicro: 400_000n,
        },
      ],
    })

    // Consumable material (not seed category) with on-hand
    const [otherMat] = await testDb.asAdmin((admin) =>
      admin
        .insert(materials)
        .values({
          tenantId: A.tenantId,
          name: `Autre consommable-${crypto.randomUUID().slice(0, 8)}`,
          category: "consumable",
          baseUnit: "g",
          active: true,
        })
        .returning({ id: materials.id })
    )
    if (!otherMat) throw new Error("Failed to insert otherMat")

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `init-other-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: otherMat.id,
          locationId: pre.locationId,
          qtyMilli: 5_000_000n, // 5 kg
          costMicro: 1_000_000n,
        },
      ],
    })

    const created = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 1000,
    })

    const res = await planBatch(testDb.db, creatorA, created.id)
    expect(res.status).toBe("planned")

    // Full availability object matches exact numbers for needed, available, and short
    expect(res.availability).toEqual({
      substrate: {
        needed: "1500000.000",
        available: "50000000.000",
        short: "0.000",
      },
      sachets: {
        needed: "1000.000",
        available: "20000.000",
        short: "0.000",
      },
      seeds: {
        needed: "166.667",
        available: "10000.000",
        short: "0.000",
      },
    })

    // Substrate available must count ONLY the posted mixing run output (50 000 kg = 50 000 000 g),
    // and NOT the 700 kg of sieved soil!
    expect(res.availability.substrate.needed).toBe("1500000.000")
    expect(res.availability.substrate.available).toBe("50000000.000")
    expect(res.availability.substrate.short).toBe("0.000")

    // Sachets available counts category "bag" (20 000 units)
    expect(res.availability.sachets.needed).toBe("1000.000")
    expect(res.availability.sachets.available).toBe("20000.000")
    expect(res.availability.sachets.short).toBe("0.000")

    // Seeds available must count ONLY category "seed" materials (pre.seedMaterialId = 10 kg = 10 000 g),
    // and NOT the consumable material
    expect(res.availability.seeds.needed).toBe("166.667")
    expect(res.availability.seeds.available).toBe("10000.000")
    expect(res.availability.seeds.short).toBe("0.000")
  })

  describe("R10 validations", () => {
    test("finishProduction validates expectedReadyDate as ISO date", async () => {
      const pre = await seedPrerequisites(A.tenantId, A)
      const created = await createBatch(testDb.db, creatorA, {
        speciesId: pre.speciesId,
        sachetTypeId: pre.sachetTypeId,
        plannedSachets: 500,
      })

      await addFilling(testDb.db, creatorA, created.id, {
        idempotencyKey: "fill-r10-date-1",
        opDate: "2026-10-15",
        goodSachets: 500,
        damagedSachets: 0,
        bagMaterialId: pre.bagMaterialId,
        bagLocationId: pre.locationId,
        substrateMaterialId: pre.substrateMaterialId,
        substrateLocationId: pre.locationId,
      })

      await addSowing(testDb.db, creatorA, created.id, {
        idempotencyKey: "sow-r10-date-1",
        opDate: "2026-10-16",
        seedLotId: pre.seedLotId,
        seedLocationId: pre.locationId,
        sachetsSown: 500,
      })

      // Invalid date string
      await expect(
        finishProduction(testDb.db, creatorA, created.id, { expectedReadyDate: "not-a-date" })
      ).rejects.toMatchObject({
        fieldErrors: { expectedReadyDate: "errors.field.date" },
      })

      // Impossible date
      await expect(
        finishProduction(testDb.db, creatorA, created.id, { expectedReadyDate: "2026-02-31" })
      ).rejects.toMatchObject({
        fieldErrors: { expectedReadyDate: "errors.field.date" },
      })

      // Valid ISO date succeeds
      const finished = await finishProduction(testDb.db, creatorA, created.id, {
        expectedReadyDate: "2026-11-20",
      })
      expect(finished.status).toBe("growing")
      expect(finished.expectedReadyDate).toBe("2026-11-20")
    })

    test("createBatch and updateBatch require active species, active sachet type, and approved recipe", async () => {
      const pre = await seedPrerequisites(A.tenantId, A)

      // Seed inactive species
      const [inactiveSpecies] = await testDb.asAdmin((admin) =>
        admin
          .insert(treeSpecies)
          .values({
            tenantId: A.tenantId,
            nameAr: "شجرة خاملة",
            nameFr: "Arbre inactif",
            category: "forestiere",
            active: false,
          })
          .returning({ id: treeSpecies.id })
      )
      if (!inactiveSpecies) throw new Error("failed to insert inactive species")

      // Seed inactive sachet type
      const [inactiveSachet] = await testDb.asAdmin((admin) =>
        admin
          .insert(sachetTypes)
          .values({
            tenantId: A.tenantId,
            code: "INACT-01",
            name: "Sachet inactif",
            active: false,
          })
          .returning({ id: sachetTypes.id })
      )
      if (!inactiveSachet) throw new Error("failed to insert inactive sachet")

      // Seed draft recipe
      const [draftRecipe] = await testDb.asAdmin((admin) =>
        admin
          .insert(soilRecipes)
          .values({
            tenantId: A.tenantId,
            name: "Mélange brouillon",
            version: 1,
            status: "draft",
            fertilizerStage: "initial",
          })
          .returning({ id: soilRecipes.id })
      )
      if (!draftRecipe) throw new Error("failed to insert draft recipe")

      // Seed approved recipe
      const [approvedRecipe] = await testDb.asAdmin((admin) =>
        admin
          .insert(soilRecipes)
          .values({
            tenantId: A.tenantId,
            name: "Mélange approuvé",
            version: 1,
            status: "approved",
            fertilizerStage: "initial",
          })
          .returning({ id: soilRecipes.id })
      )
      if (!approvedRecipe) throw new Error("failed to insert approved recipe")

      // createBatch: inactive species -> errors.field.reference on speciesId
      await expect(
        createBatch(testDb.db, creatorA, {
          speciesId: inactiveSpecies.id,
          sachetTypeId: pre.sachetTypeId,
          plannedSachets: 500,
        })
      ).rejects.toMatchObject({
        fieldErrors: { speciesId: "errors.field.reference" },
      })

      // createBatch: inactive sachet type -> errors.field.reference on sachetTypeId
      await expect(
        createBatch(testDb.db, creatorA, {
          speciesId: pre.speciesId,
          sachetTypeId: inactiveSachet.id,
          plannedSachets: 500,
        })
      ).rejects.toMatchObject({
        fieldErrors: { sachetTypeId: "errors.field.reference" },
      })

      // createBatch: draft recipe -> errors.field.reference on recipeId
      await expect(
        createBatch(testDb.db, creatorA, {
          speciesId: pre.speciesId,
          sachetTypeId: pre.sachetTypeId,
          recipeId: draftRecipe.id,
          plannedSachets: 500,
        })
      ).rejects.toMatchObject({
        fieldErrors: { recipeId: "errors.field.reference" },
      })

      // createBatch: approved recipe -> succeeds
      const validBatch = await createBatch(testDb.db, creatorA, {
        speciesId: pre.speciesId,
        sachetTypeId: pre.sachetTypeId,
        recipeId: approvedRecipe.id,
        plannedSachets: 500,
      })
      expect(validBatch.id).toBeDefined()

      // updateBatch: inactive species -> errors.field.reference on speciesId
      await expect(
        updateBatch(testDb.db, creatorA, validBatch.id, {
          speciesId: inactiveSpecies.id,
          sachetTypeId: pre.sachetTypeId,
          plannedSachets: 500,
        })
      ).rejects.toMatchObject({
        fieldErrors: { speciesId: "errors.field.reference" },
      })

      // updateBatch: inactive sachet type -> errors.field.reference on sachetTypeId
      await expect(
        updateBatch(testDb.db, creatorA, validBatch.id, {
          speciesId: pre.speciesId,
          sachetTypeId: inactiveSachet.id,
          plannedSachets: 500,
        })
      ).rejects.toMatchObject({
        fieldErrors: { sachetTypeId: "errors.field.reference" },
      })

      // updateBatch: draft recipe -> errors.field.reference on recipeId
      await expect(
        updateBatch(testDb.db, creatorA, validBatch.id, {
          speciesId: pre.speciesId,
          sachetTypeId: pre.sachetTypeId,
          recipeId: draftRecipe.id,
          plannedSachets: 500,
        })
      ).rejects.toMatchObject({
        fieldErrors: { recipeId: "errors.field.reference" },
      })

      // updateBatch: approved recipe -> succeeds
      const updated = await updateBatch(testDb.db, creatorA, validBatch.id, {
        speciesId: pre.speciesId,
        sachetTypeId: pre.sachetTypeId,
        recipeId: approvedRecipe.id,
        plannedSachets: 600,
      })
      expect(updated.id).toBe(validBatch.id)
    })
  })

  test("R1: batch with a filling carrying piece labour (2 400 DZD) -> cancel batch -> entry cancelled, piece balance back to 0", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    // Seed filling wage rule: 2 DZD per accepted sachet
    await testDb.asAdmin(async (admin) => {
      await admin.insert(wageRules).values({
        tenantId: A.tenantId,
        task: "filling",
        basis: "per_bag",
        rate: 200n, // 2 DZD
        payOn: "accepted",
      })
    })

    const worker = await createEmployee(testDb.db, A, {
      name: "Batch Labor Worker",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const batch = await createBatch(testDb.db, A, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 1500,
    })

    // Add filling: 1250 produced, 1200 good (accepted) -> 1 200 * 2 DZD = 2 400 DZD (240 000 centimes)
    const fillOp = await addFilling(testDb.db, A, batch.id, {
      opDate: "2026-05-10",
      goodSachets: 1200,
      damagedSachets: 50,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
      idempotencyKey: `fill-${crypto.randomUUID()}`,
      labor: {
        employeeIds: [worker.id],
      },
    })

    const laborEntriesList = await listLaborEntries(testDb.db, A, {
      sourceType: "operation",
      sourceId: fillOp.id,
    })
    expect(laborEntriesList).toHaveLength(1)
    const laborEntry = laborEntriesList[0]
    if (!laborEntry) throw new Error("Missing labor entry")
    expect(laborEntry.amount).toBe(240_000n) // 2 400 DZD

    // Approve labor entry so it contributes to piece balance
    await approveLaborEntries(testDb.db, A, [laborEntry.id])

    const balanceBefore = await getPieceBalance(testDb.db, A, worker.id)
    expect(balanceBefore).toBe(240_000n) // 2 400 DZD

    // Cancel batch
    await cancelBatch(testDb.db, A, batch.id, "Cancel batch test")

    // Labor entry is now cancelled
    const entriesAfter = await listLaborEntries(testDb.db, A, {
      sourceType: "operation",
      sourceId: fillOp.id,
    })
    expect(entriesAfter[0]?.status).toBe("cancelled")
    expect(entriesAfter[0]?.cancelReason).toBe("Cancel batch test")

    // Piece balance back to 0
    const balanceAfter = await getPieceBalance(testDb.db, A, worker.id)
    expect(balanceAfter).toBe(0n)
  })

  test("cancelBatch reverses stock first then cancels labour for multiple operations in one pass", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    // Seed wage rules
    await testDb.asAdmin(async (admin) => {
      await admin.insert(wageRules).values([
        {
          tenantId: A.tenantId,
          task: "filling",
          basis: "per_bag",
          rate: 200n,
          payOn: "accepted",
        },
        {
          tenantId: A.tenantId,
          task: "sowing",
          basis: "per_bag",
          rate: 150n,
          payOn: "produced",
        },
      ])
    })

    const worker1 = await createEmployee(testDb.db, A, {
      name: "Worker 1",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })
    const worker2 = await createEmployee(testDb.db, A, {
      name: "Worker 2",
      terms: { payType: "piece", effectiveFrom: "2026-05-01" },
    })

    const batch = await createBatch(testDb.db, A, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 1000,
    })

    const fillOp = await addFilling(testDb.db, A, batch.id, {
      opDate: "2026-05-10",
      goodSachets: 800,
      damagedSachets: 20,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
      idempotencyKey: `fill-mult-${crypto.randomUUID()}`,
      labor: {
        employeeIds: [worker2.id],
      },
    })

    const sowOp = await addSowing(testDb.db, A, batch.id, {
      opDate: "2026-05-11",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 500,
      idempotencyKey: `sow-mult-${crypto.randomUUID()}`,
      labor: {
        employeeIds: [worker1.id],
      },
    })

    const cancelled = await cancelBatch(testDb.db, A, batch.id, "Multi-op cancellation")
    expect(cancelled.status).toBe("cancelled")

    const fillLabor = await listLaborEntries(testDb.db, A, {
      sourceType: "operation",
      sourceId: fillOp.id,
    })
    expect(fillLabor[0]?.status).toBe("cancelled")
    expect(fillLabor[0]?.cancelReason).toBe("Multi-op cancellation")

    const sowLabor = await listLaborEntries(testDb.db, A, {
      sourceType: "operation",
      sourceId: sowOp.id,
    })
    expect(sowLabor[0]?.status).toBe("cancelled")
    expect(sowLabor[0]?.cancelReason).toBe("Multi-op cancellation")
  })

  test("batch closes only when empty unless forced", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    // Seed a ready batch with nursery stock balance of 300
    const [batch] = await testDb.asAdmin((admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: `NUR-${crypto.randomUUID().slice(0, 8)}`,
          speciesId: pre.speciesId,
          sachetTypeId: pre.sachetTypeId,
          plannedSachets: 1000,
          status: "ready",
        })
        .returning({ id: productionBatches.id })
    )
    if (!batch) throw new Error("No batch")

    await testDb.asAdmin((admin) =>
      admin.insert(nurseryStock).values({
        tenantId: A.tenantId,
        batchId: batch.id,
        locationId: pre.locationId,
        onHand: 300,
        reserved: 0,
      })
    )

    // 1. Close without force fails with errors.batch.notEmpty
    await expect(
      closeBatch(testDb.db, approverA, batch.id)
    ).rejects.toThrow(BatchNotEmptyError)

    // 2. Forced close without note fails with errors.field.required
    await expect(
      closeBatch(testDb.db, approverA, batch.id, { force: true })
    ).rejects.toMatchObject({
      fieldErrors: { note: "errors.field.required" },
    })

    // 3. Forced close with note succeeds
    const closed = await closeBatch(testDb.db, approverA, batch.id, {
      force: true,
      note: "Clôture anticipée avec pertes",
    })
    expect(closed.status).toBe("closed")

    // Batch status is closed and closeNote is recorded
    const batchInDb = await getBatch(testDb.db, approverA, batch.id)
    expect(batchInDb.status).toBe("closed")

    // Nursery stock balance is cleared to 0
    const [stockAfter] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: nurseryStock.onHand })
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, batch.id)
          )
        )
    )
    expect(stockAfter?.onHand).toBe(0)

    // Loss movement with reason 'closing' posted
    const movements = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, A.tenantId),
            eq(nurseryStockMovements.batchId, batch.id)
          )
        )
    )
    expect(movements.length).toBe(1)
    expect(movements[0]?.type).toBe("loss")
    expect(movements[0]?.qty).toBe(-300)
    expect(movements[0]?.reason).toBe("closing")

    // 4. Batch with 0 on hand closes without requiring force
    const [emptyBatch] = await testDb.asAdmin((admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: `NUR-${crypto.randomUUID().slice(0, 8)}`,
          speciesId: pre.speciesId,
          sachetTypeId: pre.sachetTypeId,
          plannedSachets: 500,
          status: "ready",
        })
        .returning({ id: productionBatches.id })
    )
    if (!emptyBatch) throw new Error("No empty batch")

    const emptyClosed = await closeBatch(testDb.db, approverA, emptyBatch.id)
    expect(emptyClosed.status).toBe("closed")
  })

  test("closing a batch cancels its draft checks", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    // Seed a ready batch with nursery stock balance of 0
    const [batch] = await testDb.asAdmin((admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: `NUR-${crypto.randomUUID().slice(0, 8)}`,
          speciesId: pre.speciesId,
          sachetTypeId: pre.sachetTypeId,
          plannedSachets: 500,
          status: "ready",
        })
        .returning({ id: productionBatches.id })
    )
    if (!batch) throw new Error("No batch")

    // Insert draft quality check
    const [draftCheck] = await testDb.asAdmin((admin) =>
      admin
        .insert(qualityChecks)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          checkDate: "2026-10-25",
          method: "full",
          inspected: 100,
          healthy: 80,
          weak: 15,
          rejected: 5,
          status: "draft",
        })
        .returning()
    )
    if (!draftCheck) throw new Error("No draft check")

    // Insert draft germination count
    const [draftGerm] = await testDb.asAdmin((admin) =>
      admin
        .insert(germinationCounts)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          countDate: "2026-10-20",
          method: "full",
          inspected: 100,
          germinated: 90,
          status: "draft",
        })
        .returning()
    )
    if (!draftGerm) throw new Error("No draft germination count")

    // Close batch
    await closeBatch(testDb.db, approverA, batch.id)

    // Both draft check and draft germination count must be cancelled
    const [checkAfter] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(qualityChecks)
        .where(eq(qualityChecks.id, draftCheck.id))
    )
    expect(checkAfter?.status).toBe("cancelled")
    expect(checkAfter?.cancelReason).toBe("batch closed")

    const [germAfter] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(germinationCounts)
        .where(eq(germinationCounts.id, draftGerm.id))
    )
    expect(germAfter?.status).toBe("cancelled")
    expect(germAfter?.cancelReason).toBe("batch closed")
  })

  test("closing a batch with reservations refused", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const [batch] = await testDb.asAdmin((admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: `NUR-${crypto.randomUUID().slice(0, 8)}`,
          speciesId: pre.speciesId,
          sachetTypeId: pre.sachetTypeId,
          plannedSachets: 500,
          status: "ready",
        })
        .returning({ id: productionBatches.id })
    )
    if (!batch) throw new Error("No batch")

    // Seed stock with reserved > 0
    await testDb.asAdmin((admin) =>
      admin.insert(nurseryStock).values({
        tenantId: A.tenantId,
        batchId: batch.id,
        locationId: pre.locationId,
        onHand: 100,
        reserved: 20,
      })
    )

    await expect(
      closeBatch(testDb.db, approverA, batch.id, { force: true, note: "Tentative clôture" })
    ).rejects.toBeInstanceOf(BatchHasReservationsError)
  })

  test("cancelling a batch cancels its draft checks and draft germination counts", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const [batch] = await testDb.asAdmin((admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: `NUR-${crypto.randomUUID().slice(0, 8)}`,
          speciesId: pre.speciesId,
          sachetTypeId: pre.sachetTypeId,
          plannedSachets: 500,
          status: "growing",
        })
        .returning({ id: productionBatches.id })
    )
    if (!batch) throw new Error("No batch")

    const [draftCheck] = await testDb.asAdmin((admin) =>
      admin
        .insert(qualityChecks)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          checkDate: "2026-10-25",
          method: "full",
          inspected: 100,
          healthy: 80,
          weak: 15,
          rejected: 5,
          status: "draft",
        })
        .returning()
    )
    if (!draftCheck) throw new Error("No draft check")

    const [draftGerm] = await testDb.asAdmin((admin) =>
      admin
        .insert(germinationCounts)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          countDate: "2026-10-20",
          method: "full",
          inspected: 100,
          germinated: 90,
          status: "draft",
        })
        .returning()
    )
    if (!draftGerm) throw new Error("No draft germination count")

    await cancelBatch(testDb.db, approverA, batch.id, "Annulation du lot")

    const [checkAfter] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(qualityChecks)
        .where(eq(qualityChecks.id, draftCheck.id))
    )
    expect(checkAfter?.status).toBe("cancelled")
    expect(checkAfter?.cancelReason).toBe("batch cancelled")

    const [germAfter] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(germinationCounts)
        .where(eq(germinationCounts.id, draftGerm.id))
    )
    expect(germAfter?.status).toBe("cancelled")
    expect(germAfter?.cancelReason).toBe("batch cancelled")
  })

  test("cancel batch refused while ready stock remains", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    // Ready batch with nursery stock onHand > 0
    const [readyBatch] = await testDb.asAdmin((admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: `BAT-${crypto.randomUUID().slice(0, 8)}`,
          speciesId: pre.speciesId,
          sachetTypeId: pre.sachetTypeId,
          plannedSachets: 500,
          status: "ready",
        })
        .returning({ id: productionBatches.id })
    )
    if (!readyBatch) throw new Error("No batch")

    await testDb.asAdmin((admin) =>
      admin.insert(nurseryStock).values({
        tenantId: A.tenantId,
        batchId: readyBatch.id,
        locationId: pre.locationId,
        onHand: 200,
        reserved: 0,
      })
    )

    await expect(
      cancelBatch(testDb.db, approverA, readyBatch.id, "Tentative annulation avec stock")
    ).rejects.toBeInstanceOf(BatchNotEmptyError)

    // Growing batch with nursery stock onHand > 0
    const [growingBatch] = await testDb.asAdmin((admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: `BAT-${crypto.randomUUID().slice(0, 8)}`,
          speciesId: pre.speciesId,
          sachetTypeId: pre.sachetTypeId,
          plannedSachets: 500,
          status: "growing",
        })
        .returning({ id: productionBatches.id })
    )
    if (!growingBatch) throw new Error("No growing batch")

    await testDb.asAdmin((admin) =>
      admin.insert(nurseryStock).values({
        tenantId: A.tenantId,
        batchId: growingBatch.id,
        locationId: pre.locationId,
        onHand: 100,
        reserved: 0,
      })
    )

    await expect(
      cancelBatch(testDb.db, approverA, growingBatch.id, "Tentative annulation avec stock")
    ).rejects.toBeInstanceOf(BatchNotEmptyError)
  })

  test("closing a batch cancels its open care tasks", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const [prog] = await testDb.asAdmin((admin) =>
      admin
        .insert(carePrograms)
        .values({
          tenantId: A.tenantId,
          name: `Prog-Close-${crypto.randomUUID().slice(0, 8)}`,
          speciesId: pre.speciesId,
          growthStage: "seedling",
          active: true,
        })
        .returning({ id: carePrograms.id })
    )
    if (!prog) throw new Error("failed to insert prog")

    const [step] = await testDb.asAdmin((admin) =>
      admin
        .insert(careProgramSteps)
        .values({
          tenantId: A.tenantId,
          programId: prog.id,
          position: 0,
          type: "irrigation",
          startDay: 1,
          endDay: 20,
          everyDays: 5,
          method: "drip",
        })
        .returning({ id: careProgramSteps.id })
    )
    if (!step) throw new Error("failed to insert step")

    const [batch] = await testDb.asAdmin((admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: `NUR-${crypto.randomUUID().slice(0, 8)}`,
          speciesId: pre.speciesId,
          sachetTypeId: pre.sachetTypeId,
          plannedSachets: 500,
          status: "ready",
        })
        .returning({ id: productionBatches.id })
    )
    if (!batch) throw new Error("No batch")

    const [dueTask, postponedTask, doneTask] = await testDb.asAdmin((admin) =>
      admin
        .insert(careSchedules)
        .values([
          {
            tenantId: A.tenantId,
            batchId: batch.id,
            programId: prog.id,
            stepId: step.id,
            type: "irrigation",
            dueDate: "2026-10-25",
            status: "due",
          },
          {
            tenantId: A.tenantId,
            batchId: batch.id,
            programId: prog.id,
            stepId: step.id,
            type: "irrigation",
            dueDate: "2026-10-26",
            status: "postponed",
            postponedTo: "2026-10-30",
          },
          {
            tenantId: A.tenantId,
            batchId: batch.id,
            programId: prog.id,
            stepId: step.id,
            type: "irrigation",
            dueDate: "2026-10-20",
            status: "done",
          },
        ])
        .returning()
    )
    if (!dueTask || !postponedTask || !doneTask) throw new Error("Failed to insert care schedules")

    await closeBatch(testDb.db, approverA, batch.id)

    const [dueAfter] = await testDb.asAdmin((admin) =>
      admin.select().from(careSchedules).where(eq(careSchedules.id, dueTask.id))
    )
    expect(dueAfter?.status).toBe("cancelled")

    const [postponedAfter] = await testDb.asAdmin((admin) =>
      admin.select().from(careSchedules).where(eq(careSchedules.id, postponedTask.id))
    )
    expect(postponedAfter?.status).toBe("cancelled")

    const [doneAfter] = await testDb.asAdmin((admin) =>
      admin.select().from(careSchedules).where(eq(careSchedules.id, doneTask.id))
    )
    expect(doneAfter?.status).toBe("done")
  })
})



