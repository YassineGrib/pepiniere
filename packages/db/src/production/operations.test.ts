import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { eq } from "drizzle-orm"

import {
  DEFAULT_ROLES,
  ValidationError,
  NotFoundError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  materials,
  sachetTypes,
  seedProfiles,
  stockBalances,
  stockLocations,
  stockMovements,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { postStock } from "../stock/posting.ts"
import { type TenantContext } from "../tenant.ts"
import { createBatch, getBatch } from "./batches.ts"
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
      opDate: "2026-10-16",
      seedLotId: pre.seedLotId,
      seedLocationId: pre.locationId,
      sachetsSown: 800,
    })

    // Try sow 300 sachets (available is 1000 - 800 = 200) -> refused with params.available "200"
    let thrownError: unknown = null
    try {
      await addSowing(testDb.db, creatorA, batch.id, {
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
})
