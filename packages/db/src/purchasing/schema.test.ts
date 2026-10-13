import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { eq } from "drizzle-orm"

import { ConflictError, DEFAULT_ROLES } from "@workspace/domain"

import { createCatalogRecord } from "../catalogs/repository.ts"
import { createTestDb } from "../client.ts"
import {
  materialLots,
  materials,
  purchaseItems,
  purchaseReceiptLines,
  purchaseReceipts,
  purchases,
  stockLocations,
  stockMovements,
  suppliers,
  tenantCounters,
  tenants,
} from "../schema.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"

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

    const supRows = await admin
      .insert(suppliers)
      .values({
        tenantId,
        name: `Fournisseur-${crypto.randomUUID()}`,
      })
      .returning({ id: suppliers.id })
    const supplierId = supRows[0]?.id
    if (!supplierId) throw new Error("failed to seed supplier")

    const lotRows = await admin
      .insert(materialLots)
      .values({
        tenantId,
        materialId,
        supplierId,
        lotCode: `LOT-${crypto.randomUUID()}`,
      })
      .returning({ id: materialLots.id })
    const lotId = lotRows[0]?.id
    if (!lotId) throw new Error("failed to seed lot")

    const movRows = await admin
      .insert(stockMovements)
      .values({
        tenantId,
        groupId: crypto.randomUUID(),
        type: "opening",
        materialId,
        lotId,
        locationId,
        qty: "100.000",
        unitCost: "1.000000",
        value: 100000n,
      })
      .returning({ id: stockMovements.id })
    const movementId = movRows[0]?.id
    if (!movementId) throw new Error("failed to seed movement")

    return { materialId, locationId, supplierId, lotId, movementId }
  })
}

describe("purchasing schema and RLS", () => {
  test("tenant isolation on every purchasing table", async () => {
    const { materialId, locationId, supplierId, lotId, movementId } = await seedPrerequisites(A.tenantId)

    await testDb.asAdmin(async (admin) => {
      await admin.insert(tenantCounters).values({
        tenantId: A.tenantId,
        key: "purchase",
        year: 2026,
        nextValue: 2,
      })

      const [purchase] = await admin
        .insert(purchases)
        .values({
          tenantId: A.tenantId,
          number: "ACH-2026-00001",
          supplierId,
          orderedAt: "2026-10-13",
          status: "ordered",
        })
        .returning({ id: purchases.id })
      if (!purchase) throw new Error("failed to seed purchase")

      const [item] = await admin
        .insert(purchaseItems)
        .values({
          tenantId: A.tenantId,
          purchaseId: purchase.id,
          position: 1,
          materialId,
          qty: "100.000",
          entryUnit: "kg",
          unitPrice: 5000n,
          unitCost: "5.000000",
        })
        .returning({ id: purchaseItems.id })
      if (!item) throw new Error("failed to seed purchase item")

      const [receipt] = await admin
        .insert(purchaseReceipts)
        .values({
          tenantId: A.tenantId,
          purchaseId: purchase.id,
          idempotencyKey: crypto.randomUUID(),
          movementGroupId: crypto.randomUUID(),
        })
        .returning({ id: purchaseReceipts.id })
      if (!receipt) throw new Error("failed to seed purchase receipt")

      await admin.insert(purchaseReceiptLines).values({
        tenantId: A.tenantId,
        receiptId: receipt.id,
        purchaseItemId: item.id,
        qty: "100.000",
        locationId,
        lotId,
        movementId,
      })
    })

    // Tenant B queries all six tables and sees empty arrays
    const bSuppliers = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(suppliers))
    expect(bSuppliers).toEqual([])

    const bCounters = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(tenantCounters))
    expect(bCounters).toEqual([])

    const bPurchases = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(purchases))
    expect(bPurchases).toEqual([])

    const bItems = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(purchaseItems))
    expect(bItems).toEqual([])

    const bReceipts = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(purchaseReceipts))
    expect(bReceipts).toEqual([])

    const bReceiptLines = await runAsTenant(testDb.db, B, null, (tx) => tx.select().from(purchaseReceiptLines))
    expect(bReceiptLines).toEqual([])

    // Tenant A queries all six tables and sees its seeded rows
    const aSuppliers = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(suppliers))
    expect(aSuppliers).toHaveLength(1)

    const aCounters = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(tenantCounters))
    expect(aCounters).toHaveLength(1)

    const aPurchases = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(purchases))
    expect(aPurchases).toHaveLength(1)

    const aItems = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(purchaseItems))
    expect(aItems).toHaveLength(1)

    const aReceipts = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(purchaseReceipts))
    expect(aReceipts).toHaveLength(1)

    const aReceiptLines = await runAsTenant(testDb.db, A, null, (tx) => tx.select().from(purchaseReceiptLines))
    expect(aReceiptLines).toHaveLength(1)
  })

  test("stock_manager can create suppliers, viewer cannot", async () => {
    const stockManagerA: TenantContext = {
      tenantId: A.tenantId,
      userId: "stock-manager-a",
      permissions: DEFAULT_ROLES.stock_manager,
    }
    const viewerA: TenantContext = {
      tenantId: A.tenantId,
      userId: "viewer-a",
      permissions: DEFAULT_ROLES.viewer,
    }

    // stock_manager has stock.receive and can create suppliers
    const created = await createCatalogRecord(testDb.db, stockManagerA, "suppliers", {
      name: "Fournisseur Engrais Nord",
      phone: "0550112233",
    })
    expect(created).toMatchObject({
      name: "Fournisseur Engrais Nord",
      phone: "0550112233",
      active: true,
    })

    // viewer does not have stock.receive (or settings.manage) and is rejected
    await expect(
      createCatalogRecord(testDb.db, viewerA, "suppliers", {
        name: "Fournisseur Rejeté",
      })
    ).rejects.toBeInstanceOf(PermissionDeniedError)
  })

  test("owner without stock.receive? — owner has all", async () => {
    // Verify DEFAULT_ROLES.owner contains all permissions, including stock.receive
    expect(DEFAULT_ROLES.owner).toContain("stock.receive")
    expect(DEFAULT_ROLES.owner).toContain("settings.manage")

    const ownerA: TenantContext = {
      tenantId: A.tenantId,
      userId: "owner-a",
      permissions: DEFAULT_ROLES.owner,
    }

    const created = await createCatalogRecord(testDb.db, ownerA, "suppliers", {
      name: "Fournisseur Propriétaire",
      address: "Blida",
    })
    expect(created).toMatchObject({
      name: "Fournisseur Propriétaire",
      address: "Blida",
    })
  })

  test("supplier name unique case-insensitively", async () => {
    await createCatalogRecord(testDb.db, A, "suppliers", {
      name: "Pépinière Algiers Seeds",
      phone: "0555001122",
    })

    // Duplicate name with different casing in same tenant fails with ConflictError
    await expect(
      createCatalogRecord(testDb.db, A, "suppliers", {
        name: "PÉPINIÈRE ALGIERS SEEDS",
        phone: "0555009988",
      })
    ).rejects.toBeInstanceOf(ConflictError)

    // Direct SQL insert also fails unique index constraint
    let directError: unknown = null
    try {
      await runAsTenant(testDb.db, A, "stock.receive", (tx) =>
        tx.insert(suppliers).values({
          tenantId: A.tenantId,
          name: "pépinière algiers seeds",
        })
      )
    } catch (err) {
      directError = err
    }
    expect(directError).not.toBeNull()
    const errMsg = String(
      (directError as Error & { cause?: Error })?.cause?.message ?? (directError as Error)?.message
    )
    expect(errMsg).toMatch(/suppliers_tenant_name_ci|unique|duplicate/i)

    // Same name in tenant B succeeds
    const createdB = await createCatalogRecord(testDb.db, B, "suppliers", {
      name: "pépinière algiers seeds",
    })
    expect(createdB.id).toBeDefined()
  })

  test("receipt lines cannot be updated by app_user", async () => {
    const { materialId, locationId, supplierId, lotId, movementId } = await seedPrerequisites(A.tenantId)

    const { receiptId, receiptLineId } = await testDb.asAdmin(async (admin) => {
      const [purchase] = await admin
        .insert(purchases)
        .values({
          tenantId: A.tenantId,
          number: "ACH-2026-00099",
          supplierId,
          orderedAt: "2026-10-13",
          status: "received",
        })
        .returning({ id: purchases.id })
      if (!purchase) throw new Error("failed to insert purchase")

      const [item] = await admin
        .insert(purchaseItems)
        .values({
          tenantId: A.tenantId,
          purchaseId: purchase.id,
          position: 1,
          materialId,
          qty: "50.000",
          entryUnit: "kg",
          unitPrice: 2000n,
          unitCost: "2.000000",
        })
        .returning({ id: purchaseItems.id })
      if (!item) throw new Error("failed to insert item")

      const [receipt] = await admin
        .insert(purchaseReceipts)
        .values({
          tenantId: A.tenantId,
          purchaseId: purchase.id,
          idempotencyKey: crypto.randomUUID(),
          movementGroupId: crypto.randomUUID(),
        })
        .returning({ id: purchaseReceipts.id })
      if (!receipt) throw new Error("failed to insert receipt")

      const [line] = await admin
        .insert(purchaseReceiptLines)
        .values({
          tenantId: A.tenantId,
          receiptId: receipt.id,
          purchaseItemId: item.id,
          qty: "50.000",
          locationId,
          lotId,
          movementId,
        })
        .returning({ id: purchaseReceiptLines.id })
      if (!line) throw new Error("failed to insert line")

      return { receiptId: receipt.id, receiptLineId: line.id }
    })

    // UPDATE on purchaseReceiptLines is forbidden for app_user
    let updateLineError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .update(purchaseReceiptLines)
          .set({ qty: "99.000" })
          .where(eq(purchaseReceiptLines.id, receiptLineId))
      )
    } catch (err) {
      updateLineError = err
    }
    expect(updateLineError).not.toBeNull()
    const updateLineMsg = String(
      (updateLineError as Error & { cause?: Error })?.cause?.message ??
        (updateLineError as Error)?.message
    )
    expect(updateLineMsg).toMatch(/permission denied/i)

    // DELETE on purchaseReceiptLines is forbidden for app_user
    let deleteLineError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.delete(purchaseReceiptLines).where(eq(purchaseReceiptLines.id, receiptLineId))
      )
    } catch (err) {
      deleteLineError = err
    }
    expect(deleteLineError).not.toBeNull()
    const deleteLineMsg = String(
      (deleteLineError as Error & { cause?: Error })?.cause?.message ??
        (deleteLineError as Error)?.message
    )
    expect(deleteLineMsg).toMatch(/permission denied/i)

    // Updating ungranted columns on purchaseReceipts (e.g. notes) is forbidden
    let updateReceiptNotesError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .update(purchaseReceipts)
          .set({ notes: "tampered" })
          .where(eq(purchaseReceipts.id, receiptId))
      )
    } catch (err) {
      updateReceiptNotesError = err
    }
    expect(updateReceiptNotesError).not.toBeNull()
    const updateReceiptNotesMsg = String(
      (updateReceiptNotesError as Error & { cause?: Error })?.cause?.message ??
        (updateReceiptNotesError as Error)?.message
    )
    expect(updateReceiptNotesMsg).toMatch(/permission denied/i)

    // Updating granted columns on purchaseReceipts (reversedAt, reversalReason) succeeds
    const now = new Date()
    const [updatedReceipt] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .update(purchaseReceipts)
        .set({ reversedAt: now, reversalReason: "erreur de saisie" })
        .where(eq(purchaseReceipts.id, receiptId))
        .returning({ id: purchaseReceipts.id, reversalReason: purchaseReceipts.reversalReason })
    )
    expect(updatedReceipt?.reversalReason).toBe("erreur de saisie")
  })
})
