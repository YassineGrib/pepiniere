import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { eq } from "drizzle-orm"

import { DEFAULT_ROLES } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  materialLots,
  materials,
  materialValuation,
  stockBalances,
  stockCountLines,
  stockCounts,
  stockLocations,
  stockMovements,
  tenants,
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

async function seedPrerequisites(tenantId: string) {
  return testDb.asAdmin(async (admin) => {
    const matRows = await admin
      .insert(materials)
      .values({
        tenantId,
        name: `Substrat-${crypto.randomUUID()}`,
        category: "soil",
        baseUnit: "g",
        tracksLots: true,
      })
      .returning({ id: materials.id })
    const materialId = matRows[0]?.id
    if (!materialId) throw new Error("failed to seed material")

    const locRows = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `Hangar-${crypto.randomUUID()}`,
        type: "warehouse",
      })
      .returning({ id: stockLocations.id })
    const locationId = locRows[0]?.id
    if (!locationId) throw new Error("failed to seed location")

    const lotRows = await admin
      .insert(materialLots)
      .values({
        tenantId,
        materialId,
        lotCode: `LOT-${crypto.randomUUID()}`,
      })
      .returning({ id: materialLots.id })
    const lotId = lotRows[0]?.id
    if (!lotId) throw new Error("failed to seed lot")

    return { materialId, locationId, lotId }
  })
}

describe("stock schema, RLS, and append-only constraints", () => {
  test("app_user cannot update or delete movements", async () => {
    const { materialId, locationId, lotId } = await seedPrerequisites(A.tenantId)
    const groupId = crypto.randomUUID()

    const [inserted] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(stockMovements)
        .values({
          tenantId: A.tenantId,
          groupId,
          type: "opening",
          materialId,
          lotId,
          locationId,
          qty: "100.000",
          unitCost: "5.000000",
          value: 500000n,
        })
        .returning({ id: stockMovements.id })
    )
    const movementId = inserted?.id
    if (!movementId) throw new Error("failed to insert movement")

    let updateError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .update(stockMovements)
          .set({ reason: "tampered" })
          .where(eq(stockMovements.id, movementId))
      )
    } catch (err) {
      updateError = err
    }
    expect(updateError).not.toBeNull()
    const updateErrMsg = String(
      (updateError as Error & { cause?: Error })?.cause?.message ??
        (updateError as Error)?.message
    )
    expect(updateErrMsg).toMatch(/permission denied|append-only/i)

    let deleteError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.delete(stockMovements).where(eq(stockMovements.id, movementId))
      )
    } catch (err) {
      deleteError = err
    }
    expect(deleteError).not.toBeNull()
    const deleteErrMsg = String(
      (deleteError as Error & { cause?: Error })?.cause?.message ??
        (deleteError as Error)?.message
    )
    expect(deleteErrMsg).toMatch(/permission denied|append-only/i)

    const [remaining] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements).where(eq(stockMovements.id, movementId))
    )
    expect(remaining).toBeDefined()
    expect(remaining?.reason).toBeNull()
  })

  test("owner role trigger also blocks update", async () => {
    const { materialId, locationId, lotId } = await seedPrerequisites(A.tenantId)
    const groupId = crypto.randomUUID()

    const rows = await testDb.asAdmin((admin) =>
      admin
        .insert(stockMovements)
        .values({
          tenantId: A.tenantId,
          groupId,
          type: "opening",
          materialId,
          lotId,
          locationId,
          qty: "100.000",
          unitCost: "5.000000",
          value: 500000n,
        })
        .returning({ id: stockMovements.id })
    )
    const movementId = rows[0]?.id
    if (!movementId) throw new Error("failed to insert movement")

    let updateError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin
          .update(stockMovements)
          .set({ reason: "tampered-by-owner" })
          .where(eq(stockMovements.id, movementId))
      )
    } catch (err) {
      updateError = err
    }
    expect(updateError).not.toBeNull()
    const updateErrMsg = String(
      (updateError as Error & { cause?: Error })?.cause?.message ??
        (updateError as Error)?.message
    )
    expect(updateErrMsg).toMatch(/stock_movements is append-only/)

    let deleteError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin.delete(stockMovements).where(eq(stockMovements.id, movementId))
      )
    } catch (err) {
      deleteError = err
    }
    expect(deleteError).not.toBeNull()
    const deleteErrMsg = String(
      (deleteError as Error & { cause?: Error })?.cause?.message ??
        (deleteError as Error)?.message
    )
    expect(deleteErrMsg).toMatch(/stock_movements is append-only/)
  })

  test("tenant isolation on every stock table", async () => {
    const { materialId, locationId, lotId } = await seedPrerequisites(A.tenantId)
    const groupId = crypto.randomUUID()

    await testDb.asAdmin(async (admin) => {
      await admin.insert(stockMovements).values({
        tenantId: A.tenantId,
        groupId,
        type: "opening",
        materialId,
        lotId,
        locationId,
        qty: "50.000",
        unitCost: "2.000000",
        value: 100000n,
      })

      await admin.insert(stockBalances).values({
        tenantId: A.tenantId,
        materialId,
        lotId,
        locationId,
        onHand: "50.000",
      })

      await admin.insert(materialValuation).values({
        tenantId: A.tenantId,
        materialId,
        totalQty: "50.000",
        avgUnitCost: "2.000000",
      })

      const countRows = await admin
        .insert(stockCounts)
        .values({
          tenantId: A.tenantId,
          label: "Annual Count",
          status: "draft",
        })
        .returning({ id: stockCounts.id })
      const countId = countRows[0]?.id
      if (!countId) throw new Error("failed to insert count")

      await admin.insert(stockCountLines).values({
        tenantId: A.tenantId,
        countId,
        materialId,
        lotId,
        locationId,
        systemQty: "50.000",
      })
    })

    const bLots = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(materialLots))
    expect(bLots).toEqual([])

    const bMovements = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(stockMovements)
    )
    expect(bMovements).toEqual([])

    const bBalances = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(stockBalances))
    expect(bBalances).toEqual([])

    const bValuation = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(materialValuation)
    )
    expect(bValuation).toEqual([])

    const bCounts = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(stockCounts))
    expect(bCounts).toEqual([])

    const bCountLines = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(stockCountLines)
    )
    expect(bCountLines).toEqual([])

    const aLots = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(materialLots))
    expect(aLots).toHaveLength(1)

    const aMovements = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockMovements)
    )
    expect(aMovements).toHaveLength(1)

    const aBalances = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(stockBalances))
    expect(aBalances).toHaveLength(1)

    const aValuation = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(materialValuation)
    )
    expect(aValuation).toHaveLength(1)

    const aCounts = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(stockCounts))
    expect(aCounts).toHaveLength(1)

    const aCountLines = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(stockCountLines)
    )
    expect(aCountLines).toHaveLength(1)
  })

  test("lot code unique per material case-insensitively", async () => {
    const matRows = await testDb.asAdmin((admin) =>
      admin
        .insert(materials)
        .values([
          {
            tenantId: A.tenantId,
            name: "Material 1",
            category: "soil",
            baseUnit: "g",
            tracksLots: true,
          },
          {
            tenantId: A.tenantId,
            name: "Material 2",
            category: "soil",
            baseUnit: "g",
            tracksLots: true,
          },
        ])
        .returning({ id: materials.id })
    )
    const mat1Id = matRows[0]?.id
    const mat2Id = matRows[1]?.id
    if (!mat1Id || !mat2Id) throw new Error("failed to seed materials")

    await runAsTenant(testDb.db, A, null, (tx) =>
      tx.insert(materialLots).values({
        tenantId: A.tenantId,
        materialId: mat1Id,
        lotCode: "LOT-1",
      })
    )

    let duplicateError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(materialLots).values({
          tenantId: A.tenantId,
          materialId: mat1Id,
          lotCode: "lot-1",
        })
      )
    } catch (err) {
      duplicateError = err
    }
    expect(duplicateError).not.toBeNull()
    const dupErrMsg = String(
      (duplicateError as Error & { cause?: Error })?.cause?.message ??
        (duplicateError as Error)?.message
    )
    expect(dupErrMsg).toMatch(/unique|duplicate/i)

    const [lotOnMat2] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(materialLots)
        .values({
          tenantId: A.tenantId,
          materialId: mat2Id,
          lotCode: "lot-1",
        })
        .returning({ id: materialLots.id })
    )
    expect(lotOnMat2?.id).toBeDefined()
  })

  test("movement quantity cannot be zero", async () => {
    const { materialId, locationId, lotId } = await seedPrerequisites(A.tenantId)
    const groupId = crypto.randomUUID()

    let zeroError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.insert(stockMovements).values({
          tenantId: A.tenantId,
          groupId,
          type: "adjustment",
          materialId,
          lotId,
          locationId,
          qty: "0",
          unitCost: "1.000000",
          value: 0n,
        })
      )
    } catch (err) {
      zeroError = err
    }
    expect(zeroError).not.toBeNull()
    const zeroErrMsg = String(
      (zeroError as Error & { cause?: Error })?.cause?.message ??
        (zeroError as Error)?.message
    )
    expect(zeroErrMsg).toMatch(/stock_movements_qty_nonzero|check constraint/i)

    const [positiveMovement] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(stockMovements)
        .values({
          tenantId: A.tenantId,
          groupId,
          type: "adjustment",
          materialId,
          lotId,
          locationId,
          qty: "10.000",
          unitCost: "1.000000",
          value: 10000n,
        })
        .returning({ id: stockMovements.id })
    )
    expect(positiveMovement?.id).toBeDefined()

    const [negativeMovement] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .insert(stockMovements)
        .values({
          tenantId: A.tenantId,
          groupId,
          type: "adjustment",
          materialId,
          lotId,
          locationId,
          qty: "-5.000",
          unitCost: "1.000000",
          value: -5000n,
        })
        .returning({ id: stockMovements.id })
    )
    expect(negativeMovement?.id).toBeDefined()
  })
})
