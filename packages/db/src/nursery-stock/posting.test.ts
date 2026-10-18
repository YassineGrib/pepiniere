import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { and, eq } from "drizzle-orm"

import {
  DEFAULT_ROLES,
  ValidationError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  nurseryStock,
  nurseryStockMovements,
  productionBatches,
  sachetTypes,
  stockLocations,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import {
  postNurseryStock,
  reverseNurseryMovement,
  NurseryStockBatchNotReadyError,
  NurseryStockNotReversibleError,
  NurseryStockAlreadyReversedError,
  NurseryStockIdempotencyConflictError,
} from "./posting.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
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
  approverA = {
    tenantId: tenantA,
    userId: "approver-a",
    permissions: ["batch.approve", "reports.view.production", "reports.view.agronomy"],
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

async function seedBatchWithReadyStock(tenantId: string, initialBalances: { locationName: string; onHand: number }[]) {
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
        plannedSachets: 1000,
        status: "ready",
      })
      .returning({ id: productionBatches.id, number: productionBatches.number })
    if (!batch) throw new Error("Failed to insert batch")

    const locations: { id: string; name: string }[] = []
    const readyGroupId = crypto.randomUUID()

    for (const ib of initialBalances) {
      const [loc] = await admin
        .insert(stockLocations)
        .values({
          tenantId,
          name: ib.locationName,
          type: "growing_bed",
          active: true,
        })
        .returning({ id: stockLocations.id, name: stockLocations.name })
      if (!loc) throw new Error("Failed to insert location")
      locations.push(loc)

      await admin.insert(nurseryStock).values({
        tenantId,
        batchId: batch.id,
        locationId: loc.id,
        onHand: ib.onHand,
        reserved: 0,
      })

      if (ib.onHand > 0) {
        await admin.insert(nurseryStockMovements).values({
          tenantId,
          groupId: readyGroupId,
          batchId: batch.id,
          locationId: loc.id,
          type: "ready_in",
          qty: ib.onHand,
          refType: "quality_check",
        })
      }
    }

    return {
      batchId: batch.id,
      batchNumber: batch.number,
      speciesId: species.id,
      locations,
    }
  })
}

describe("nursery stock posting", () => {
  test("ready stock never negative", async () => {
    // loss of 600 on 500 → refused with available 500
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
      { locationName: "Planche B", onHand: 200 },
    ])
    const locA = setup.locations[0]
    const locB = setup.locations[1]
    if (!locA || !locB) throw new Error("Missing locations")

    // 1. Loss exceeding available (600 on 500)
    let lossError: unknown = null
    try {
      await postNurseryStock(testDb.db, approverA, {
        kind: "loss",
        idempotencyKey: "loss-test-1",
        batchId: setup.batchId,
        locationId: locA.id,
        qty: 600,
        reason: "disease",
      })
    } catch (err) {
      lossError = err
    }

    expect(lossError).toBeInstanceOf(ValidationError)
    const valLossErr = lossError as ValidationError
    expect(valLossErr.fieldErrors.qty).toBe("errors.nurseryStock.insufficient")
    expect(valLossErr.params?.available).toBe(500)

    // 2. Transfer exceeding available (600 on 500)
    let transferError: unknown = null
    try {
      await postNurseryStock(testDb.db, approverA, {
        kind: "transfer",
        idempotencyKey: "transfer-test-exceed",
        batchId: setup.batchId,
        locationId: locA.id,
        toLocationId: locB.id,
        qty: 600,
      })
    } catch (err) {
      transferError = err
    }

    expect(transferError).toBeInstanceOf(ValidationError)
    const valTransferErr = transferError as ValidationError
    expect(valTransferErr.fieldErrors.qty).toBe("errors.nurseryStock.insufficient")
    expect(valTransferErr.params?.available).toBe(500)

    // 3. Negative adjustment exceeding available (-600 on 500)
    let adjError: unknown = null
    try {
      await postNurseryStock(testDb.db, approverA, {
        kind: "adjustment",
        idempotencyKey: "adj-test-exceed",
        batchId: setup.batchId,
        locationId: locA.id,
        qty: -600,
        reason: "Inventory correction",
      })
    } catch (err) {
      adjError = err
    }

    expect(adjError).toBeInstanceOf(ValidationError)
    const valAdjErr = adjError as ValidationError
    expect(valAdjErr.fieldErrors.qty).toBe("errors.nurseryStock.insufficient")
    expect(valAdjErr.params?.available).toBe(500)

    // Balances remain untouched: 500 @ A, 200 @ B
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
    const balA = balances.find((b) => b.locationId === locA.id)
    const balB = balances.find((b) => b.locationId === locB.id)
    expect(balA?.onHand).toBe(500)
    expect(balB?.onHand).toBe(200)
  })

  test("transfer moves ready seedlings between locations", async () => {
    // 500 @ Planche A and 350 @ Planche B -> transfer 200 from A to B -> 300 @ A, 550 @ B
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
      { locationName: "Planche B", onHand: 350 },
    ])
    const locA = setup.locations[0]
    const locB = setup.locations[1]
    if (!locA || !locB) throw new Error("Missing locations")

    const res = await postNurseryStock(testDb.db, approverA, {
      kind: "transfer",
      idempotencyKey: "transfer-test-1",
      batchId: setup.batchId,
      locationId: locA.id,
      toLocationId: locB.id,
      qty: 200,
    })

    expect(res.movementIds.length).toBe(2)
    expect(res.replayed).toBe(false)

    // Check balances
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

    const balA = balances.find((b) => b.locationId === locA.id)
    const balB = balances.find((b) => b.locationId === locB.id)
    expect(balA?.onHand).toBe(300)
    expect(balB?.onHand).toBe(550)

    // Movements verified
    const movements = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStockMovements)
        .where(eq(nurseryStockMovements.groupId, res.groupId))
    )
    expect(movements.length).toBe(2)
    const outMv = movements.find((m) => m.type === "transfer_out")
    const inMv = movements.find((m) => m.type === "transfer_in")
    expect(outMv?.qty).toBe(-200)
    expect(outMv?.locationId).toBe(locA.id)
    expect(inMv?.qty).toBe(200)
    expect(inMv?.locationId).toBe(locB.id)
  })

  test("reversing nursery movements restores balances and blocks duplicate reversal", async () => {
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
    ])
    const locA = setup.locations[0]
    if (!locA) throw new Error("No locA")

    // Post a loss of 100 -> balance becomes 400
    const postRes = await postNurseryStock(testDb.db, approverA, {
      kind: "loss",
      idempotencyKey: "loss-rev-1",
      batchId: setup.batchId,
      locationId: locA.id,
      qty: 100,
      reason: "damage",
    })

    const [balAfterLoss] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: nurseryStock.onHand })
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, setup.batchId),
            eq(nurseryStock.locationId, locA.id)
          )
        )
    )
    expect(balAfterLoss?.onHand).toBe(400)

    const firstMvId = postRes.movementIds[0]
    if (!firstMvId) throw new Error("No movement id")

    // Reverse movement -> balance restored to 500
    const revRes = await reverseNurseryMovement(
      testDb.db,
      approverA,
      firstMvId,
      "Erreur de saisie de perte"
    )
    expect(revRes.groupId).toBeDefined()

    const [balAfterRev] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: nurseryStock.onHand })
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, setup.batchId),
            eq(nurseryStock.locationId, locA.id)
          )
        )
    )
    expect(balAfterRev?.onHand).toBe(500)

    // Cannot reverse again -> already reversed error
    await expect(
      reverseNurseryMovement(testDb.db, approverA, firstMvId, "Second reversal")
    ).rejects.toBeInstanceOf(NurseryStockAlreadyReversedError)
  })

  test("reversal refused when ready stock was used", async () => {
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
    ])
    const locA = setup.locations[0]
    if (!locA) throw new Error("No locA")

    // Find original ready_in movement (qty = 500)
    const [readyMovement] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, A.tenantId),
            eq(nurseryStockMovements.batchId, setup.batchId),
            eq(nurseryStockMovements.type, "ready_in")
          )
        )
    )
    if (!readyMovement) throw new Error("No ready movement")

    // Post a loss of 300 on a 500 balance -> balance becomes 200
    await postNurseryStock(testDb.db, approverA, {
      kind: "loss",
      idempotencyKey: "loss-before-reversal",
      batchId: setup.batchId,
      locationId: locA.id,
      qty: 300,
      reason: "damage",
    })

    const [balAfterLoss] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: nurseryStock.onHand })
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, setup.batchId),
            eq(nurseryStock.locationId, locA.id)
          )
        )
    )
    expect(balAfterLoss?.onHand).toBe(200)

    // Try to reverse the original ready_in movement (reversing +500 requires deducting 500, but only 200 available)
    let revError: unknown = null
    try {
      await reverseNurseryMovement(
        testDb.db,
        approverA,
        readyMovement.id,
        "Tentative annulation de stock initial"
      )
    } catch (err) {
      revError = err
    }

    expect(revError).toBeInstanceOf(ValidationError)
    const valRevErr = revError as ValidationError
    expect(valRevErr.fieldErrors.qty).toBe("errors.nurseryStock.insufficient")
    expect(valRevErr.params?.available).toBe(200)

    // Balances remain unchanged at 200
    const [balAfterFailedRev] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: nurseryStock.onHand })
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, setup.batchId),
            eq(nurseryStock.locationId, locA.id)
          )
        )
    )
    expect(balAfterFailedRev?.onHand).toBe(200)

    // No reversal movement posted
    const reversals = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, A.tenantId),
            eq(nurseryStockMovements.batchId, setup.batchId),
            eq(nurseryStockMovements.type, "reversal")
          )
        )
    )
    expect(reversals.length).toBe(0)
  })

  test("idempotent replay of nursery stock movements", async () => {
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
    ])
    const locA = setup.locations[0]
    if (!locA) throw new Error("No locA")

    const first = await postNurseryStock(testDb.db, approverA, {
      kind: "loss",
      idempotencyKey: "replay-key-1",
      batchId: setup.batchId,
      locationId: locA.id,
      qty: 50,
      reason: "drought",
    })
    expect(first.replayed).toBe(false)

    // Replay same request
    const second = await postNurseryStock(testDb.db, approverA, {
      kind: "loss",
      idempotencyKey: "replay-key-1",
      batchId: setup.batchId,
      locationId: locA.id,
      qty: 50,
      reason: "drought",
    })
    expect(second.replayed).toBe(true)
    expect(second.groupId).toBe(first.groupId)

    // Balance deducted only once (500 - 50 = 450)
    const [bal] = await testDb.asAdmin((admin) =>
      admin
        .select({ onHand: nurseryStock.onHand })
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, setup.batchId),
            eq(nurseryStock.locationId, locA.id)
          )
        )
    )
    expect(bal?.onHand).toBe(450)
  })

  test("viewer cannot post nursery stock movements", async () => {
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
    ])
    const locA = setup.locations[0]
    if (!locA) throw new Error("No locA")

    await expect(
      postNurseryStock(testDb.db, viewerA, {
        kind: "loss",
        idempotencyKey: "viewer-loss-1",
        batchId: setup.batchId,
        locationId: locA.id,
        qty: 50,
        reason: "disease",
      })
    ).rejects.toThrow(PermissionDeniedError)
  })

  test("ready stock moves refused on a closed batch", async () => {
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
    ])
    const locA = setup.locations[0]
    if (!locA) throw new Error("No locA")

    // Update batch to closed
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "closed" })
        .where(eq(productionBatches.id, setup.batchId))
    )

    await expect(
      postNurseryStock(testDb.db, approverA, {
        kind: "loss",
        idempotencyKey: "closed-batch-loss",
        batchId: setup.batchId,
        locationId: locA.id,
        qty: 50,
        reason: "disease",
      })
    ).rejects.toBeInstanceOf(NurseryStockBatchNotReadyError)
  })

  test("adjustment refused on a growing batch", async () => {
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
    ])
    const locA = setup.locations[0]
    if (!locA) throw new Error("No locA")

    // Update batch to growing
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "growing" })
        .where(eq(productionBatches.id, setup.batchId))
    )

    await expect(
      postNurseryStock(testDb.db, approverA, {
        kind: "adjustment",
        idempotencyKey: "growing-batch-adj",
        batchId: setup.batchId,
        locationId: locA.id,
        qty: 10,
        reason: "inventaire physique",
      })
    ).rejects.toBeInstanceOf(NurseryStockBatchNotReadyError)
  })

  test("reversal refused on a closed batch", async () => {
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
    ])
    const locA = setup.locations[0]
    if (!locA) throw new Error("No locA")

    // Post a loss while ready
    const lossResult = await postNurseryStock(testDb.db, approverA, {
      kind: "loss",
      idempotencyKey: "loss-to-reverse",
      batchId: setup.batchId,
      locationId: locA.id,
      qty: 50,
      reason: "disease",
    })
    const lossMvId = lossResult.movementIds[0]
    if (!lossMvId) throw new Error("No movement id")

    // Close the batch
    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "closed" })
        .where(eq(productionBatches.id, setup.batchId))
    )

    // Reversal should be refused because batch is closed
    await expect(
      reverseNurseryMovement(testDb.db, approverA, lossMvId, "Annulation de perte")
    ).rejects.toBeInstanceOf(NurseryStockBatchNotReadyError)
  })

  test("closing write-off cannot be reversed", async () => {
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
    ])
    const locA = setup.locations[0]
    if (!locA) throw new Error("No locA")

    // Insert a closing loss movement (refType = "batch")
    const [closingLoss] = await testDb.asAdmin((admin) =>
      admin
        .insert(nurseryStockMovements)
        .values({
          tenantId: A.tenantId,
          groupId: crypto.randomUUID(),
          batchId: setup.batchId,
          locationId: locA.id,
          type: "loss",
          qty: -500,
          reason: "closing",
          refType: "batch",
          refId: setup.batchId,
          postedAt: new Date(),
          createdBy: approverA.userId,
        })
        .returning()
    )
    if (!closingLoss) throw new Error("No closingLoss")

    await expect(
      reverseNurseryMovement(testDb.db, approverA, closingLoss.id, "Annulation clôture")
    ).rejects.toBeInstanceOf(NurseryStockNotReversibleError)
  })

  test("a sale movement cannot be reversed from ready stock", async () => {
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
    ])
    const locA = setup.locations[0]
    if (!locA) throw new Error("No locA")

    // Insert a sale movement (refType = "delivery")
    const [saleMovement] = await testDb.asAdmin((admin) =>
      admin
        .insert(nurseryStockMovements)
        .values({
          tenantId: A.tenantId,
          groupId: crypto.randomUUID(),
          batchId: setup.batchId,
          locationId: locA.id,
          type: "sale",
          qty: -100,
          refType: "delivery",
          refId: crypto.randomUUID(),
          idempotencyKey: `delivery:${crypto.randomUUID()}`,
          postedAt: new Date(),
          createdBy: approverA.userId,
        })
        .returning()
    )
    if (!saleMovement) throw new Error("No saleMovement")

    await expect(
      reverseNurseryMovement(testDb.db, approverA, saleMovement.id, "Annulation vente")
    ).rejects.toBeInstanceOf(NurseryStockNotReversibleError)
  })

  test("reversal checks available = on_hand - reserved", async () => {
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
    ])
    const locA = setup.locations[0]
    if (!locA) throw new Error("No locA")

    // Post an adjustment +100
    const adjResult = await postNurseryStock(testDb.db, approverA, {
      kind: "adjustment",
      idempotencyKey: "adj-to-rev",
      batchId: setup.batchId,
      locationId: locA.id,
      qty: 100,
      reason: "recomptage",
    })
    const adjMvId = adjResult.movementIds[0]
    if (!adjMvId) throw new Error("No adjMvId")

    // onHand is now 600. Reserve 550. Available is 600 - 550 = 50.
    await testDb.asAdmin((admin) =>
      admin
        .update(nurseryStock)
        .set({ reserved: 550 })
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, setup.batchId),
            eq(nurseryStock.locationId, locA.id)
          )
        )
    )

    // Reversing the +100 requires deducting 100, but only 50 available!
    let revErr: unknown = null
    try {
      await reverseNurseryMovement(testDb.db, approverA, adjMvId, "Annuler ajustement")
    } catch (err) {
      revErr = err
    }
    expect(revErr).toBeInstanceOf(ValidationError)
    const valErr = revErr as ValidationError
    expect(valErr.fieldErrors.qty).toBe("errors.nurseryStock.insufficient")
    expect(valErr.params?.available).toBe(50)
  })

  test("nursery stock post rejects unknown kind", async () => {
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
    ])
    const locA = setup.locations[0]
    if (!locA) throw new Error("No locA")

    await expect(
      postNurseryStock(testDb.db, approverA, {
        kind: "invalid_kind" as any,
        idempotencyKey: "bad-kind-key",
        batchId: setup.batchId,
        locationId: locA.id,
        qty: 10,
      })
    ).rejects.toMatchObject({
      fieldErrors: { kind: "errors.field.choice" },
    })
  })

  test("idempotency conflict with different payload throws error", async () => {
    const setup = await seedBatchWithReadyStock(A.tenantId, [
      { locationName: "Planche A", onHand: 500 },
    ])
    const locA = setup.locations[0]
    if (!locA) throw new Error("No locA")

    // Post first request
    const first = await postNurseryStock(testDb.db, approverA, {
      kind: "loss",
      idempotencyKey: "conflict-key-1",
      batchId: setup.batchId,
      locationId: locA.id,
      qty: 50,
      reason: "drought",
    })
    expect(first.replayed).toBe(false)

    // Second request with SAME key but DIFFERENT qty
    await expect(
      postNurseryStock(testDb.db, approverA, {
        kind: "loss",
        idempotencyKey: "conflict-key-1",
        batchId: setup.batchId,
        locationId: locA.id,
        qty: 100, // Differs from 50
        reason: "drought",
      })
    ).rejects.toThrow(NurseryStockIdempotencyConflictError)
  })
})


