import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { eq } from "drizzle-orm"
import {
  DEFAULT_ROLES,
  ConflictError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  batchOperations,
  germinationCounts,
  productionBatches,
  sachetTypes,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import {
  QualityBatchNotGrowingError,
  approveGerminationCount,
  cancelGerminationCount,
  createGerminationCount,
  getBatchGerminatedFigure,
  listGerminationCounts,
} from "./germination.ts"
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

async function seedBatchWithSowing(tenantId: string, sownCount: number, status: string = "growing") {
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

    // Insert posted sowing operation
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
    }
  })
}

describe("germination repository", () => {
  test("sample extrapolation", async () => {
    // 1 000 sown, sample 100 inspected / 92 germinated → 920
    const { batchId } = await seedBatchWithSowing(A.tenantId, 1000, "growing")

    const created = await createGerminationCount(testDb.db, agronomistA, batchId, {
      date: "2026-10-20",
      method: "sample",
      samplePct: 10,
      inspected: 100,
      germinated: 92,
      notes: "Sample 10%",
    })

    expect(created.id).toBeDefined()
    expect(created.inspected).toBe(100)
    expect(created.germinated).toBe(92)
    expect(created.estimatedGerminated).toBe(920)
    expect(created.status).toBe("draft")
  })

  test("germination approval updates the batch figure", async () => {
    // 1 000 sown, sample 100 inspected / 92 germinated → 920
    const { batchId } = await seedBatchWithSowing(A.tenantId, 1000, "growing")

    const created = await createGerminationCount(testDb.db, agronomistA, batchId, {
      date: "2026-10-20",
      method: "sample",
      samplePct: 10,
      inspected: 100,
      germinated: 92,
    })

    // Before approval, list returns counts but latest approved germinated figure is null
    const beforeApproval = await listGerminationCounts(testDb.db, agronomistA, batchId)
    expect(beforeApproval.length).toBe(1)
    expect(beforeApproval.germinatedFigure).toBeNull()

    const figureBefore = await getBatchGerminatedFigure(testDb.db, agronomistA, batchId)
    expect(figureBefore).toBeNull()

    // Approve count with quality.approve
    const approved = await approveGerminationCount(testDb.db, approverA, created.id)
    expect(approved.status).toBe("approved")
    expect(approved.estimatedGerminated).toBe(920)

    // After approval, figure is updated to 920
    const afterApproval = await listGerminationCounts(testDb.db, agronomistA, batchId)
    expect(afterApproval.germinatedFigure).toBe(920)

    const figureAfter = await getBatchGerminatedFigure(testDb.db, agronomistA, batchId)
    expect(figureAfter).toBe(920)

    // getBatch counts also has germinated = 920
    const batchDetail = await getBatch(testDb.db, agronomistA, batchId)
    expect(batchDetail.counts.germinated).toBe(920)
  })

  test("viewer cannot approve quality", async () => {
    const { batchId } = await seedBatchWithSowing(A.tenantId, 1000, "growing")

    const created = await createGerminationCount(testDb.db, approverA, batchId, {
      date: "2026-10-20",
      method: "full",
      inspected: 500,
      germinated: 480,
    })

    // Viewer lacks quality.approve permission
    await expect(
      approveGerminationCount(testDb.db, viewerA, created.id)
    ).rejects.toThrow(PermissionDeniedError)
  })

  test("cancel draft germination count", async () => {
    const { batchId } = await seedBatchWithSowing(A.tenantId, 500, "growing")

    const created = await createGerminationCount(testDb.db, approverA, batchId, {
      date: "2026-10-20",
      method: "full",
      inspected: 500,
      germinated: 400,
    })

    const cancelled = await cancelGerminationCount(
      testDb.db,
      approverA,
      created.id,
      "Erreur de comptage"
    )
    expect(cancelled.status).toBe("cancelled")

    // Cannot approve cancelled count
    await expect(
      approveGerminationCount(testDb.db, approverA, created.id)
    ).rejects.toThrow(ConflictError)
  })

  test("cancel stores the reason in cancel_reason", async () => {
    const { batchId } = await seedBatchWithSowing(A.tenantId, 500, "growing")

    const created = await createGerminationCount(testDb.db, approverA, batchId, {
      date: "2026-10-20",
      method: "full",
      inspected: 500,
      germinated: 400,
      notes: "Comptage initial",
    })

    const cancelled = await cancelGerminationCount(
      testDb.db,
      approverA,
      created.id,
      "Erreur de saisie"
    )
    expect(cancelled.status).toBe("cancelled")

    const [row] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(germinationCounts)
        .where(eq(germinationCounts.id, created.id))
    )
    if (!row) throw new Error("germination count not found")
    expect(row.cancelReason).toBe("Erreur de saisie")
    expect(row.notes).toBe("Comptage initial")
  })

  test("approveGerminationCount refused on closed or cancelled batch", async () => {
    const { batchId } = await seedBatchWithSowing(A.tenantId, 500, "growing")

    const count1 = await createGerminationCount(testDb.db, agronomistA, batchId, {
      date: "2026-10-20",
      method: "full",
      inspected: 500,
      germinated: 400,
    })

    // Batch closed in DB
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "closed" })
        .where(eq(productionBatches.id, batchId))
    )

    await expect(
      approveGerminationCount(testDb.db, approverA, count1.id)
    ).rejects.toBeInstanceOf(QualityBatchNotGrowingError)

    // Batch cancelled in DB
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "cancelled" })
        .where(eq(productionBatches.id, batchId))
    )

    await expect(
      approveGerminationCount(testDb.db, approverA, count1.id)
    ).rejects.toBeInstanceOf(QualityBatchNotGrowingError)
  })

  test("listGerminationCounts returns sownSachets", async () => {
    const { batchId } = await seedBatchWithSowing(A.tenantId, 750, "growing")

    const list = await listGerminationCounts(testDb.db, agronomistA, batchId)
    expect(list.sownSachets).toBe(750)
  })

  test("ordering for latest approved germination count follows count_date desc, approved_at desc, created_at desc", async () => {
    const { batchId } = await seedBatchWithSowing(A.tenantId, 1000, "growing")

    // Insert 2 approved counts directly to test specific timestamps
    // Count 1: date 2026-10-20, approvedAt 10:00
    // Count 2: date 2026-10-20, approvedAt 11:00 (more recent approvedAt on same date)
    await testDb.asAdmin((admin) =>
      admin
        .insert(germinationCounts)
        .values({
          tenantId: A.tenantId,
          batchId,
          countDate: "2026-10-20",
          method: "full",
          inspected: 100,
          germinated: 80,
          estimatedGerminated: 800,
          status: "approved",
          approvedBy: approverA.userId,
          approvedAt: new Date("2026-10-20T10:00:00Z"),
          createdAt: new Date("2026-10-20T09:00:00Z"),
        })
        .returning()
    )

    await testDb.asAdmin((admin) =>
      admin
        .insert(germinationCounts)
        .values({
          tenantId: A.tenantId,
          batchId,
          countDate: "2026-10-20",
          method: "full",
          inspected: 100,
          germinated: 85,
          estimatedGerminated: 850,
          status: "approved",
          approvedBy: approverA.userId,
          approvedAt: new Date("2026-10-20T11:00:00Z"),
          createdAt: new Date("2026-10-20T08:00:00Z"),
        })
        .returning()
    )

    const list = await listGerminationCounts(testDb.db, agronomistA, batchId)
    // Latest approved should be c2 (approvedAt 11:00 > 10:00) with figure 850
    expect(list.germinatedFigure).toBe(850)

    const batch = await getBatch(testDb.db, agronomistA, batchId)
    expect(batch.counts.germinated).toBe(850)
  })
})

