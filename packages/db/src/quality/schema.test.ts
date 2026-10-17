import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { eq } from "drizzle-orm"

import { DEFAULT_ROLES } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  germinationCounts,
  nurseryStock,
  nurseryStockMovements,
  productionBatches,
  qualityCheckLosses,
  qualityChecks,
  sachetTypes,
  stockLocations,
  tenants,
  treeSpecies,
} from "../schema.ts"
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

function errorMessage(err: unknown): string {
  const e = err as (Error & { cause?: Error }) | null | undefined
  return String(e?.cause?.message ?? e?.message ?? "")
}

async function seedPrerequisites(tenantId: string) {
  return testDb.asAdmin(async (admin) => {
    const [species] = await admin
      .insert(treeSpecies)
      .values({
        tenantId,
        nameAr: `صنوبر-${crypto.randomUUID()}`,
        nameFr: `Pin-${crypto.randomUUID()}`,
        category: "conifer",
      })
      .returning()
    if (!species) throw new Error("failed to seed species")

    const [sachet] = await admin
      .insert(sachetTypes)
      .values({
        tenantId,
        code: `ST-${crypto.randomUUID().slice(0, 8)}`,
        name: "Standard",
      })
      .returning()
    if (!sachet) throw new Error("failed to seed sachet type")

    const [location] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `Planche-${crypto.randomUUID().slice(0, 8)}`,
        type: "growing_area",
      })
      .returning()
    if (!location) throw new Error("failed to seed location")

    const [batch] = await admin
      .insert(productionBatches)
      .values({
        tenantId,
        number: `B-${crypto.randomUUID().slice(0, 8)}`,
        speciesId: species.id,
        sachetTypeId: sachet.id,
        plannedSachets: 1000,
        status: "growing",
      })
      .returning()
    if (!batch) throw new Error("failed to seed batch")

    return { species, sachet, location, batch }
  })
}

describe("quality and ready stock schema, constraints, and RLS", () => {
  test("RLS isolation on the five tables", async () => {
    const { batch: batchA, location: locationA } = await seedPrerequisites(A.tenantId)
    const groupId = crypto.randomUUID()

    const [countA] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(germinationCounts)
        .values({
          tenantId: A.tenantId,
          batchId: batchA.id,
          countDate: "2026-05-15",
          method: "sample",
          samplePct: 10,
          inspected: 100,
          germinated: 92,
          estimatedGerminated: 920,
          status: "draft",
          notes: "Comptage échantillon 10%",
        })
        .returning()
    )
    if (!countA) throw new Error("failed to insert germination count A")

    const [checkA] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(qualityChecks)
        .values({
          tenantId: A.tenantId,
          batchId: batchA.id,
          checkDate: "2026-06-01",
          method: "sample",
          samplePct: 10,
          inspected: 100,
          healthy: 85,
          weak: 10,
          rejected: 5,
          estimatedHealthy: 782,
          criteria: { snapshot: { minAgeDays: 60 }, checklist: { minAgeDays: true } },
          status: "draft",
          notes: "Contrôle qualité 1",
        })
        .returning()
    )
    if (!checkA) throw new Error("failed to insert quality check A")

    const [lossA] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(qualityCheckLosses)
        .values({
          tenantId: A.tenantId,
          checkId: checkA.id,
          cause: "disease",
          count: 5,
        })
        .returning()
    )
    if (!lossA) throw new Error("failed to insert quality check loss A")

    const [stockA] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(nurseryStock)
        .values({
          tenantId: A.tenantId,
          batchId: batchA.id,
          locationId: locationA.id,
          onHand: 782,
          reserved: 0,
        })
        .returning()
    )
    if (!stockA) throw new Error("failed to insert nursery stock A")

    const [movementA] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(nurseryStockMovements)
        .values({
          tenantId: A.tenantId,
          groupId,
          batchId: batchA.id,
          locationId: locationA.id,
          type: "ready_in",
          qty: 782,
          reason: "Quality check approved",
        })
        .returning()
    )
    if (!movementA) throw new Error("failed to insert nursery stock movement A")

    // Tenant B sees none of Tenant A's records across all five tables
    const bCounts = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(germinationCounts)
    )
    expect(bCounts).toEqual([])

    const bChecks = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(qualityChecks)
    )
    expect(bChecks).toEqual([])

    const bLosses = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(qualityCheckLosses)
    )
    expect(bLosses).toEqual([])

    const bStock = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(nurseryStock)
    )
    expect(bStock).toEqual([])

    const bMovements = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(nurseryStockMovements)
    )
    expect(bMovements).toEqual([])

    // Tenant A sees its own records
    const aCounts = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(germinationCounts)
    )
    expect(aCounts).toHaveLength(1)
    expect(aCounts[0]?.id).toBe(countA.id)

    const aChecks = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(qualityChecks)
    )
    expect(aChecks).toHaveLength(1)
    expect(aChecks[0]?.id).toBe(checkA.id)

    const aLosses = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(qualityCheckLosses)
    )
    expect(aLosses).toHaveLength(1)
    expect(aLosses[0]?.id).toBe(lossA.id)

    const aStock = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(nurseryStock)
    )
    expect(aStock).toHaveLength(1)
    expect(aStock[0]?.id).toBe(stockA.id)

    const aMovements = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(nurseryStockMovements)
    )
    expect(aMovements).toHaveLength(1)
    expect(aMovements[0]?.id).toBe(movementA.id)
  })

  test("nursery stock movements are append-only", async () => {
    const { batch, location } = await seedPrerequisites(A.tenantId)
    const groupId = crypto.randomUUID()

    const [inserted] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(nurseryStockMovements)
        .values({
          tenantId: A.tenantId,
          groupId,
          batchId: batch.id,
          locationId: location.id,
          type: "ready_in",
          qty: 500,
        })
        .returning()
    )
    if (!inserted) throw new Error("failed to insert nursery movement")

    // app_user cannot update movements
    let updateError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .update(nurseryStockMovements)
          .set({ reason: "tampered" })
          .where(eq(nurseryStockMovements.id, inserted.id))
      )
    } catch (err) {
      updateError = err
    }
    expect(updateError).not.toBeNull()
    expect(errorMessage(updateError)).toMatch(/permission denied|append-only/i)

    // app_user cannot delete movements
    let deleteError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .delete(nurseryStockMovements)
          .where(eq(nurseryStockMovements.id, inserted.id))
      )
    } catch (err) {
      deleteError = err
    }
    expect(deleteError).not.toBeNull()
    expect(errorMessage(deleteError)).toMatch(/permission denied|append-only/i)

    // admin / owner update blocked by trigger
    let adminUpdateError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin
          .update(nurseryStockMovements)
          .set({ reason: "tampered-by-admin" })
          .where(eq(nurseryStockMovements.id, inserted.id))
      )
    } catch (err) {
      adminUpdateError = err
    }
    expect(adminUpdateError).not.toBeNull()
    expect(errorMessage(adminUpdateError)).toMatch(/nursery_stock_movements is append-only/)

    // admin / owner delete blocked by trigger
    let adminDeleteError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin
          .delete(nurseryStockMovements)
          .where(eq(nurseryStockMovements.id, inserted.id))
      )
    } catch (err) {
      adminDeleteError = err
    }
    expect(adminDeleteError).not.toBeNull()
    expect(errorMessage(adminDeleteError)).toMatch(/nursery_stock_movements is append-only/)

    // Record remains untouched
    const [remaining] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(nurseryStockMovements)
        .where(eq(nurseryStockMovements.id, inserted.id))
    )
    expect(remaining).toBeDefined()
    expect(remaining?.reason).toBeNull()
  })

  test("quality counts must add up", async () => {
    const { batch } = await seedPrerequisites(A.tenantId)

    // Mismatched counts: inspected 100, but healthy 80 + weak 10 + rejected 5 = 95 != 100
    let mismatchError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(qualityChecks).values({
          tenantId: A.tenantId,
          batchId: batch.id,
          checkDate: "2026-06-01",
          method: "sample",
          samplePct: 10,
          inspected: 100,
          healthy: 80,
          weak: 10,
          rejected: 5,
        })
      )
    } catch (err) {
      mismatchError = err
    }
    expect(mismatchError).not.toBeNull()
    expect(errorMessage(mismatchError)).toMatch(/quality_checks_counts_check|check/i)

    // Valid counts: healthy 85 + weak 10 + rejected 5 = 100
    const [validCheck] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(qualityChecks)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          checkDate: "2026-06-01",
          method: "sample",
          samplePct: 10,
          inspected: 100,
          healthy: 85,
          weak: 10,
          rejected: 5,
          status: "draft",
        })
        .returning()
    )
    expect(validCheck).toBeDefined()
    expect(validCheck?.inspected).toBe(100)
    expect(validCheck?.healthy).toBe(85)
  })

  test("ready stock cannot go negative", async () => {
    const { batch, location } = await seedPrerequisites(A.tenantId)

    // Negative onHand must fail
    let negativeOnHandError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(nurseryStock).values({
          tenantId: A.tenantId,
          batchId: batch.id,
          locationId: location.id,
          onHand: -10,
          reserved: 0,
        })
      )
    } catch (err) {
      negativeOnHandError = err
    }
    expect(negativeOnHandError).not.toBeNull()
    expect(errorMessage(negativeOnHandError)).toMatch(/nursery_stock_on_hand_check|check/i)

    // Negative reserved must fail
    let negativeReservedError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(nurseryStock).values({
          tenantId: A.tenantId,
          batchId: batch.id,
          locationId: location.id,
          onHand: 10,
          reserved: -5,
        })
      )
    } catch (err) {
      negativeReservedError = err
    }
    expect(negativeReservedError).not.toBeNull()
    expect(errorMessage(negativeReservedError)).toMatch(/nursery_stock_reserved_check|check/i)

    // reserved > onHand must fail
    let reservedExceedsError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(nurseryStock).values({
          tenantId: A.tenantId,
          batchId: batch.id,
          locationId: location.id,
          onHand: 10,
          reserved: 20,
        })
      )
    } catch (err) {
      reservedExceedsError = err
    }
    expect(reservedExceedsError).not.toBeNull()
    expect(errorMessage(reservedExceedsError)).toMatch(/nursery_stock_reserved_le_on_hand|check/i)

    // Valid insert succeeds
    const [validStock] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(nurseryStock)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          locationId: location.id,
          onHand: 50,
          reserved: 10,
        })
        .returning()
    )
    if (!validStock) throw new Error("failed to insert valid stock")
    expect(validStock.onHand).toBe(50)
    expect(validStock.reserved).toBe(10)

    // Updating onHand below zero must fail
    let updateNegativeError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .update(nurseryStock)
          .set({ onHand: -1 })
          .where(eq(nurseryStock.id, validStock.id))
      )
    } catch (err) {
      updateNegativeError = err
    }
    expect(updateNegativeError).not.toBeNull()
    expect(errorMessage(updateNegativeError)).toMatch(/nursery_stock_on_hand_check|check/i)
  })

  test("batch status accepts ready and closed", async () => {
    const { species, sachet } = await seedPrerequisites(A.tenantId)

    // Batch with status 'quality_review'
    const [batchReview] = await testDb.asAdmin((admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: `B-REV-${crypto.randomUUID().slice(0, 8)}`,
          speciesId: species.id,
          sachetTypeId: sachet.id,
          plannedSachets: 500,
          status: "quality_review",
        })
        .returning()
    )
    if (!batchReview) throw new Error("failed to insert quality_review batch")
    expect(batchReview.status).toBe("quality_review")

    // Batch with status 'ready'
    const [batchReady] = await testDb.asAdmin((admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: `B-RDY-${crypto.randomUUID().slice(0, 8)}`,
          speciesId: species.id,
          sachetTypeId: sachet.id,
          plannedSachets: 500,
          status: "ready",
        })
        .returning()
    )
    if (!batchReady) throw new Error("failed to insert ready batch")
    expect(batchReady.status).toBe("ready")

    // Batch with status 'closed', closedAt and closeNote
    const now = new Date()
    const [batchClosed] = await testDb.asAdmin((admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: `B-CLS-${crypto.randomUUID().slice(0, 8)}`,
          speciesId: species.id,
          sachetTypeId: sachet.id,
          plannedSachets: 500,
          status: "closed",
          closedAt: now,
          closeNote: "All ready seedlings distributed",
        })
        .returning()
    )
    if (!batchClosed) throw new Error("failed to insert closed batch")
    expect(batchClosed.status).toBe("closed")
    expect(batchClosed.closedAt).not.toBeNull()
    expect(batchClosed.closeNote).toBe("All ready seedlings distributed")

    // Transition existing batch from ready to closed
    const [updatedToClosed] = await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({
          status: "closed",
          closedAt: now,
          closeNote: "Closing batch after final check",
        })
        .where(eq(productionBatches.id, batchReady.id))
        .returning()
    )
    if (!updatedToClosed) throw new Error("failed to update batch to closed")
    expect(updatedToClosed.status).toBe("closed")

    // Invalid status rejected by check constraint
    let invalidStatusError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin
          .insert(productionBatches)
          .values({
            tenantId: A.tenantId,
            number: `B-INV-${crypto.randomUUID().slice(0, 8)}`,
            speciesId: species.id,
            sachetTypeId: sachet.id,
            plannedSachets: 500,
            status: "invalid_status",
          })
      )
    } catch (err) {
      invalidStatusError = err
    }
    expect(invalidStatusError).not.toBeNull()
    expect(errorMessage(invalidStatusError)).toMatch(/production_batches_status_check|check/i)
  })

  test("germination counts germinated cannot exceed inspected", async () => {
    const { batch } = await seedPrerequisites(A.tenantId)

    let exceedsError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(germinationCounts).values({
          tenantId: A.tenantId,
          batchId: batch.id,
          countDate: "2026-05-15",
          method: "full",
          inspected: 100,
          germinated: 105,
        })
      )
    } catch (err) {
      exceedsError = err
    }
    expect(exceedsError).not.toBeNull()
    expect(errorMessage(exceedsError)).toMatch(/germination_counts_germinated_check|check/i)
  })

  test("nursery movement quantity cannot be zero", async () => {
    const { batch, location } = await seedPrerequisites(A.tenantId)

    let zeroError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(nurseryStockMovements).values({
          tenantId: A.tenantId,
          groupId: crypto.randomUUID(),
          batchId: batch.id,
          locationId: location.id,
          type: "ready_in",
          qty: 0,
        })
      )
    } catch (err) {
      zeroError = err
    }
    expect(zeroError).not.toBeNull()
    expect(errorMessage(zeroError)).toMatch(/nursery_stock_movements_qty_nonzero|check/i)
  })

  test("nursery stock balance is unique per tenant, batch, and location", async () => {
    const { batch, location } = await seedPrerequisites(A.tenantId)

    const [stock1] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(nurseryStock)
        .values({
          tenantId: A.tenantId,
          batchId: batch.id,
          locationId: location.id,
          onHand: 100,
          reserved: 0,
        })
        .returning()
    )
    expect(stock1).toBeDefined()

    let duplicateError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(nurseryStock).values({
          tenantId: A.tenantId,
          batchId: batch.id,
          locationId: location.id,
          onHand: 50,
          reserved: 0,
        })
      )
    } catch (err) {
      duplicateError = err
    }
    expect(duplicateError).not.toBeNull()
    expect(errorMessage(duplicateError)).toMatch(/nursery_stock_key|unique/i)
  })
})
