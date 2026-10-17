import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { and, eq } from "drizzle-orm"

import {
  DEFAULT_ROLES,
  ValidationError,
  NotFoundError,
  ConflictError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  careProgramSteps,
  carePrograms,
  careSchedules,
  materials,
  productionBatches,
  sachetTypes,
  seedProfiles,
  stockBalances,
  stockLocations,
  stockMovements,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { postStock } from "../stock/posting.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import {
  BatchInvalidStatusError,
  cancelBatch,
  createBatch,
  finishProduction,
  getBatch,
} from "./batches.ts"
import { addFilling, addSowing, cancelOperation } from "./operations.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let creatorA: TenantContext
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
  creatorA = {
    tenantId: tenantA,
    userId: "creator-a",
    permissions: ["batch.create", "reports.view.production"],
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
        fillWeightG: 1500, // 1.5 kg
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

describe("batch operations", () => {
  test("first filling moves the batch to in production", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 1000,
    })

    const initial = await getBatch(testDb.db, creatorA, batch.id)
    expect(initial.status).toBe("draft")

    await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `fill-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 500,
      damagedSachets: 10,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    const after = await getBatch(testDb.db, creatorA, batch.id)
    expect(after.status).toBe("in_production")
    expect(after.counts.filledGood).toBe(500)
    expect(after.counts.filledDamaged).toBe(10)
  })

  test("filling consumes bags and substrate", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 2000,
    })

    // 1 000 good + 20 damaged, fill weight 1,5 kg (1500 g)
    // -> bags: (1 000 + 20) = 1 020 units
    // -> substrate: 1 000 * 1 500 g = 1 500 000 g = 1 500 kg
    const res = await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `fill-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 1000,
      damagedSachets: 20,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    expect(res.id).toBeDefined()
    expect(res.status).toBe("posted")

    // Verify stock balances
    // Initial bags: 20 000 - 1 020 = 18 980 units
    const [bagBalance] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: stockBalances.onHand })
        .from(stockBalances)
        .where(eq(stockBalances.materialId, pre.bagMaterialId))
    )
    if (!bagBalance) throw new Error("No bag balance found")
    expect(bagBalance.onHand).toBe("18980.000")

    // Initial substrate: 50 000 000 - 1 500 000 = 48 500 000 g = 48 500 kg
    const [subBalance] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: stockBalances.onHand })
        .from(stockBalances)
        .where(eq(stockBalances.materialId, pre.substrateMaterialId))
    )
    if (!subBalance) throw new Error("No substrate balance found")
    expect(subBalance.onHand).toBe("48500000.000")

    // Verify stock movements
    const movements = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(stockMovements)
        .where(eq(stockMovements.groupId, res.movementGroupId))
    )
    expect(movements.length).toBe(2)
    const bagMov = movements.find((m) => m.materialId === pre.bagMaterialId)
    const subMov = movements.find((m) => m.materialId === pre.substrateMaterialId)
    if (!bagMov || !subMov) throw new Error("Missing bag or substrate movement")
    expect(bagMov.qty).toBe("-1020.000")
    expect(bagMov.refType).toBe("batch_operation")
    expect(subMov.qty).toBe("-1500000.000")
    expect(subMov.refType).toBe("batch_operation")
  })

  test("sowing cannot exceed filled sachets", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 2000,
    })

    // Fill 1 000 good sachets
    await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `fill-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 1000,
      damagedSachets: 0,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    // Sow 800 sachets -> succeeds
    await addSowing(testDb.db, creatorA, batch.id, {
      idempotencyKey: `sow-${crypto.randomUUID()}`,
      opDate: "2026-10-16",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 800,
    })

    // Try sow 300 sachets (available is 1000 - 800 = 200) -> refused with params.available "200"
    let thrownError: unknown = null
    try {
      await addSowing(testDb.db, creatorA, batch.id, {
        idempotencyKey: `sow-${crypto.randomUUID()}`,
        opDate: "2026-10-17",
        seedLotId: pre.seedLotId,
        seedLocationId: pre.locationId,
        sachetsSown: 300,
      })
    } catch (err) {
      thrownError = err
    }

    expect(thrownError).toBeInstanceOf(ValidationError)
    const valErr = thrownError as ValidationError
    expect(valErr.fieldErrors.sachetsSown).toBe("errors.production.sowingExceedsFilled")
    expect(String(valErr.params?.available)).toBe("200")
    expect(valErr.params?.available).toBe(200)

    // Resowing 50 allowed beyond the limit
    const resowingRes = await addSowing(testDb.db, creatorA, batch.id, {
      idempotencyKey: `sow-${crypto.randomUUID()}`,
      opDate: "2026-10-18",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 50,
      resowing: true,
    })
    expect(resowingRes.id).toBeDefined()
    expect(resowingRes.status).toBe("posted")

    const details = await getBatch(testDb.db, creatorA, batch.id)
    expect(details.counts.filledGood).toBe(1000)
    expect(details.counts.sown).toBe(800)
    expect(details.counts.resown).toBe(50)
  })

  test("sowing converts seeds to grams", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 1000,
    })

    await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `fill-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 1000,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    // 1 000 sachets × 2 seeds at 12 000 seeds/kg
    // Total seeds = 2 000
    // Weight = 2 000 * 1 000 000 / 12 000 = 166 666.666... -> 166 667 milli = 166,667 g
    const sowingRes = await addSowing(testDb.db, creatorA, batch.id, {
      idempotencyKey: `sow-${crypto.randomUUID()}`,
      opDate: "2026-10-16",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 1000,
    })

    expect(sowingRes.id).toBeDefined()

    // Check operation details in getBatch
    const batchDetails = await getBatch(testDb.db, creatorA, batch.id)
    const sowingOp = batchDetails.operations.find((op) => op.id === sowingRes.id)
    expect(sowingOp?.sachetsSown).toBe(1000)
    expect(sowingOp?.seedsPerSachet).toBe(2)
    expect(sowingOp?.seedsUsed).toBe(2000)
    expect(sowingOp?.seedQty).toBe("166.667")

    // Check stock movement
    const movements = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(stockMovements)
        .where(eq(stockMovements.groupId, sowingRes.movementGroupId))
    )
    expect(movements.length).toBe(1)
    const seedMov = movements[0]
    if (!seedMov) throw new Error("Missing seed movement")
    expect(seedMov.materialId).toBe(pre.seedMaterialId)
    expect(seedMov.lotId).toBe(pre.seedLotId)
    expect(seedMov.qty).toBe("-166.667")
  })

  test("cancelOperation reverses stock and recomputes batch counts", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 1000,
    })

    const fillingRes = await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `fill-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 500,
      damagedSachets: 10,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    let batchDetails = await getBatch(testDb.db, creatorA, batch.id)
    expect(batchDetails.counts.filledGood).toBe(500)
    expect(batchDetails.counts.filledDamaged).toBe(10)

    // Cancel the filling operation
    const cancelRes = await cancelOperation(
      testDb.db,
      creatorA,
      fillingRes.id,
      "Erreur d'enregistrement"
    )
    expect(cancelRes.status).toBe("cancelled")
    expect(cancelRes.reversalGroupId).toBeDefined()

    // Batch counts recomputed from remaining posted operations -> 0
    batchDetails = await getBatch(testDb.db, creatorA, batch.id)
    expect(batchDetails.counts.filledGood).toBe(0)
    expect(batchDetails.counts.filledDamaged).toBe(0)
    const firstOp = batchDetails.operations[0]
    if (!firstOp) throw new Error("Missing operation")
    expect(firstOp.status).toBe("cancelled")
    expect(firstOp.cancelReason).toBe("Erreur d'enregistrement")

    // Stock balances restored
    const [bagBalance] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: stockBalances.onHand })
        .from(stockBalances)
        .where(eq(stockBalances.materialId, pre.bagMaterialId))
    )
    if (!bagBalance) throw new Error("Missing restored bag balance")
    expect(bagBalance.onHand).toBe("20000.000")
  })

  test("operations of another nursery are rejected", async () => {
    const preA = await seedPrerequisites(A.tenantId, A)

    const batchA = await createBatch(testDb.db, creatorA, {
      speciesId: preA.speciesId,
      sachetTypeId: preA.sachetTypeId,
      plannedSachets: 1000,
    })

    const fillingA = await addFilling(testDb.db, creatorA, batchA.id, {
      idempotencyKey: `fill-a-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 500,
      bagMaterialId: preA.bagMaterialId,
      bagLocationId: preA.locationId,
      substrateMaterialId: preA.substrateMaterialId,
      substrateLocationId: preA.locationId,
    })

    // Tenant B cannot add filling to tenant A's batch
    await expect(
      addFilling(testDb.db, B, batchA.id, {
        idempotencyKey: `fill-b-${crypto.randomUUID()}`,
        opDate: "2026-10-15",
        goodSachets: 100,
        bagMaterialId: preA.bagMaterialId,
        bagLocationId: preA.locationId,
        substrateMaterialId: preA.substrateMaterialId,
        substrateLocationId: preA.locationId,
      })
    ).rejects.toThrow(NotFoundError)

    // Tenant B cannot add sowing to tenant A's batch
    await expect(
      addSowing(testDb.db, B, batchA.id, {
        idempotencyKey: `sow-b-${crypto.randomUUID()}`,
        opDate: "2026-10-16",
        seedLotId: preA.seedLotId,
        seedLocationId: preA.locationId,
        sachetsSown: 100,
      })
    ).rejects.toThrow(NotFoundError)

    // Tenant B cannot cancel tenant A's operation
    await expect(
      cancelOperation(testDb.db, B, fillingA.id, "Unauthorized cancel")
    ).rejects.toThrow(NotFoundError)
  })

  test("filling rejects bag material that is not category bag", async () => {
    const preA = await seedPrerequisites(A.tenantId, A)

    // Material with category other than bag (e.g. consumable)
    const [nonBagMat] = await testDb.asAdmin((admin) =>
      admin
        .insert(materials)
        .values({
          tenantId: A.tenantId,
          name: `Film plastique non-bag-${crypto.randomUUID().slice(0, 8)}`,
          category: "consumable",
          baseUnit: "unit",
          active: true,
        })
        .returning({ id: materials.id })
    )
    if (!nonBagMat) throw new Error("Failed to insert nonBagMat")

    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: preA.speciesId,
      sachetTypeId: preA.sachetTypeId,
      plannedSachets: 1000,
    })

    let fillErr: unknown = null
    try {
      await addFilling(testDb.db, creatorA, batch.id, {
        idempotencyKey: `fill-nonbag-${crypto.randomUUID()}`,
        opDate: "2026-10-15",
        goodSachets: 100,
        bagMaterialId: nonBagMat.id,
        bagLocationId: preA.locationId,
        substrateMaterialId: preA.substrateMaterialId,
        substrateLocationId: preA.locationId,
      })
    } catch (err) {
      fillErr = err
    }
    expect(fillErr).toBeInstanceOf(ValidationError)
    expect((fillErr as ValidationError).fieldErrors.bagMaterialId).toBe("errors.field.reference")
  })

  test("sowing rejects seed lot whose material is not category seed", async () => {
    const preA = await seedPrerequisites(A.tenantId, A)

    // Non-seed material (e.g. consumable) with a lot
    const [nonSeedMat] = await testDb.asAdmin((admin) =>
      admin
        .insert(materials)
        .values({
          tenantId: A.tenantId,
          name: `Consommable non-seed-${crypto.randomUUID().slice(0, 8)}`,
          category: "consumable",
          baseUnit: "g",
          tracksLots: true,
          active: true,
        })
        .returning({ id: materials.id })
    )
    if (!nonSeedMat) throw new Error("Failed to insert nonSeedMat")

    const postRes = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `init-nonseed-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: nonSeedMat.id,
          locationId: preA.locationId,
          lotCode: `LOT-NONSEED-${crypto.randomUUID().slice(0, 8)}`,
          qtyMilli: 5_000_000n,
          costMicro: 1_000_000n,
        },
      ],
    })
    const moveId = postRes.lines[0]?.movementIds[0]
    const [mv] = await testDb.asAdmin((admin) =>
      admin.select({ lotId: stockMovements.lotId }).from(stockMovements).where(eq(stockMovements.id, moveId!))
    )
    if (!mv) throw new Error("Missing non-seed lot")

    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: preA.speciesId,
      sachetTypeId: preA.sachetTypeId,
      plannedSachets: 1000,
    })

    // Advance to in_production with a valid filling
    await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `fill-valid-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 500,
      bagMaterialId: preA.bagMaterialId,
      bagLocationId: preA.locationId,
      substrateMaterialId: preA.substrateMaterialId,
      substrateLocationId: preA.locationId,
    })

    let sowErr: unknown = null
    try {
      await addSowing(testDb.db, creatorA, batch.id, {
        idempotencyKey: `sow-invalid-${crypto.randomUUID()}`,
        opDate: "2026-10-16",
        seedLotId: mv.lotId,
        seedLocationId: preA.locationId,
        sachetsSown: 100,
      })
    } catch (err) {
      sowErr = err
    }
    expect(sowErr).toBeInstanceOf(ValidationError)
    expect((sowErr as ValidationError).fieldErrors.seedLotId).toBe("errors.field.reference")
  })

  test("R4: maps stock-engine errors to bagMaterialId, substrateMaterialId, and seedLotId", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 50000,
    })

    // 1. Filling with more bags than in stock (stock has 20 000, request 30 000 bags)
    let fillBagErr: unknown = null
    try {
      await addFilling(testDb.db, creatorA, batch.id, {
        idempotencyKey: `fill-err-bag-${crypto.randomUUID()}`,
        opDate: "2026-10-15",
        goodSachets: 30000,
        damagedSachets: 0,
        bagMaterialId: pre.bagMaterialId,
        bagLocationId: pre.locationId,
        substrateMaterialId: pre.substrateMaterialId,
        substrateLocationId: pre.locationId,
      })
    } catch (e) {
      fillBagErr = e
    }
    expect(fillBagErr).toBeInstanceOf(ValidationError)
    expect((fillBagErr as ValidationError).fieldErrors.bagMaterialId).toBe("errors.stock.insufficient")
    expect((fillBagErr as ValidationError).params?.available).toBeDefined()

    // 2. Filling with more substrate than in stock
    // Stock has 50 000 kg substrate. Request 10 000 sachets with manual substrate 60 000 kg
    let fillSubErr: unknown = null
    try {
      await addFilling(testDb.db, creatorA, batch.id, {
        idempotencyKey: `fill-err-sub-${crypto.randomUUID()}`,
        opDate: "2026-10-15",
        goodSachets: 1000,
        substrateKg: "60000",
        bagMaterialId: pre.bagMaterialId,
        bagLocationId: pre.locationId,
        substrateMaterialId: pre.substrateMaterialId,
        substrateLocationId: pre.locationId,
      })
    } catch (e) {
      fillSubErr = e
    }
    expect(fillSubErr).toBeInstanceOf(ValidationError)
    expect((fillSubErr as ValidationError).fieldErrors.substrateMaterialId).toBe("errors.stock.insufficient")
    expect((fillSubErr as ValidationError).params?.available).toBeDefined()

    // Add a valid filling to allow sowing
    await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `fill-ok-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 1000,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    // 3. Sowing with more seeds than in stock
    // Stock has 10 kg (10 000 g). Request 1000 sachets with manual seedGrams 20 000 g
    let sowErr: unknown = null
    try {
      await addSowing(testDb.db, creatorA, batch.id, {
        idempotencyKey: `sow-err-${crypto.randomUUID()}`,
        opDate: "2026-10-16",
        seedLotId: pre.seedLotId,
        seedLocationId: pre.locationId,
        sachetsSown: 100,
        seedGrams: "20000",
      })
    } catch (e) {
      sowErr = e
    }
    expect(sowErr).toBeInstanceOf(ValidationError)
    expect((sowErr as ValidationError).fieldErrors.seedLotId).toBe("errors.stock.insufficient")
    expect((sowErr as ValidationError).params?.available).toBeDefined()
  })

  test("R5: cancelOperation invariants: fillingInUse, growing permissions, and lastSowing", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 1000,
    })

    // Add 2 fillings: F1 = 400 good, F2 = 600 good. Total = 1000 good.
    const f1 = await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `f1-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 400,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })
    const f2 = await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `f2-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 600,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    // Sow 500 sachets (non-resowing)
    const s1 = await addSowing(testDb.db, creatorA, batch.id, {
      idempotencyKey: `s1-${crypto.randomUUID()}`,
      opDate: "2026-10-16",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 500,
    })

    // Invariant 1: Cancelling F2 would leave 400 good sachets, but 500 are already sown (400 < 500)
    // -> ConflictError("errors.production.fillingInUse")
    await expect(
      cancelOperation(testDb.db, creatorA, f2.id, "Attempt cancel f2")
    ).rejects.toThrow(ConflictError)

    try {
      await cancelOperation(testDb.db, creatorA, f2.id, "Attempt cancel f2")
    } catch (e) {
      expect((e as ConflictError).message).toBe("errors.production.fillingInUse")
    }

    // Cancelling F1 leaves 600 good sachets, 500 sown (600 >= 500) -> allowed!
    const cancelF1 = await cancelOperation(testDb.db, creatorA, f1.id, "Cancel f1")
    expect(cancelF1.status).toBe("cancelled")

    // Finish production to move batch to GROWING
    await finishProduction(testDb.db, creatorA, batch.id)
    const growingBatch = await getBatch(testDb.db, creatorA, batch.id)
    expect(growingBatch.status).toBe("growing")

    // Invariant 2: on a GROWING batch, cancelling ANY operation requires batch.approve
    await expect(
      cancelOperation(testDb.db, creatorA, s1.id, "Attempt cancel without approve")
    ).rejects.toThrow(PermissionDeniedError)

    // Approver context with batch.approve
    const approverA: TenantContext = {
      tenantId: A.tenantId,
      userId: "approver-a",
      permissions: ["batch.approve", "reports.view.production"],
    }

    // Invariant 3: on a GROWING batch, cancelling the LAST posted non-resowing sowing is refused
    try {
      await cancelOperation(testDb.db, approverA, s1.id, "Attempt cancel last sowing")
    } catch (e) {
      expect(e).toBeInstanceOf(ConflictError)
      expect((e as ConflictError).message).toBe("errors.production.lastSowing")
    }

    // Add a resowing S2 on the growing batch
    const s2 = await addSowing(testDb.db, creatorA, batch.id, {
      idempotencyKey: `s2-${crypto.randomUUID()}`,
      opDate: "2026-10-17",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 50,
      resowing: true,
    })

    // Now cancelling S2 with batch.approve succeeds
    const cancelS2 = await cancelOperation(testDb.db, approverA, s2.id, "Cancel second sowing")
    expect(cancelS2.status).toBe("cancelled")
  })

  test("R7: client idempotency: same key twice returns existing operation and consumes stock once", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 1000,
    })

    const fillKey = `fill-idem-${crypto.randomUUID()}`
    const fillPayload = {
      idempotencyKey: fillKey,
      opDate: "2026-10-15",
      goodSachets: 500,
      damagedSachets: 10,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    }

    const f1 = await addFilling(testDb.db, creatorA, batch.id, fillPayload)
    const f2 = await addFilling(testDb.db, creatorA, batch.id, fillPayload)

    expect(f1.id).toBe(f2.id)
    expect(f1.movementGroupId).toBe(f2.movementGroupId)

    // Stock for bags consumed only once: 20 000 - 510 = 19 490
    const [bagBal] = await testDb.asAdmin((admin) =>
      admin.select().from(stockBalances).where(eq(stockBalances.materialId, pre.bagMaterialId))
    )
    expect(bagBal?.onHand).toBe("19490.000")

    // Sowing idempotency
    const sowKey = `sow-idem-${crypto.randomUUID()}`
    const sowPayload = {
      idempotencyKey: sowKey,
      opDate: "2026-10-16",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 200,
    }

    const sow1 = await addSowing(testDb.db, creatorA, batch.id, sowPayload)
    const sow2 = await addSowing(testDb.db, creatorA, batch.id, sowPayload)

    expect(sow1.id).toBe(sow2.id)
    expect(sow1.movementGroupId).toBe(sow2.movementGroupId)
  })

  test("R8: unit validation on bag, substrate, and seed materials", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    // Create a bag material with baseUnit 'g' instead of 'unit'
    const [badBagMat] = await testDb.asAdmin((admin) =>
      admin
        .insert(materials)
        .values({
          tenantId: A.tenantId,
          name: `Bag with wrong unit-${crypto.randomUUID().slice(0, 8)}`,
          category: "bag",
          baseUnit: "g", // wrong! must be "unit"
          active: true,
        })
        .returning({ id: materials.id })
    )
    if (!badBagMat) throw new Error("Failed to insert badBagMat")

    // Create a substrate material with baseUnit 'unit' instead of 'g'
    const [badSubMat] = await testDb.asAdmin((admin) =>
      admin
        .insert(materials)
        .values({
          tenantId: A.tenantId,
          name: `Substrate with wrong unit-${crypto.randomUUID().slice(0, 8)}`,
          category: "soil",
          baseUnit: "unit", // wrong! must be "g"
          active: true,
        })
        .returning({ id: materials.id })
    )
    if (!badSubMat) throw new Error("Failed to insert badSubMat")

    // Create a seed material with baseUnit 'unit' instead of 'g'
    const [badSeedMat] = await testDb.asAdmin((admin) =>
      admin
        .insert(materials)
        .values({
          tenantId: A.tenantId,
          name: `Seed with wrong unit-${crypto.randomUUID().slice(0, 8)}`,
          category: "seed",
          baseUnit: "unit", // wrong! must be "g"
          tracksLots: true,
          active: true,
        })
        .returning({ id: materials.id })
    )
    if (!badSeedMat) throw new Error("Failed to insert badSeedMat")

    const postSeed = await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `init-badseed-${crypto.randomUUID()}`,
      lines: [
        {
          materialId: badSeedMat.id,
          locationId: pre.locationId,
          lotCode: `LOT-BADSEED-${crypto.randomUUID().slice(0, 8)}`,
          qtyMilli: 10_000n,
          costMicro: 1_000_000n,
        },
      ],
    })
    const badSeedLotId = (await testDb.asAdmin((admin) =>
      admin.select({ lotId: stockMovements.lotId }).from(stockMovements).where(eq(stockMovements.id, postSeed.lines[0]!.movementIds[0]!))
    ))[0]!.lotId

    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 1000,
    })

    // 1. Bag material with baseUnit 'g' rejected with errors.stock.unitMismatch
    let bagErr: unknown = null
    try {
      await addFilling(testDb.db, creatorA, batch.id, {
        idempotencyKey: `fill-bad-bag-${crypto.randomUUID()}`,
        opDate: "2026-10-15",
        goodSachets: 100,
        bagMaterialId: badBagMat.id,
        bagLocationId: pre.locationId,
        substrateMaterialId: pre.substrateMaterialId,
        substrateLocationId: pre.locationId,
      })
    } catch (e) {
      bagErr = e
    }
    expect(bagErr).toBeInstanceOf(ValidationError)
    expect((bagErr as ValidationError).fieldErrors.bagMaterialId).toBe("errors.stock.unitMismatch")

    // 2. Substrate material with baseUnit 'unit' rejected with errors.stock.unitMismatch
    let subErr: unknown = null
    try {
      await addFilling(testDb.db, creatorA, batch.id, {
        idempotencyKey: `fill-bad-sub-${crypto.randomUUID()}`,
        opDate: "2026-10-15",
        goodSachets: 100,
        bagMaterialId: pre.bagMaterialId,
        bagLocationId: pre.locationId,
        substrateMaterialId: badSubMat.id,
        substrateLocationId: pre.locationId,
      })
    } catch (e) {
      subErr = e
    }
    expect(subErr).toBeInstanceOf(ValidationError)
    expect((subErr as ValidationError).fieldErrors.substrateMaterialId).toBe("errors.stock.unitMismatch")

    // Advance batch with valid filling
    await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `fill-valid-r8-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 500,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    // 3. Seed material with baseUnit 'unit' rejected with errors.stock.unitMismatch
    let seedErr: unknown = null
    try {
      await addSowing(testDb.db, creatorA, batch.id, {
        idempotencyKey: `sow-bad-seed-${crypto.randomUUID()}`,
        opDate: "2026-10-16",
        seedLotId: badSeedLotId,
        seedLocationId: pre.locationId,
        sachetsSown: 100,
      })
    } catch (e) {
      seedErr = e
    }
    expect(seedErr).toBeInstanceOf(ValidationError)
    expect((seedErr as ValidationError).fieldErrors.seedLotId).toBe("errors.stock.unitMismatch")
  })

  test("resowing is allowed on a growing batch, normal sowing is not", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 1000,
    })

    await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `fill-grow-test-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 1000,
      damagedSachets: 0,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    await addSowing(testDb.db, creatorA, batch.id, {
      idempotencyKey: `sow-grow-test-1-${crypto.randomUUID()}`,
      opDate: "2026-10-16",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 800,
    })

    // Advance to growing
    const finished = await finishProduction(testDb.db, creatorA, batch.id)
    expect(finished.status).toBe("growing")

    // 1. Normal sowing (resowing omitted or false) on growing batch is refused
    let normalSowErr: unknown = null
    try {
      await addSowing(testDb.db, creatorA, batch.id, {
        idempotencyKey: `sow-grow-test-normal-${crypto.randomUUID()}`,
        opDate: "2026-10-17",
        seedLotId: pre.seedLotId,
        seedLocationId: pre.locationId,
        sachetsSown: 50,
      })
    } catch (e) {
      normalSowErr = e
    }
    expect(normalSowErr).toBeInstanceOf(BatchInvalidStatusError)
    expect((normalSowErr as BatchInvalidStatusError).message).toBe("errors.production.invalidStatus")

    // Normal sowing with resowing: false explicitly is also refused
    await expect(
      addSowing(testDb.db, creatorA, batch.id, {
        idempotencyKey: `sow-grow-test-false-${crypto.randomUUID()}`,
        opDate: "2026-10-17",
        seedLotId: pre.seedLotId,
        seedLocationId: pre.locationId,
        sachetsSown: 50,
        resowing: false,
      })
    ).rejects.toThrow(BatchInvalidStatusError)

    // 2. Filling on growing batch is refused
    let fillingErr: unknown = null
    try {
      await addFilling(testDb.db, creatorA, batch.id, {
        idempotencyKey: `fill-grow-test-refused-${crypto.randomUUID()}`,
        opDate: "2026-10-17",
        goodSachets: 100,
        damagedSachets: 0,
        bagMaterialId: pre.bagMaterialId,
        bagLocationId: pre.locationId,
        substrateMaterialId: pre.substrateMaterialId,
        substrateLocationId: pre.locationId,
      })
    } catch (e) {
      fillingErr = e
    }
    expect(fillingErr).toBeInstanceOf(BatchInvalidStatusError)
    expect((fillingErr as BatchInvalidStatusError).message).toBe("errors.production.invalidStatus")

    // 3. Resowing (resowing = true) on growing batch is allowed
    const resowOp = await addSowing(testDb.db, creatorA, batch.id, {
      idempotencyKey: `sow-grow-test-resow-${crypto.randomUUID()}`,
      opDate: "2026-10-17",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 50,
      resowing: true,
    })
    expect(resowOp.id).toBeDefined()
    expect(resowOp.status).toBe("posted")

    // Verify batch remains growing and counts reflect resowing
    const batchDetails = await getBatch(testDb.db, creatorA, batch.id)
    expect(batchDetails.status).toBe("growing")
    expect(batchDetails.counts.sown).toBe(800)
    expect(batchDetails.counts.resown).toBe(50)

    // 4. Cancelled batches refuse everything (normal sowing, resowing, and filling)
    const approverA: TenantContext = {
      tenantId: A.tenantId,
      userId: "approver-a",
      permissions: ["batch.approve", "reports.view.production"],
    }
    await cancelBatch(testDb.db, approverA, batch.id, "Cancel batch test")
    const cancelledBatch = await getBatch(testDb.db, creatorA, batch.id)
    expect(cancelledBatch.status).toBe("cancelled")

    // Resowing on cancelled batch is refused
    await expect(
      addSowing(testDb.db, creatorA, batch.id, {
        idempotencyKey: `sow-cancelled-resow-${crypto.randomUUID()}`,
        opDate: "2026-10-18",
        seedLotId: pre.seedLotId,
        seedLocationId: pre.locationId,
        sachetsSown: 10,
        resowing: true,
      })
    ).rejects.toThrow(BatchInvalidStatusError)

    // Normal sowing on cancelled batch is refused
    await expect(
      addSowing(testDb.db, creatorA, batch.id, {
        idempotencyKey: `sow-cancelled-normal-${crypto.randomUUID()}`,
        opDate: "2026-10-18",
        seedLotId: pre.seedLotId,
        seedLocationId: pre.locationId,
        sachetsSown: 10,
      })
    ).rejects.toThrow(BatchInvalidStatusError)

    // Filling on cancelled batch is refused
    await expect(
      addFilling(testDb.db, creatorA, batch.id, {
        idempotencyKey: `fill-cancelled-${crypto.randomUUID()}`,
        opDate: "2026-10-18",
        goodSachets: 10,
        bagMaterialId: pre.bagMaterialId,
        bagLocationId: pre.locationId,
        substrateMaterialId: pre.substrateMaterialId,
        substrateLocationId: pre.locationId,
      })
    ).rejects.toThrow(BatchInvalidStatusError)
  })

  test("R5: cancelOperation of a sowing cancels that operation's open (due/postponed) tasks in the same transaction", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)

    // Care program for Pine
    const [prog] = await testDb.asAdmin((admin) =>
      admin
        .insert(carePrograms)
        .values({
          tenantId: A.tenantId,
          name: "Care Prog For Resow Cancel",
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

    // Create batch, filling, and initial sowing
    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 500,
      locationId: pre.locationId,
    })

    await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `fill-r5-${crypto.randomUUID()}`,
      opDate: "2026-04-01",
      goodSachets: 500,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    const sowOp1 = await addSowing(testDb.db, creatorA, batch.id, {
      idempotencyKey: `sow1-r5-${crypto.randomUUID()}`,
      opDate: "2026-04-02",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 500,
    })

    // Finish production -> batch becomes growing, care schedules generated for sowOp1
    await finishProduction(testDb.db, creatorA, batch.id)

    const initialTasks = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(careSchedules)
        .where(eq(careSchedules.batchId, batch.id))
    )
    expect(initialTasks.length).toBeGreaterThan(0)
    for (const t of initialTasks) {
      expect(t.sourceOperationId).toBe(sowOp1.id)
    }

    // Now perform a resowing operation on the growing batch
    const resowOp = await addSowing(testDb.db, creatorA, batch.id, {
      idempotencyKey: `resow-r5-${crypto.randomUUID()}`,
      opDate: "2026-04-10",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 50,
      resowing: true,
    })
    expect(resowOp.id).toBeDefined()

    // Tasks generated for resowing should have sourceOperationId = resowOp.id
    const resowTasks = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(careSchedules)
        .where(
          and(
            eq(careSchedules.batchId, batch.id),
            eq(careSchedules.sourceOperationId, resowOp.id)
          )
        )
    )
    expect(resowTasks.length).toBeGreaterThan(0)

    // Mark one resow task as done and one as postponed
    if (resowTasks.length >= 2) {
      await testDb.asAdmin((admin) =>
        admin
          .update(careSchedules)
          .set({ status: "done" })
          .where(eq(careSchedules.id, resowTasks[0]!.id))
      )
      await testDb.asAdmin((admin) =>
        admin
          .update(careSchedules)
          .set({ status: "postponed" })
          .where(eq(careSchedules.id, resowTasks[1]!.id))
      )
    }

    // Approver context for cancelling op on growing batch
    const approverA: TenantContext = {
      tenantId: A.tenantId,
      userId: "approver-a",
      permissions: ["batch.approve", "reports.view.production"],
    }

    // Cancel resowing operation
    const cancelRes = await cancelOperation(testDb.db, approverA, resowOp.id, "Cancel resowing op")
    expect(cancelRes.status).toBe("cancelled")

    // Verify tasks after cancellation:
    // Open tasks (due/postponed) for resowOp must be cancelled
    // Done tasks stay done
    // Initial sowing tasks remain due
    const resowTasksAfter = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(careSchedules)
        .where(
          and(
            eq(careSchedules.batchId, batch.id),
            eq(careSchedules.sourceOperationId, resowOp.id)
          )
        )
    )
    if (resowTasks.length >= 2) {
      const doneTask = resowTasksAfter.find((t) => t.id === resowTasks[0]!.id)
      const postponedTask = resowTasksAfter.find((t) => t.id === resowTasks[1]!.id)
      expect(doneTask?.status).toBe("done")
      expect(postponedTask?.status).toBe("cancelled")
    }
    for (let i = 2; i < resowTasksAfter.length; i++) {
      expect(resowTasksAfter[i]?.status).toBe("cancelled")
    }

    // Initial sowing tasks are still due
    const initialTasksAfter = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(careSchedules)
        .where(
          and(
            eq(careSchedules.batchId, batch.id),
            eq(careSchedules.sourceOperationId, sowOp1.id)
          )
        )
    )
    for (const t of initialTasksAfter) {
      expect(t.status).toBe("due")
    }
  })

  test("filling refused on a ready batch", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)
    const [batch] = await testDb.asAdmin((admin) =>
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
        .returning()
    )
    if (!batch) throw new Error("Failed to insert batch")

    await expect(
      addFilling(testDb.db, creatorA, batch.id, {
        idempotencyKey: `fill-ready-${crypto.randomUUID()}`,
        opDate: "2026-10-15",
        goodSachets: 100,
        bagMaterialId: pre.bagMaterialId,
        bagLocationId: pre.locationId,
        substrateMaterialId: pre.substrateMaterialId,
        substrateLocationId: pre.locationId,
      })
    ).rejects.toBeInstanceOf(BatchInvalidStatusError)
  })

  test("sowing refused on a ready batch", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)
    const [batch] = await testDb.asAdmin((admin) =>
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
        .returning()
    )
    if (!batch) throw new Error("Failed to insert batch")

    await expect(
      addSowing(testDb.db, creatorA, batch.id, {
        idempotencyKey: `sow-ready-normal-${crypto.randomUUID()}`,
        opDate: "2026-10-16",
        seedLotId: pre.seedLotId,
        seedLocationId: pre.locationId,
        sachetsSown: 100,
      })
    ).rejects.toBeInstanceOf(BatchInvalidStatusError)

    await expect(
      addSowing(testDb.db, creatorA, batch.id, {
        idempotencyKey: `sow-ready-resow-${crypto.randomUUID()}`,
        opDate: "2026-10-16",
        seedLotId: pre.seedLotId,
        seedLocationId: pre.locationId,
        sachetsSown: 100,
        resowing: true,
      })
    ).rejects.toBeInstanceOf(BatchInvalidStatusError)
  })

  test("resowing allowed on a growing batch", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)
    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 500,
      locationId: pre.locationId,
    })

    await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `fill-grow-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 500,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    await addSowing(testDb.db, creatorA, batch.id, {
      idempotencyKey: `sow-grow-${crypto.randomUUID()}`,
      opDate: "2026-10-16",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 500,
    })

    await finishProduction(testDb.db, creatorA, batch.id)
    const growingBatch = await getBatch(testDb.db, creatorA, batch.id)
    expect(growingBatch.status).toBe("growing")

    const resowOp = await addSowing(testDb.db, creatorA, batch.id, {
      idempotencyKey: `resow-grow-${crypto.randomUUID()}`,
      opDate: "2026-10-20",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 50,
      resowing: true,
    })

    expect(resowOp.id).toBeDefined()
    expect(resowOp.status).toBe("posted")

    const afterResow = await getBatch(testDb.db, creatorA, batch.id)
    expect(afterResow.status).toBe("growing")
    expect(afterResow.counts.resown).toBe(50)
  })

  test("cancel operation refused on a ready batch", async () => {
    const pre = await seedPrerequisites(A.tenantId, A)
    const batch = await createBatch(testDb.db, creatorA, {
      speciesId: pre.speciesId,
      sachetTypeId: pre.sachetTypeId,
      plannedSachets: 500,
      locationId: pre.locationId,
    })

    const fillOp = await addFilling(testDb.db, creatorA, batch.id, {
      idempotencyKey: `fill-cancel-ready-${crypto.randomUUID()}`,
      opDate: "2026-10-15",
      goodSachets: 500,
      bagMaterialId: pre.bagMaterialId,
      bagLocationId: pre.locationId,
      substrateMaterialId: pre.substrateMaterialId,
      substrateLocationId: pre.locationId,
    })

    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "ready" })
        .where(eq(productionBatches.id, batch.id))
    )

    await expect(
      cancelOperation(testDb.db, A, fillOp.id, "Cancelled on ready")
    ).rejects.toBeInstanceOf(BatchInvalidStatusError)
  })
})
