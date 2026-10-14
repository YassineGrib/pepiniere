import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { and, eq } from "drizzle-orm"

import {
  DEFAULT_ROLES,
  NotFoundError,
  ValidationError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  batchOperations,
  nurseryStock,
  nurseryStockMovements,
  productionBatches,
  qualityCriteria,
  sachetTypes,
  stockLocations,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import {
  approveGerminationCount,
  createGerminationCount,
} from "./germination.ts"
import {
  approveQualityCheck,
  cancelQualityCheck,
  createQualityCheck,
  getQualityAvailability,
  listQualityChecks,
} from "./checks.ts"
import { getBatch } from "../production/batches.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let agronomistA: TenantContext
let approverA: TenantContext
let viewerA: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([
        { name: "Pépinière A", slug: `pepiniere-a-${crypto.randomUUID()}` },
      ])
      .returning({ id: tenants.id })
  )
  const tenantA = rows[0]?.id
  if (!tenantA) throw new Error("failed to seed tenant")

  A = { tenantId: tenantA, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  agronomistA = {
    tenantId: tenantA,
    userId: "agronomist-a",
    permissions: ["care.record", "batch.create", "reports.view.agronomy"],
  }
  approverA = {
    tenantId: tenantA,
    userId: "approver-a",
    permissions: ["quality.approve", "batch.approve", "care.record", "batch.create", "reports.view.agronomy"],
  }
  viewerA = {
    tenantId: tenantA,
    userId: "viewer-a",
    permissions: DEFAULT_ROLES.viewer,
  }
})

afterEach(async () => {
  await testDb.close()
})

async function seedBatchSetup(tenantId: string, sownCount: number, status: string = "growing") {
  return testDb.asAdmin(async (admin) => {
    const [species] = await admin
      .insert(treeSpecies)
      .values({
        tenantId,
        nameAr: "صنوبر حلبي",
        nameFr: "Pin d'Alep",
        category: "conifere",
        active: true,
      })
      .returning({ id: treeSpecies.id })
    if (!species) throw new Error("Failed to insert species")

    // Insert criteria for species
    await admin.insert(qualityCriteria).values({
      tenantId,
      speciesId: species.id,
      minAgeDays: 90,
      minHeightCm: 15,
      minStemMm: 2.5,
      rootCriteria: "Pivot droit, chevelu abondant",
      hardeningDays: 14,
    })

    const [sachetType] = await admin
      .insert(sachetTypes)
      .values({
        tenantId,
        code: `ST-${crypto.randomUUID().slice(0, 8)}`,
        name: "Sachet standard",
        active: true,
      })
      .returning({ id: sachetTypes.id })
    if (!sachetType) throw new Error("Failed to insert sachetType")

    const [locA] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: "Planche A",
        type: "growing_bed",
        active: true,
      })
      .returning({ id: stockLocations.id })
    if (!locA) throw new Error("Failed to insert locA")

    const [locB] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: "Planche B",
        type: "growing_bed",
        active: true,
      })
      .returning({ id: stockLocations.id })
    if (!locB) throw new Error("Failed to insert locB")

    const [batch] = await admin
      .insert(productionBatches)
      .values({
        tenantId,
        number: `NUR-${crypto.randomUUID().slice(0, 8)}`,
        speciesId: species.id,
        sachetTypeId: sachetType.id,
        plannedSachets: sownCount,
        status,
      })
      .returning({ id: productionBatches.id, number: productionBatches.number })
    if (!batch) throw new Error("Failed to insert batch")

    await admin.insert(batchOperations).values({
      tenantId,
      batchId: batch.id,
      type: "sowing",
      opDate: "2026-10-15",
      status: "posted",
      movementGroupId: crypto.randomUUID(),
      sachetsSown: sownCount,
      resowing: false,
    })

    return {
      batchId: batch.id,
      batchNumber: batch.number,
      speciesId: species.id,
      locationAId: locA.id,
      locationBId: locB.id,
    }
  })
}

describe("quality checks repository", () => {
  test("sample extrapolation", async () => {
    // 1 000 sown, sample 100 inspected / 92 germinated → 920;
    // check sample 100 → 85 / 10 / 5 on 920 → 782
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    // Germination: sample 100 inspected / 92 germinated -> 920
    const germ = await createGerminationCount(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-20",
      method: "sample",
      samplePct: 10,
      inspected: 100,
      germinated: 92,
    })
    expect(germ.estimatedGerminated).toBe(920)

    // Approve germination count so batch figure is 920
    await approveGerminationCount(testDb.db, approverA, germ.id)

    // Quality check: sample 100 inspected, 85 healthy / 10 weak / 5 rejected on 920 available -> 782
    const check = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-25",
      method: "sample",
      samplePct: 10,
      inspected: 100,
      healthy: 85,
      weak: 10,
      rejected: 5,
      losses: [
        { cause: "disease", count: 3 },
        { cause: "drought", count: 2 },
      ],
      criteria: {
        minAgeDays: true,
        minHeightCm: true,
        minStemMm: true,
      },
      notes: "Contrôle qualité sur échantillon",
    })

    expect(check.id).toBeDefined()
    expect(check.inspected).toBe(100)
    expect(check.healthy).toBe(85)
    expect(check.weak).toBe(10)
    expect(check.rejected).toBe(5)
    expect(check.estimatedHealthy).toBe(782)
    expect(check.losses.length).toBe(2)
    expect(check.criteriaSnapshot?.minAgeDays).toBe(90)
    expect(check.criteriaChecklist.minAgeDays).toBe(true)

    // Starting a quality check moved the batch from growing -> quality_review
    const batch = await getBatch(testDb.db, agronomistA, setup.batchId)
    expect(batch.status).toBe("quality_review")
  })

  test("approving a quality check creates ready stock", async () => {
    // approve 850 (full method) split 500 @ A + 350 @ B -> two ready_in movements, batch ready, balances 500 / 350
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    const check = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-25",
      method: "full",
      inspected: 1000,
      healthy: 850,
      weak: 100,
      rejected: 50,
      losses: [{ cause: "damage", count: 50 }],
    })
    expect(check.estimatedHealthy).toBe(850)

    // Approve check splitting 850 into 500 @ Planche A and 350 @ Planche B
    const approved = await approveQualityCheck(testDb.db, approverA, check.id, [
      { locationId: setup.locationAId, qty: 500 },
      { locationId: setup.locationBId, qty: 350 },
    ])

    expect(approved.batchStatus).toBe("ready")
    expect(approved.check.status).toBe("approved")
    expect(approved.stockMovementGroupId).toBeDefined()

    // Batch status is ready
    const batch = await getBatch(testDb.db, approverA, setup.batchId)
    expect(batch.status).toBe("ready")

    // Check nursery stock balances: 500 @ A, 350 @ B
    const balances = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, setup.batchId)
          )
        )
    )

    const balA = balances.find((b) => b.locationId === setup.locationAId)
    const balB = balances.find((b) => b.locationId === setup.locationBId)
    expect(balA?.onHand).toBe(500)
    expect(balB?.onHand).toBe(350)

    // Movements created
    const movements = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, A.tenantId),
            eq(nurseryStockMovements.batchId, setup.batchId)
          )
        )
    )
    expect(movements.length).toBe(2)
    expect(movements.every((m) => m.type === "ready_in")).toBe(true)
    expect(movements.every((m) => m.refType === "quality_check")).toBe(true)
    expect(movements.every((m) => m.refId === check.id)).toBe(true)
  })

  test("split must equal the healthy estimate", async () => {
    // 1 000 sown, check with healthy = 850
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    const check = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-25",
      method: "full",
      inspected: 1000,
      healthy: 850,
      weak: 100,
      rejected: 50,
      losses: [{ cause: "damage", count: 50 }],
    })
    expect(check.estimatedHealthy).toBe(850)

    // 1. Split summing to less (500 + 300 = 800 < 850) -> ValidationError with errors.quality.splitMismatch
    let underErr: unknown = null
    try {
      await approveQualityCheck(testDb.db, approverA, check.id, [
        { locationId: setup.locationAId, qty: 500 },
        { locationId: setup.locationBId, qty: 300 },
      ])
    } catch (err) {
      underErr = err
    }
    expect(underErr).toBeInstanceOf(ValidationError)
    expect((underErr as ValidationError).fieldErrors.split).toBe("errors.quality.splitMismatch")

    // Verify no nursery stock rows or movements created
    const stockRowsUnder = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, setup.batchId)
          )
        )
    )
    expect(stockRowsUnder.length).toBe(0)

    const movementsUnder = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, A.tenantId),
            eq(nurseryStockMovements.batchId, setup.batchId)
          )
        )
    )
    expect(movementsUnder.length).toBe(0)

    // 2. Split with a duplicate location -> refused with ValidationError errors.field.duplicate
    let dupErr: unknown = null
    try {
      await approveQualityCheck(testDb.db, approverA, check.id, [
        { locationId: setup.locationAId, qty: 500 },
        { locationId: setup.locationAId, qty: 350 },
      ])
    } catch (err) {
      dupErr = err
    }
    expect(dupErr).toBeInstanceOf(ValidationError)
    expect((dupErr as ValidationError).fieldErrors.split).toBe("errors.field.duplicate")

    // Verify still no nursery stock rows or movements created
    const stockRowsDup = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, setup.batchId)
          )
        )
    )
    expect(stockRowsDup.length).toBe(0)

    const movementsDup = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, A.tenantId),
            eq(nurseryStockMovements.batchId, setup.batchId)
          )
        )
    )
    expect(movementsDup.length).toBe(0)

    // Batch remains in quality_review
    const batch = await getBatch(testDb.db, approverA, setup.batchId)
    expect(batch.status).toBe("quality_review")
  })

  test("counts must add up", async () => {
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    // 1. healthy + weak + rejected != inspected -> rejected with errors.quality.countsMismatch
    await expect(
      createQualityCheck(testDb.db, agronomistA, setup.batchId, {
        date: "2026-10-25",
        method: "full",
        inspected: 100,
        healthy: 80,
        weak: 10,
        rejected: 5, // Sum = 95 != 100
      })
    ).rejects.toMatchObject({
      fieldErrors: { inspected: "errors.quality.countsMismatch" },
    })

    // 2. losses > rejected -> rejected with errors.quality.lossesExceedRejected
    await expect(
      createQualityCheck(testDb.db, agronomistA, setup.batchId, {
        date: "2026-10-25",
        method: "full",
        inspected: 100,
        healthy: 85,
        weak: 10,
        rejected: 5,
        losses: [
          { cause: "disease", count: 4 },
          { cause: "pests", count: 3 }, // Sum = 7 > 5
        ],
      })
    ).rejects.toMatchObject({
      fieldErrors: { losses: "errors.quality.lossesExceedRejected" },
    })
  })

  test("quality check on a non-growing batch refused", async () => {
    // Draft batch
    const draftSetup = await seedBatchSetup(A.tenantId, 1000, "draft")

    await expect(
      createQualityCheck(testDb.db, agronomistA, draftSetup.batchId, {
        date: "2026-10-25",
        method: "full",
        inspected: 100,
        healthy: 90,
        weak: 10,
        rejected: 0,
      })
    ).rejects.toMatchObject({
      fieldErrors: { batchId: "errors.quality.batchNotGrowing" },
    })
  })

  test("viewer cannot approve quality", async () => {
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    const check = await createQualityCheck(testDb.db, approverA, setup.batchId, {
      date: "2026-10-25",
      method: "full",
      inspected: 100,
      healthy: 90,
      weak: 10,
      rejected: 0,
    })

    await expect(
      approveQualityCheck(testDb.db, viewerA, check.id, [
        { locationId: setup.locationAId, qty: 90 },
      ])
    ).rejects.toThrow(PermissionDeniedError)
  })

  test("approving check with 0 healthy seedlings returns batch to growing", async () => {
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    const check = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-25",
      method: "full",
      inspected: 100,
      healthy: 0,
      weak: 70,
      rejected: 30,
      losses: [{ cause: "disease", count: 30 }],
    })
    expect(check.estimatedHealthy).toBe(0)

    const approved = await approveQualityCheck(testDb.db, approverA, check.id, [])
    expect(approved.batchStatus).toBe("growing")
    expect(approved.stockMovementGroupId).toBeNull()

    const batch = await getBatch(testDb.db, approverA, setup.batchId)
    expect(batch.status).toBe("growing")
  })

  test("cancelling quality check returns batch to growing if no other open checks", async () => {
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    const check = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-25",
      method: "full",
      inspected: 100,
      healthy: 80,
      weak: 15,
      rejected: 5,
    })

    const batchInReview = await getBatch(testDb.db, approverA, setup.batchId)
    expect(batchInReview.status).toBe("quality_review")

    await cancelQualityCheck(testDb.db, approverA, check.id, "Erreur d'échantillon")

    const batchBackGrowing = await getBatch(testDb.db, approverA, setup.batchId)
    expect(batchBackGrowing.status).toBe("growing")
  })

  test("listQualityChecks returns all checks with loss lines", async () => {
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-25",
      method: "full",
      inspected: 100,
      healthy: 85,
      weak: 10,
      rejected: 5,
      losses: [{ cause: "drought", count: 5 }],
    })

    const list = await listQualityChecks(testDb.db, agronomistA, setup.batchId)
    expect(list.length).toBe(1)
    expect(list[0]?.losses.length).toBe(1)
    expect(list[0]?.losses[0]?.cause).toBe("drought")
  })

  test("approving a check on a closed batch is refused", async () => {
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    const check = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-25",
      method: "full",
      inspected: 100,
      healthy: 90,
      weak: 10,
      rejected: 0,
    })

    // Batch closed in DB
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "closed" })
        .where(eq(productionBatches.id, setup.batchId))
    )

    await expect(
      approveQualityCheck(testDb.db, approverA, check.id, [
        { locationId: setup.locationAId, qty: 90 },
      ])
    ).rejects.toMatchObject({
      fieldErrors: { batchId: "errors.quality.batchNotGrowing" },
    })
  })

  test("approving a check on a cancelled batch is refused", async () => {
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    const check = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-25",
      method: "full",
      inspected: 100,
      healthy: 90,
      weak: 10,
      rejected: 0,
    })

    // Batch cancelled in DB
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "cancelled" })
        .where(eq(productionBatches.id, setup.batchId))
    )

    await expect(
      approveQualityCheck(testDb.db, approverA, check.id, [
        { locationId: setup.locationAId, qty: 90 },
      ])
    ).rejects.toMatchObject({
      fieldErrors: { batchId: "errors.quality.batchNotGrowing" },
    })
  })

  test("zero healthy approval on a ready batch keeps it ready", async () => {
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    const check1 = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-25",
      method: "full",
      inspected: 100,
      healthy: 80,
      weak: 15,
      rejected: 5,
    })

    const approved1 = await approveQualityCheck(testDb.db, approverA, check1.id, [
      { locationId: setup.locationAId, qty: 80 },
    ])
    expect(approved1.batchStatus).toBe("ready")

    const batchAfterFirst = await getBatch(testDb.db, approverA, setup.batchId)
    expect(batchAfterFirst.status).toBe("ready")

    const check2 = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-26",
      method: "full",
      inspected: 100,
      healthy: 0,
      weak: 70,
      rejected: 30,
      losses: [{ cause: "disease", count: 30 }],
    })

    const check3 = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-27",
      method: "full",
      inspected: 100,
      healthy: 50,
      weak: 30,
      rejected: 20,
    })

    const approved2 = await approveQualityCheck(testDb.db, approverA, check2.id, [])
    expect(approved2.batchStatus).toBe("ready")

    const batchAfterSecond = await getBatch(testDb.db, approverA, setup.batchId)
    expect(batchAfterSecond.status).toBe("ready")

    const balances = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, setup.batchId)
          )
        )
    )
    const totalReady = balances.reduce((sum, b) => sum + b.onHand, 0)
    expect(totalReady).toBe(80)

    await cancelQualityCheck(testDb.db, approverA, check3.id, "Annulation check 3")

    const batchFinal = await getBatch(testDb.db, approverA, setup.batchId)
    expect(batchFinal.status).toBe("ready")
  })

  test("second check only extrapolates over the remaining plants", async () => {
    // 920 available (from latest approved germination count of 920 on 1000 sown)
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    const germ = await createGerminationCount(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-20",
      method: "sample",
      samplePct: 10,
      inspected: 100,
      germinated: 92,
    })
    await approveGerminationCount(testDb.db, approverA, germ.id)

    // Check 1: sample 85/100 -> 85 * 920 / 100 = 782 ready
    const check1 = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-25",
      method: "sample",
      samplePct: 10,
      inspected: 100,
      healthy: 85,
      weak: 10,
      rejected: 5,
    })
    expect(check1.estimatedHealthy).toBe(782)

    await approveQualityCheck(testDb.db, approverA, check1.id, [
      { locationId: setup.locationAId, qty: 782 },
    ])

    // Remaining available: 920 - 782 = 138
    // Check 2: sample 80/100 on remaining 138 -> 80 * 138 / 100 = 110.4 -> 110 ready
    const check2 = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-26",
      method: "sample",
      samplePct: 10,
      inspected: 100,
      healthy: 80,
      weak: 15,
      rejected: 5,
    })
    expect(check2.estimatedHealthy).toBe(110)

    await approveQualityCheck(testDb.db, approverA, check2.id, [
      { locationId: setup.locationBId, qty: 110 },
    ])

    // Total ready = 782 + 110 = 892 <= 920
    const [balA] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: nurseryStock.onHand })
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, setup.batchId),
            eq(nurseryStock.locationId, setup.locationAId)
          )
        )
    )
    const [balB] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: nurseryStock.onHand })
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, setup.batchId),
            eq(nurseryStock.locationId, setup.locationBId)
          )
        )
    )
    expect((balA?.onHand ?? 0) + (balB?.onHand ?? 0)).toBe(892)
  })

  test("full method healthy exceeding available sachets is refused", async () => {
    const setup = await seedBatchSetup(A.tenantId, 100, "growing")

    // Sown is 100, so available is 100
    await expect(
      createQualityCheck(testDb.db, agronomistA, setup.batchId, {
        date: "2026-10-25",
        method: "full",
        inspected: 150,
        healthy: 120, // 120 > 100 available
        weak: 20,
        rejected: 10,
      })
    ).rejects.toMatchObject({
      fieldErrors: { healthy: "errors.quality.healthyExceedsAvailable" },
    })
  })

  test("approval uses the current germination figure", async () => {
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    // Check created when sown = 1000 (no approved germination count yet)
    // Sample 100 inspected, 90 healthy -> estimatedHealthy at creation = 900
    const check = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-25",
      method: "sample",
      samplePct: 10,
      inspected: 100,
      healthy: 90,
      weak: 10,
      rejected: 0,
    })
    expect(check.estimatedHealthy).toBe(900)

    // Now a germination count is recorded and approved with estimated = 800
    const germ = await createGerminationCount(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-24",
      method: "sample",
      samplePct: 10,
      inspected: 100,
      germinated: 80,
    })
    await approveGerminationCount(testDb.db, approverA, germ.id)

    // Approving the check recomputes estimatedHealthy: 90 * 800 / 100 = 720
    // Split must sum to 720, not the old 900
    await expect(
      approveQualityCheck(testDb.db, approverA, check.id, [
        { locationId: setup.locationAId, qty: 900 },
      ])
    ).rejects.toMatchObject({
      fieldErrors: { split: "errors.quality.splitMismatch" },
    })

    const approved = await approveQualityCheck(testDb.db, approverA, check.id, [
      { locationId: setup.locationAId, qty: 720 },
    ])
    expect(approved.check.estimatedHealthy).toBe(720)
  })

  test("availability subtracts approved checks", async () => {
    // 1000 sown, germination sample 92/100 approved → availableSachets 920, alreadyReady 0;
    // check1 sample 85/100 approved with split 782 → availableSachets 138, alreadyReady 782.
    const setup = await seedBatchSetup(A.tenantId, 1000, "growing")

    // Germination: sample 100 inspected / 92 germinated -> 920
    const germ = await createGerminationCount(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-20",
      method: "sample",
      samplePct: 10,
      inspected: 100,
      germinated: 92,
    })
    expect(germ.estimatedGerminated).toBe(920)

    // Approve germination count so batch figure is 920
    await approveGerminationCount(testDb.db, approverA, germ.id)

    // 1000 sown, germination approved -> availableSachets 920, alreadyReady 0
    const avail1 = await getQualityAvailability(testDb.db, agronomistA, setup.batchId)
    expect(avail1.sownSachets).toBe(1000)
    expect(avail1.germinatedFigure).toBe(920)
    expect(avail1.alreadyReady).toBe(0)
    expect(avail1.availableSachets).toBe(920)

    // Quality check1: sample 100 inspected, 85 healthy / 10 weak / 5 rejected on 920 available -> 782
    const check1 = await createQualityCheck(testDb.db, agronomistA, setup.batchId, {
      date: "2026-10-25",
      method: "sample",
      samplePct: 10,
      inspected: 100,
      healthy: 85,
      weak: 10,
      rejected: 5,
      losses: [
        { cause: "disease", count: 3 },
        { cause: "drought", count: 2 },
      ],
      criteria: {
        minAgeDays: true,
        minHeightCm: true,
        minStemMm: true,
      },
    })
    expect(check1.estimatedHealthy).toBe(782)

    // Approve check1 with split 782
    const approved = await approveQualityCheck(testDb.db, approverA, check1.id, [
      { locationId: setup.locationAId, qty: 782 },
    ])
    expect(approved.check.status).toBe("approved")
    expect(approved.check.estimatedHealthy).toBe(782)

    // check1 approved with split 782 -> availableSachets 138, alreadyReady 782
    const avail2 = await getQualityAvailability(testDb.db, agronomistA, setup.batchId)
    expect(avail2.sownSachets).toBe(1000)
    expect(avail2.germinatedFigure).toBe(920)
    expect(avail2.alreadyReady).toBe(782)
    expect(avail2.availableSachets).toBe(138)

    // UUID validation and not found checks
    await expect(
      getQualityAvailability(testDb.db, agronomistA, "invalid-uuid")
    ).rejects.toThrow(NotFoundError)

    await expect(
      getQualityAvailability(testDb.db, agronomistA, crypto.randomUUID())
    ).rejects.toThrow(NotFoundError)
  })
})

