import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { eq } from "drizzle-orm"

import { DEFAULT_ROLES } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  batchOperations,
  materials,
  productionBatches,
  productionRunInputs,
  productionRuns,
  sachetTypes,
  soilRecipes,
  stockLocations,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { nextDocumentNumber } from "../purchasing/numbering.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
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
  B = { tenantId: tenantB, userId: "owner-b", permissions: DEFAULT_ROLES.owner }
})

afterEach(async () => {
  await testDb.close()
})

async function seedPrerequisites(tenantId: string) {
  return testDb.asAdmin(async (admin) => {
    const [mat] = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `Material-${crypto.randomUUID()}`,
        category: "soil",
        baseUnit: "g",
        tracksLots: false,
        tracksExpiry: false,
      })
      .returning({ id: materials.id })

    const [loc] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `Hangar-${crypto.randomUUID()}`,
        type: "warehouse",
      })
      .returning({ id: stockLocations.id })

    const [species] = await admin
      .insert(treeSpecies)
      .values({
        tenantId,
        nameAr: `SpeciesAr-${crypto.randomUUID()}`,
        nameFr: `SpeciesFr-${crypto.randomUUID()}`,
        category: "forestier",
      })
      .returning({ id: treeSpecies.id })

    const [sachet] = await admin
      .insert(sachetTypes)
      .values({
        tenantId,
        code: `S-${crypto.randomUUID().slice(0, 6)}`,
        name: "Standard 10x20",
      })
      .returning({ id: sachetTypes.id })

    const [recipe] = await admin
      .insert(soilRecipes)
      .values({
        tenantId,
        name: `Recipe-${crypto.randomUUID()}`,
        version: 1,
        status: "approved",
        fertilizerStage: "initial",
      })
      .returning({ id: soilRecipes.id })

    if (!mat || !loc || !species || !sachet || !recipe) {
      throw new Error("Failed to seed prerequisites")
    }

    return {
      materialId: mat.id,
      locationId: loc.id,
      speciesId: species.id,
      sachetTypeId: sachet.id,
      recipeId: recipe.id,
    }
  })
}

describe("production tables and RLS isolation", () => {
  test("RLS isolation on the four tables", async () => {
    const seedsA = await seedPrerequisites(A.tenantId)
    const seedsB = await seedPrerequisites(B.tenantId)

    // 1. Insert production_runs for Tenant A
    const runA = await runAsTenant(testDb.db, A, null, async (tx) => {
      const [inserted] = await tx
        .insert(productionRuns)
        .values({
          tenantId: A.tenantId,
          number: "RUN-2026-00001",
          type: "sieving",
          runDate: "2026-05-10",
          status: "pending_approval",
          outputMaterialId: seedsA.materialId,
          outputLocationId: seedsA.locationId,
          outputQty: "850.000",
          wasteQty: "150.000",
        })
        .returning()
      if (!inserted) throw new Error("Failed to insert run for tenant A")
      return inserted
    })

    // 2. Insert production_run_inputs for Tenant A
    const inputA = await runAsTenant(testDb.db, A, null, async (tx) => {
      const [inserted] = await tx
        .insert(productionRunInputs)
        .values({
          tenantId: A.tenantId,
          runId: runA.id,
          position: 1,
          materialId: seedsA.materialId,
          locationId: seedsA.locationId,
          qty: "1000.000",
        })
        .returning()
      if (!inserted) throw new Error("Failed to insert run input for tenant A")
      return inserted
    })

    // 3. Insert production_batches for Tenant A
    const batchA = await runAsTenant(testDb.db, A, null, async (tx) => {
      const [inserted] = await tx
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: "NUR-2026-00001",
          speciesId: seedsA.speciesId,
          sachetTypeId: seedsA.sachetTypeId,
          recipeId: seedsA.recipeId,
          plannedSachets: 5000,
          locationId: seedsA.locationId,
          status: "draft",
        })
        .returning()
      if (!inserted) throw new Error("Failed to insert batch for tenant A")
      return inserted
    })

    // 4. Insert batch_operations for Tenant A
    const opA = await runAsTenant(testDb.db, A, null, async (tx) => {
      const [inserted] = await tx
        .insert(batchOperations)
        .values({
          tenantId: A.tenantId,
          batchId: batchA.id,
          type: "filling",
          opDate: "2026-05-11",
          status: "posted",
          movementGroupId: crypto.randomUUID(),
          goodSachets: 1000,
          damagedSachets: 20,
          bagMaterialId: seedsA.materialId,
          substrateMaterialId: seedsA.materialId,
          substrateQty: "1500.000",
        })
        .returning()
      if (!inserted) throw new Error("Failed to insert batch op for tenant A")
      return inserted
    })

    // Verify Tenant A sees all rows
    await runAsTenant(testDb.db, A, null, async (tx) => {
      const runs = await tx.select().from(productionRuns).where(eq(productionRuns.id, runA.id))
      expect(runs).toHaveLength(1)
      expect(runs[0]?.number).toBe("RUN-2026-00001")

      const inputs = await tx.select().from(productionRunInputs).where(eq(productionRunInputs.id, inputA.id))
      expect(inputs).toHaveLength(1)

      const batches = await tx.select().from(productionBatches).where(eq(productionBatches.id, batchA.id))
      expect(batches).toHaveLength(1)
      expect(batches[0]?.number).toBe("NUR-2026-00001")

      const ops = await tx.select().from(batchOperations).where(eq(batchOperations.id, opA.id))
      expect(ops).toHaveLength(1)
      expect(ops[0]?.goodSachets).toBe(1000)
    })

    // Verify Tenant B cannot see any of Tenant A's rows
    await runAsTenant(testDb.db, B, null, async (tx) => {
      const runs = await tx.select().from(productionRuns).where(eq(productionRuns.id, runA.id))
      expect(runs).toHaveLength(0)

      const inputs = await tx.select().from(productionRunInputs).where(eq(productionRunInputs.id, inputA.id))
      expect(inputs).toHaveLength(0)

      const batches = await tx.select().from(productionBatches).where(eq(productionBatches.id, batchA.id))
      expect(batches).toHaveLength(0)

      const ops = await tx.select().from(batchOperations).where(eq(batchOperations.id, opA.id))
      expect(ops).toHaveLength(0)
    })

    // Verify Tenant B can insert its own rows with the SAME numbers without collision
    await runAsTenant(testDb.db, B, null, async (tx) => {
      const [runB] = await tx
        .insert(productionRuns)
        .values({
          tenantId: B.tenantId,
          number: "RUN-2026-00001",
          type: "mixing",
          runDate: "2026-05-10",
          status: "pending_approval",
          outputMaterialId: seedsB.materialId,
          outputLocationId: seedsB.locationId,
          outputQty: "500.000",
        })
        .returning()
      expect(runB?.number).toBe("RUN-2026-00001")

      const [batchB] = await tx
        .insert(productionBatches)
        .values({
          tenantId: B.tenantId,
          number: "NUR-2026-00001",
          speciesId: seedsB.speciesId,
          sachetTypeId: seedsB.sachetTypeId,
          plannedSachets: 3000,
          status: "draft",
        })
        .returning()
      expect(batchB?.number).toBe("NUR-2026-00001")
    })

    // Verify Tenant A cannot duplicate its own run or batch number
    await expect(
      runAsTenant(testDb.db, A, null, async (tx) => {
        await tx.insert(productionRuns).values({
          tenantId: A.tenantId,
          number: "RUN-2026-00001",
          type: "mixing",
          runDate: "2026-05-10",
          status: "pending_approval",
          outputMaterialId: seedsA.materialId,
          outputLocationId: seedsA.locationId,
          outputQty: "500.000",
        })
      })
    ).rejects.toThrow()

    await expect(
      runAsTenant(testDb.db, A, null, async (tx) => {
        await tx.insert(productionBatches).values({
          tenantId: A.tenantId,
          number: "NUR-2026-00001",
          speciesId: seedsA.speciesId,
          sachetTypeId: seedsA.sachetTypeId,
          plannedSachets: 2000,
          status: "draft",
        })
      })
    ).rejects.toThrow()
  })

  test("production table check constraints enforce valid types and statuses", async () => {
    const seeds = await seedPrerequisites(A.tenantId)

    // Run type check
    await expect(
      runAsTenant(testDb.db, A, null, async (tx) => {
        await tx.insert(productionRuns).values({
          tenantId: A.tenantId,
          number: "RUN-2026-99991",
          type: "invalid_type",
          runDate: "2026-05-10",
          status: "pending_approval",
          outputMaterialId: seeds.materialId,
          outputLocationId: seeds.locationId,
          outputQty: "100.000",
        })
      })
    ).rejects.toThrow()

    // Run status check
    await expect(
      runAsTenant(testDb.db, A, null, async (tx) => {
        await tx.insert(productionRuns).values({
          tenantId: A.tenantId,
          number: "RUN-2026-99992",
          type: "sieving",
          runDate: "2026-05-10",
          status: "invalid_status",
          outputMaterialId: seeds.materialId,
          outputLocationId: seeds.locationId,
          outputQty: "100.000",
        })
      })
    ).rejects.toThrow()

    // Batch status check
    await expect(
      runAsTenant(testDb.db, A, null, async (tx) => {
        await tx.insert(productionBatches).values({
          tenantId: A.tenantId,
          number: "NUR-2026-99991",
          speciesId: seeds.speciesId,
          sachetTypeId: seeds.sachetTypeId,
          plannedSachets: 100,
          status: "invalid_status",
        })
      })
    ).rejects.toThrow()

    // Batch planned sachets positive check
    await expect(
      runAsTenant(testDb.db, A, null, async (tx) => {
        await tx.insert(productionBatches).values({
          tenantId: A.tenantId,
          number: "NUR-2026-99992",
          speciesId: seeds.speciesId,
          sachetTypeId: seeds.sachetTypeId,
          plannedSachets: 0,
          status: "draft",
        })
      })
    ).rejects.toThrow()

    // Batch operation type check
    const [validBatch] = await runAsTenant(testDb.db, A, null, async (tx) =>
      tx
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: "NUR-2026-99993",
          speciesId: seeds.speciesId,
          sachetTypeId: seeds.sachetTypeId,
          plannedSachets: 1000,
          status: "draft",
        })
        .returning()
    )
    if (!validBatch) throw new Error("Failed to create valid batch")

    await expect(
      runAsTenant(testDb.db, A, null, async (tx) => {
        await tx.insert(batchOperations).values({
          tenantId: A.tenantId,
          batchId: validBatch.id,
          type: "invalid_op",
          opDate: "2026-05-10",
          status: "posted",
          movementGroupId: crypto.randomUUID(),
        })
      })
    ).rejects.toThrow()

    // Batch operation status check
    await expect(
      runAsTenant(testDb.db, A, null, async (tx) => {
        await tx.insert(batchOperations).values({
          tenantId: A.tenantId,
          batchId: validBatch.id,
          type: "filling",
          opDate: "2026-05-10",
          status: "invalid_status",
          movementGroupId: crypto.randomUUID(),
        })
      })
    ).rejects.toThrow()
  })

  test("nextDocumentNumber works for batch and run keys independently", async () => {
    const date = new Date("2026-05-10T12:00:00Z")

    await runAsTenant(testDb.db, A, null, async (tx) => {
      const batch1 = await nextDocumentNumber(tx, A, "batch", "NUR-{YYYY}-{#####}", date)
      expect(batch1).toBe("NUR-2026-00001")

      const batch2 = await nextDocumentNumber(tx, A, "batch", "NUR-{YYYY}-{#####}", date)
      expect(batch2).toBe("NUR-2026-00002")

      const run1 = await nextDocumentNumber(tx, A, "run", "RUN-{YYYY}-{#####}", date)
      expect(run1).toBe("RUN-2026-00001")

      const run2 = await nextDocumentNumber(tx, A, "run", "RUN-{YYYY}-{#####}", date)
      expect(run2).toBe("RUN-2026-00002")

      const purchase1 = await nextDocumentNumber(tx, A, "purchase", "ACH-{YYYY}-{#####}", date)
      expect(purchase1).toBe("ACH-2026-00001")
    })
  })
})
