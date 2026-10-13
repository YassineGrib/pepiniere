import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { and, eq } from "drizzle-orm"

import {
  ConflictError,
  DEFAULT_ROLES,
  NotFoundError,
  ValidationError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  materialLots,
  materials,
  stockBalances,
  stockLocations,
  stockMovements,
  tenants,
} from "../schema.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import { postStock } from "./posting.ts"
import {
  addCountLine,
  cancelCount,
  getCount,
  listCounts,
  postCount,
  setCountedQty,
  startCount,
} from "./counts.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let viewerA: TenantContext
let unauthorizedA: TenantContext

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
  unauthorizedA = {
    tenantId: tenantA,
    userId: "unauthorized-a",
    permissions: [],
  }
})

afterEach(async () => {
  await testDb.close()
})

async function seedPrerequisites(
  tenantId: string,
  opts?: { tracksLots?: boolean; tracksExpiry?: boolean }
) {
  return testDb.asAdmin(async (admin) => {
    const [mat] = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `Material-${crypto.randomUUID()}`,
        category: "soil",
        baseUnit: "g",
        tracksLots: opts?.tracksLots ?? false,
        tracksExpiry: opts?.tracksExpiry ?? false,
      })
      .returning({ id: materials.id })

    const [loc1] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `Hangar-1-${crypto.randomUUID()}`,
        type: "warehouse",
      })
      .returning({ id: stockLocations.id })

    const [loc2] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `Hangar-2-${crypto.randomUUID()}`,
        type: "warehouse",
      })
      .returning({ id: stockLocations.id })

    if (!mat || !loc1 || !loc2) throw new Error("Failed to seed prerequisites")
    return { materialId: mat.id, locationId1: loc1.id, locationId2: loc2.id }
  })
}

describe("stock counts", () => {
  test("count adjusts against its snapshot", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    // 1. Start count with 100 000 g on record
    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "100000",
          unit: "g",
          costMicro: 5_000_000n,
        },
      ],
    })

    const { id: countId } = await startCount(testDb.db, A, {
      label: "Inventory Oct",
      locationId: null,
    })

    // 2. Issue 10 000 g after start -> on_hand becomes 90 000 g
    await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "10000",
          unit: "g",
        },
      ],
    })

    const countBeforePost = await getCount(testDb.db, A, countId)
    const snapshotLine = countBeforePost.lines[0]
    if (!snapshotLine) throw new Error("Missing snapshot line")
    expect(snapshotLine.systemQty).toBe("100000.000")

    // 3. Count 95 000 g
    await setCountedQty(testDb.db, A, countId, snapshotLine.id, "95000")

    const countWithCounted = await getCount(testDb.db, A, countId)
    const updatedLine = countWithCounted.lines[0]
    if (!updatedLine) throw new Error("Missing updated line")
    expect(updatedLine.countedQty).toBe("95000.000")
    expect(updatedLine.difference).toBe("-5000.000")

    // 4. Post -> one adjustment of -5 000 g, final balance 85 000 g
    const postResult = await postCount(testDb.db, A, countId)
    expect(postResult.groupId).not.toBeNull()

    const postedGroupId = postResult.groupId
    if (!postedGroupId) throw new Error("Missing posted group id")

    const adjustments = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockMovements)
        .where(eq(stockMovements.groupId, postedGroupId))
    )
    expect(adjustments).toHaveLength(1)
    const adjMovement = adjustments[0]
    if (!adjMovement) throw new Error("Missing adjustment movement")
    expect(adjMovement.type).toBe("adjustment")
    expect(adjMovement.qty).toBe("-5000.000")
    expect(adjMovement.reason).toBe("Inventory Oct")

    const balances = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.materialId, materialId),
            eq(stockBalances.locationId, locationId1)
          )
        )
    )
    expect(balances).toHaveLength(1)
    const finalBalance = balances[0]
    if (!finalBalance) throw new Error("Missing final balance")
    expect(finalBalance.onHand).toBe("85000.000")
  })

  test("post with no differences posts nothing and closes the count", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "100000",
          unit: "g",
          costMicro: 5_000_000n,
        },
      ],
    })

    const { id: countId } = await startCount(testDb.db, A, {
      label: null,
      locationId: null,
    })

    const count = await getCount(testDb.db, A, countId)
    const line = count.lines[0]
    if (!line) throw new Error("Missing line")

    // Set counted equal to system quantity
    await setCountedQty(testDb.db, A, countId, line.id, "100000")

    const postResult = await postCount(testDb.db, A, countId)
    expect(postResult.groupId).toBeNull()

    const afterPost = await getCount(testDb.db, A, countId)
    expect(afterPost.status).toBe("posted")
    expect(afterPost.postingGroupId).toBeNull()

    const balances = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockBalances)
        .where(
          and(
            eq(stockBalances.materialId, materialId),
            eq(stockBalances.locationId, locationId1)
          )
        )
    )
    const bal = balances[0]
    if (!bal) throw new Error("Missing balance")
    expect(bal.onHand).toBe("100000.000")
  })

  test("cannot edit a posted count", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "50000",
          unit: "g",
          costMicro: 2_000_000n,
        },
      ],
    })

    const { id: countId } = await startCount(testDb.db, A, {
      label: "Posted Count Test",
      locationId: null,
    })

    const count = await getCount(testDb.db, A, countId)
    const line = count.lines[0]
    if (!line) throw new Error("Missing line")

    await postCount(testDb.db, A, countId)

    // Cannot edit counted qty
    let caughtSet: unknown
    try {
      await setCountedQty(testDb.db, A, countId, line.id, "60000")
    } catch (err) {
      caughtSet = err
    }
    expect(caughtSet).toBeInstanceOf(ConflictError)
    expect((caughtSet as ConflictError).key).toBe("errors.stock.countNotDraft")

    // Cannot add a line
    let caughtAdd: unknown
    try {
      await addCountLine(testDb.db, A, countId, {
        materialId,
        lotId: line.lotId,
        locationId: locationId1,
      })
    } catch (err) {
      caughtAdd = err
    }
    expect(caughtAdd).toBeInstanceOf(ConflictError)
    expect((caughtAdd as ConflictError).key).toBe("errors.stock.countNotDraft")

    // Cannot cancel
    let caughtCancel: unknown
    try {
      await cancelCount(testDb.db, A, countId)
    } catch (err) {
      caughtCancel = err
    }
    expect(caughtCancel).toBeInstanceOf(ConflictError)
    expect((caughtCancel as ConflictError).key).toBe("errors.stock.countNotDraft")
  })

  test("counted below zero rejected", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "50000",
          unit: "g",
          costMicro: 2_000_000n,
        },
      ],
    })

    const { id: countId } = await startCount(testDb.db, A, {
      label: null,
      locationId: null,
    })

    const count = await getCount(testDb.db, A, countId)
    const line = count.lines[0]
    if (!line) throw new Error("Missing line")

    let error: unknown
    try {
      await setCountedQty(testDb.db, A, countId, line.id, "-1")
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(ValidationError)
    const valErr = error as ValidationError
    expect(valErr.fieldErrors.counted).toBe("errors.field.range")
  })

  test("count line for a new lot starts at zero", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: true,
    })

    // Create a new lot with no stock transactions
    const [lot] = await testDb.asAdmin((admin) =>
      admin
        .insert(materialLots)
        .values({
          tenantId: A.tenantId,
          materialId,
          lotCode: "LOT-ZERO-TEST",
        })
        .returning({ id: materialLots.id })
    )
    if (!lot) throw new Error("Failed to insert lot")

    const { id: countId } = await startCount(testDb.db, A, {
      label: "Zero Lot Count",
      locationId: null,
    })

    const { lineId } = await addCountLine(testDb.db, A, countId, {
      materialId,
      lotId: lot.id,
      locationId: locationId1,
    })

    const count = await getCount(testDb.db, A, countId)
    const line = count.lines.find((l) => l.id === lineId)
    if (!line) throw new Error("Missing added line")

    expect(line.systemQty).toBe("0.000")
    expect(line.countedQty).toBeNull()
    expect(line.difference).toBeNull()
  })

  test("viewer cannot start a count", async () => {
    await expect(
      startCount(testDb.db, viewerA, {
        locationId: null,
        label: "Viewer Test",
      })
    ).rejects.toBeInstanceOf(PermissionDeniedError)
  })

  test("count scoped to a location only snapshots that location", async () => {
    const { materialId, locationId1, locationId2 } = await seedPrerequisites(
      A.tenantId,
      { tracksLots: false }
    )

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-loc1-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "50000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-loc2-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId2,
          qty: "70000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    const { id: countId } = await startCount(testDb.db, A, {
      locationId: locationId1,
      label: "Loc1 only",
    })

    const count = await getCount(testDb.db, A, countId)
    expect(count.lines).toHaveLength(1)
    const line = count.lines[0]
    if (!line) throw new Error("Missing line")
    expect(line.locationId).toBe(locationId1)
    expect(line.systemQty).toBe("50000.000")
  })

  test("posting twice is refused", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "20000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    const { id: countId } = await startCount(testDb.db, A, {
      label: "Double Post Test",
      locationId: null,
    })

    // First post succeeds
    await postCount(testDb.db, A, countId)

    // Second post must be refused
    let error: unknown
    try {
      await postCount(testDb.db, A, countId)
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(ConflictError)
    expect((error as ConflictError).key).toBe("errors.stock.countNotDraft")
  })

  test("french decimal comma accepted on counted qty", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "100000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    const { id: countId } = await startCount(testDb.db, A, {
      label: null,
      locationId: null,
    })

    const count = await getCount(testDb.db, A, countId)
    const line = count.lines[0]
    if (!line) throw new Error("Missing line")

    await setCountedQty(testDb.db, A, countId, line.id, "95 500,5")
    const afterSet = await getCount(testDb.db, A, countId)
    const updatedLine = afterSet.lines[0]
    if (!updatedLine) throw new Error("Missing updated line")
    expect(updatedLine.countedQty).toBe("95500.500")
  })

  test("setCountedQty clears when null is passed", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "100000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    const { id: countId } = await startCount(testDb.db, A, {
      label: null,
      locationId: null,
    })

    const count = await getCount(testDb.db, A, countId)
    const line = count.lines[0]
    if (!line) throw new Error("Missing line")

    await setCountedQty(testDb.db, A, countId, line.id, "90000")
    await setCountedQty(testDb.db, A, countId, line.id, null)

    const afterClear = await getCount(testDb.db, A, countId)
    const clearedLine = afterClear.lines[0]
    if (!clearedLine) throw new Error("Missing cleared line")
    expect(clearedLine.countedQty).toBeNull()
    expect(clearedLine.difference).toBeNull()
  })

  test("setCountedQty rejects decimals > 3 and invalid format", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "100000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    const { id: countId } = await startCount(testDb.db, A, {
      label: null,
      locationId: null,
    })

    const count = await getCount(testDb.db, A, countId)
    const line = count.lines[0]
    if (!line) throw new Error("Missing line")

    let decErr: unknown
    try {
      await setCountedQty(testDb.db, A, countId, line.id, "10.1234")
    } catch (e) {
      decErr = e
    }
    expect(decErr).toBeInstanceOf(ValidationError)
    expect((decErr as ValidationError).fieldErrors.counted).toBe("errors.field.decimals")

    let numErr: unknown
    try {
      await setCountedQty(testDb.db, A, countId, line.id, "abc")
    } catch (e) {
      numErr = e
    }
    expect(numErr).toBeInstanceOf(ValidationError)
    expect((numErr as ValidationError).fieldErrors.counted).toBe("errors.field.number")
  })

  test('setCountedQty rejects ambiguous quantity "1.500" and accepts "1,500"', async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "100000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    const { id: countId } = await startCount(testDb.db, A, {
      label: null,
      locationId: null,
    })

    const count = await getCount(testDb.db, A, countId)
    const line = count.lines[0]
    if (!line) throw new Error("Missing line")

    let ambigErr: unknown
    try {
      await setCountedQty(testDb.db, A, countId, line.id, "1.500")
    } catch (e) {
      ambigErr = e
    }
    expect(ambigErr).toBeInstanceOf(ValidationError)
    expect((ambigErr as ValidationError).fieldErrors.counted).toBe("errors.field.ambiguousNumber")

    // "1,500" (comma) is accepted as 1.5
    await setCountedQty(testDb.db, A, countId, line.id, "1,500")
    const afterSet = await getCount(testDb.db, A, countId)
    const updatedLine = afterSet.lines[0]
    if (!updatedLine) throw new Error("Missing updated line")
    expect(updatedLine.countedQty).toBe("1.500")
  })

  test("cancelCount cancels a draft count and locks from editing", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "100000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    const { id: countId } = await startCount(testDb.db, A, {
      label: "To cancel",
      locationId: null,
    })

    await cancelCount(testDb.db, A, countId)

    const count = await getCount(testDb.db, A, countId)
    expect(count.status).toBe("cancelled")

    // Cannot cancel again
    await expect(cancelCount(testDb.db, A, countId)).rejects.toBeInstanceOf(ConflictError)
    // Cannot post
    await expect(postCount(testDb.db, A, countId)).rejects.toBeInstanceOf(ConflictError)
  })

  test("listCounts returns counts newest first with accurate lineCount and differenceCount", async () => {
    const { materialId, locationId1 } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    await postStock(testDb.db, A, {
      kind: "opening",
      idempotencyKey: `open-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId: locationId1,
          qty: "100000",
          unit: "g",
          costMicro: 1_000_000n,
        },
      ],
    })

    const { id: count1 } = await startCount(testDb.db, A, {
      label: "Count 1",
      locationId: null,
    })
    const { id: count2 } = await startCount(testDb.db, A, {
      label: "Count 2",
      locationId: null,
    })

    const c2 = await getCount(testDb.db, A, count2)
    const line2 = c2.lines[0]
    if (!line2) throw new Error("Missing line in count 2")
    await setCountedQty(testDb.db, A, count2, line2.id, "90000")

    const list = await listCounts(testDb.db, A)
    expect(list.length).toBeGreaterThanOrEqual(2)

    // Newest first -> count2 then count1
    const idx2 = list.findIndex((c) => c.id === count2)
    const idx1 = list.findIndex((c) => c.id === count1)
    expect(idx2).toBeLessThan(idx1)

    const item2 = list[idx2]
    if (!item2) throw new Error("Missing item 2 in list")
    expect(item2.lineCount).toBe(1)
    expect(item2.differenceCount).toBe(1)

    const item1 = list[idx1]
    if (!item1) throw new Error("Missing item 1 in list")
    expect(item1.lineCount).toBe(1)
    expect(item1.differenceCount).toBe(0)
  })

  test("validation errors on startCount and addCountLine", async () => {
    const { materialId, locationId1, locationId2 } = await seedPrerequisites(
      A.tenantId,
      { tracksLots: true }
    )

    // Label too long
    await expect(
      startCount(testDb.db, A, {
        label: "a".repeat(81),
        locationId: null,
      })
    ).rejects.toMatchObject({
      fieldErrors: { label: "errors.field.range" },
    })

    // Inactive or invalid location on startCount
    await expect(
      startCount(testDb.db, A, {
        label: null,
        locationId: crypto.randomUUID(),
      })
    ).rejects.toMatchObject({
      fieldErrors: { locationId: "errors.field.reference" },
    })

    const { id: countId } = await startCount(testDb.db, A, {
      locationId: locationId1,
      label: "Scoped",
    })

    // Create lot
    const [lot] = await testDb.asAdmin((admin) =>
      admin
        .insert(materialLots)
        .values({
          tenantId: A.tenantId,
          materialId,
          lotCode: "LOT-VAL-1",
        })
        .returning({ id: materialLots.id })
    )
    if (!lot) throw new Error("Missing lot")

    // Location outside scope
    await expect(
      addCountLine(testDb.db, A, countId, {
        materialId,
        lotId: lot.id,
        locationId: locationId2,
      })
    ).rejects.toMatchObject({
      fieldErrors: { locationId: "errors.field.reference" },
    })

    // Add valid line
    await addCountLine(testDb.db, A, countId, {
      materialId,
      lotId: lot.id,
      locationId: locationId1,
    })

    // Duplicate line
    await expect(
      addCountLine(testDb.db, A, countId, {
        materialId,
        lotId: lot.id,
        locationId: locationId1,
      })
    ).rejects.toMatchObject({
      key: "errors.catalog.duplicate",
    })
  })

  test("unauthorized user without stock read permission cannot read counts", async () => {
    await expect(listCounts(testDb.db, unauthorizedA)).rejects.toBeInstanceOf(
      PermissionDeniedError
    )
    await expect(
      getCount(testDb.db, unauthorizedA, crypto.randomUUID())
    ).rejects.toBeInstanceOf(PermissionDeniedError)
  })

  test("getCount throws NotFoundError for unknown id", async () => {
    await expect(
      getCount(testDb.db, A, crypto.randomUUID())
    ).rejects.toBeInstanceOf(NotFoundError)
  })
})
