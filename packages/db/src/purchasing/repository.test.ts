import { afterEach, beforeEach, describe, expect, test } from "vitest"

import {
  ConflictError,
  DEFAULT_ROLES,
  ValidationError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  materials,
  stockLocations,
  suppliers,
  tenantCounters,
  tenantPolicies,
  tenants,
} from "../schema.ts"
import type { TenantContext } from "../tenant.ts"
import {
  cancelPurchase,
  closeShort,
  createPurchase,
  getPurchase,
  listPurchases,
  orderPurchase,
  PurchaseAlreadyReceivedError,
  PurchaseNotDraftError,
  updatePurchase,
} from "./repository.ts"
import { receivePurchase, reverseReceipt } from "./receiving.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let stockManagerA: TenantContext
let viewerA: TenantContext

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
  stockManagerA = {
    tenantId: tenantA,
    userId: "sm-a",
    permissions: DEFAULT_ROLES.stock_manager,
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

async function seedPrerequisites(tenantId: string, opts?: { tracksLots?: boolean; tracksExpiry?: boolean }) {
  return testDb.asAdmin(async (admin) => {
    const [supplier] = await admin
      .insert(suppliers)
      .values({
        tenantId,
        name: `Supplier-${crypto.randomUUID()}`,
        active: true,
      })
      .returning({ id: suppliers.id })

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

    const [loc] = await admin
      .insert(stockLocations)
      .values({
        tenantId,
        name: `Hangar-${crypto.randomUUID()}`,
        type: "warehouse",
      })
      .returning({ id: stockLocations.id })

    if (!supplier || !mat || !loc) throw new Error("Failed to seed prerequisites")
    return { supplierId: supplier.id, materialId: mat.id, locationId: loc.id }
  })
}

describe("purchasing repository", () => {
  test("number follows the policy pattern and increments", async () => {
    const { supplierId, materialId } = await seedPrerequisites(A.tenantId)

    const p1 = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [
        {
          materialId,
          qty: "100",
          unit: "kg",
          unitPrice: "50",
        },
      ],
    })
    expect(p1.number).toBe("ACH-2026-00001")

    const p2 = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-11",
      items: [
        {
          materialId,
          qty: "50",
          unit: "kg",
          unitPrice: "40",
        },
      ],
    })
    expect(p2.number).toBe("ACH-2026-00002")
  })

  test("edit only while draft", async () => {
    const { supplierId, materialId } = await seedPrerequisites(A.tenantId)

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [
        {
          materialId,
          qty: "100",
          unit: "kg",
          unitPrice: "50",
        },
      ],
    })

    // Edit while draft succeeds
    await updatePurchase(testDb.db, A, p.id, {
      supplierId,
      orderedAt: "2026-05-12",
      notes: "Updated draft notes",
      items: [
        {
          materialId,
          qty: "150",
          unit: "kg",
          unitPrice: "55",
        },
      ],
    })

    const updated = await getPurchase(testDb.db, A, p.id)
    expect(updated.orderedAt).toBe("2026-05-12")
    expect(updated.notes).toBe("Updated draft notes")
    expect(updated.items[0]?.qty).toBe("150000.000")

    // Order the purchase
    await orderPurchase(testDb.db, A, p.id)

    // Edit after order is refused
    await expect(
      updatePurchase(testDb.db, A, p.id, {
        supplierId,
        orderedAt: "2026-05-13",
        items: [
          {
            materialId,
            qty: "200",
            unit: "kg",
            unitPrice: "60",
          },
        ],
      })
    ).rejects.toThrow(PurchaseNotDraftError)
  })

  test("cancel refused after receipt", async () => {
    const { supplierId, materialId, locationId } = await seedPrerequisites(A.tenantId)

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [
        {
          materialId,
          qty: "100",
          unit: "kg",
          unitPrice: "50",
        },
      ],
    })

    await orderPurchase(testDb.db, A, p.id)

    const detail = await getPurchase(testDb.db, A, p.id)
    const itemId = detail.items[0]?.id
    if (!itemId) throw new Error("Missing item id")

    // Partially receive
    await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: `cancel-test-${crypto.randomUUID()}`,
      lines: [
        {
          purchaseItemId: itemId,
          qty: "50",
          unit: "kg",
          locationId,
        },
      ],
    })

    // Cancel must be refused
    await expect(cancelPurchase(testDb.db, A, p.id)).rejects.toThrow(
      PurchaseAlreadyReceivedError
    )
  })

  test("prices hidden without finance permission", async () => {
    const { supplierId, materialId } = await seedPrerequisites(A.tenantId)

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      transportCost: "1000",
      items: [
        {
          materialId,
          qty: "100",
          unit: "kg",
          unitPrice: "50",
        },
      ],
    })

    // Viewer (has reports.view.stock, but neither stock.receive nor reports.view.finance)
    const listViewer = await listPurchases(testDb.db, viewerA)
    const rowViewer = listViewer.find((r) => r.id === p.id)
    expect(rowViewer?.total).toBeNull()

    const detailViewer = await getPurchase(testDb.db, viewerA, p.id)
    expect(detailViewer.totals).toBeNull()
    expect(detailViewer.transportCost).toBeNull()
    expect(detailViewer.items[0]?.unitPrice).toBeNull()
    expect(detailViewer.items[0]?.unitCost).toBeNull()
    expect(detailViewer.items[0]?.transportCostMicro).toBeNull()
    expect(detailViewer.items[0]?.lineValue).toBeNull()

    // Stock manager (has stock.receive)
    const listSm = await listPurchases(testDb.db, stockManagerA)
    const rowSm = listSm.find((r) => r.id === p.id)
    expect(rowSm?.total).not.toBeNull()

    const detailSm = await getPurchase(testDb.db, stockManagerA, p.id)
    expect(detailSm.totals).not.toBeNull()
    expect(detailSm.items[0]?.unitPrice).not.toBeNull()
    expect(detailSm.items[0]?.unitCost).not.toBeNull()
    expect(detailSm.items[0]?.lineValue).not.toBeNull()
  })

  test("transport not included when policy is false", async () => {
    // Set policy costing.include_transport_in_material = false
    await testDb.asAdmin((admin) =>
      admin.insert(tenantPolicies).values({
        tenantId: A.tenantId,
        key: "costing.include_transport_in_material",
        value: "false",
      })
    )

    const { supplierId, materialId } = await seedPrerequisites(A.tenantId)

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      transportCost: "1000", // 1 000 DZD
      items: [
        {
          materialId,
          qty: "2",
          unit: "t",
          unitPrice: "5000",
        },
      ],
    })

    await orderPurchase(testDb.db, A, p.id)

    const detail = await getPurchase(testDb.db, A, p.id)
    const item = detail.items[0]
    expect(item?.transportCostMicro).toBe("0.000000")
  })

  test("validates supplier must be active", async () => {
    const { materialId } = await seedPrerequisites(A.tenantId)

    // Inactive supplier
    const [inactiveSupplier] = await testDb.asAdmin((admin) =>
      admin
        .insert(suppliers)
        .values({
          tenantId: A.tenantId,
          name: `Inactive-${crypto.randomUUID()}`,
          active: false,
        })
        .returning({ id: suppliers.id })
    )
    if (!inactiveSupplier) throw new Error("Failed to insert inactive supplier")

    await expect(
      createPurchase(testDb.db, A, {
        supplierId: inactiveSupplier.id,
        orderedAt: "2026-05-10",
        items: [
          {
            materialId,
            qty: "10",
            unit: "kg",
            unitPrice: "100",
          },
        ],
      })
    ).rejects.toThrow(ValidationError)
  })

  test("closeShort marks partially received purchase as received", async () => {
    const { supplierId, materialId, locationId } = await seedPrerequisites(A.tenantId)

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [
        {
          materialId,
          qty: "100",
          unit: "kg",
          unitPrice: "50",
        },
      ],
    })

    await orderPurchase(testDb.db, A, p.id)

    const detail = await getPurchase(testDb.db, A, p.id)
    const itemId = detail.items[0]?.id
    if (!itemId) throw new Error("Missing item id")

    await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: `close-short-${crypto.randomUUID()}`,
      lines: [
        {
          purchaseItemId: itemId,
          qty: "40",
          unit: "kg",
          locationId,
        },
      ],
    })

    const afterRec = await getPurchase(testDb.db, A, p.id)
    expect(afterRec.status).toBe("partially_received")
    expect(afterRec.closedShort).toBe(false)

    // Close short
    await closeShort(testDb.db, A, p.id)

    const afterClose = await getPurchase(testDb.db, A, p.id)
    expect(afterClose.status).toBe("received")
    expect(afterClose.closedShort).toBe(true)
  })

  test("listPurchases filters by status and supplier", async () => {
    const { supplierId: s1, materialId } = await seedPrerequisites(A.tenantId)
    const { supplierId: s2 } = await seedPrerequisites(A.tenantId)

    const p1 = await createPurchase(testDb.db, A, {
      supplierId: s1,
      orderedAt: "2026-05-10",
      items: [{ materialId, qty: "10", unit: "kg", unitPrice: "50" }],
    })

    const p2 = await createPurchase(testDb.db, A, {
      supplierId: s2,
      orderedAt: "2026-05-11",
      items: [{ materialId, qty: "20", unit: "kg", unitPrice: "50" }],
    })
    await orderPurchase(testDb.db, A, p2.id)

    // Filter by status ordered
    const orderedList = await listPurchases(testDb.db, A, { status: "ordered" })
    expect(orderedList.some((p) => p.id === p2.id)).toBe(true)
    expect(orderedList.some((p) => p.id === p1.id)).toBe(false)

    // Filter by supplier s1
    const s1List = await listPurchases(testDb.db, A, { supplierId: s1 })
    expect(s1List.some((p) => p.id === p1.id)).toBe(true)
    expect(s1List.some((p) => p.id === p2.id)).toBe(false)
  })

  test("received percent averages items", async () => {
    const { supplierId, locationId } = await seedPrerequisites(A.tenantId)
    const [mat2] = await testDb.asAdmin(async (admin) =>
      admin
        .insert(materials)
        .values({
          tenantId: A.tenantId,
          name: `Seeds-${crypto.randomUUID()}`,
          category: "other",
          baseUnit: "g",
          tracksLots: false,
          tracksExpiry: false,
        })
        .returning({ id: materials.id })
    )
    if (!mat2) throw new Error("Failed to seed mat2")

    const { materialId: soilId } = await seedPrerequisites(A.tenantId)
    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [
        {
          materialId: soilId,
          qty: "2",
          unit: "t",
          unitPrice: "5000",
        },
        {
          materialId: mat2.id,
          qty: "1",
          unit: "kg",
          unitPrice: "1000",
        },
      ],
    })

    await orderPurchase(testDb.db, A, p.id)
    const detail = await getPurchase(testDb.db, A, p.id)
    const soilItemId = detail.items[0]?.id
    if (!soilItemId) throw new Error("Missing item id")

    await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: `ratio-test-${crypto.randomUUID()}`,
      lines: [
        {
          purchaseItemId: soilItemId,
          qty: "1.2",
          unit: "t",
          locationId,
        },
      ],
    })

    const list = await listPurchases(testDb.db, A)
    const row = list.find((r) => r.id === p.id)
    expect(row?.receivedPct).toBe(30)
  })

  test("duplicate purchase number throws ConflictError errors.purchase.numberTaken", async () => {
    const { supplierId, materialId } = await seedPrerequisites(A.tenantId)

    // Create first purchase -> gets number e.g. ACH-2026-00001
    const p1 = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [{ materialId, qty: "10", unit: "kg", unitPrice: "100" }],
    })
    expect(p1.number).toBeTruthy()

    // Reset tenantCounter to 1 to force collision on nextDocumentNumber
    await testDb.asAdmin((admin) =>
      admin.update(tenantCounters).set({ nextValue: 1 })
    )

    // Second purchase will collide on purchases_tenant_number
    await expect(
      createPurchase(testDb.db, A, {
        supplierId,
        orderedAt: "2026-05-10",
        items: [{ materialId, qty: "20", unit: "kg", unitPrice: "100" }],
      })
    ).rejects.toThrow(ConflictError)

    try {
      await createPurchase(testDb.db, A, {
        supplierId,
        orderedAt: "2026-05-10",
        items: [{ materialId, qty: "20", unit: "kg", unitPrice: "100" }],
      })
    } catch (err) {
      expect(err).toBeInstanceOf(ConflictError)
      expect((err as ConflictError).message).toBe("errors.purchase.numberTaken")
    }
  })

  test("purchase whose receipts were all reversed can be cancelled", async () => {
    const { supplierId, materialId, locationId } = await seedPrerequisites(A.tenantId)

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [{ materialId, qty: "100", unit: "kg", unitPrice: "50" }],
    })
    await orderPurchase(testDb.db, A, p.id)

    const detail = await getPurchase(testDb.db, A, p.id)
    const itemId = detail.items[0]?.id
    if (!itemId) throw new Error("Missing item id")

    const receipt = await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: `rec-cancel-${crypto.randomUUID()}`,
      lines: [{ purchaseItemId: itemId, qty: "100", unit: "kg", locationId }],
    })

    // Cannot cancel while received
    await expect(cancelPurchase(testDb.db, A, p.id)).rejects.toThrow(PurchaseAlreadyReceivedError)

    // Reverse all receipts
    await reverseReceipt(testDb.db, A, receipt.id, "Reversing receipt for cancellation test")

    // Now purchase can be cancelled
    const res = await cancelPurchase(testDb.db, A, p.id)
    expect(res.id).toBe(p.id)

    const afterCancel = await getPurchase(testDb.db, A, p.id)
    expect(afterCancel.status).toBe("cancelled")
  })

  test("changing orderedAt to a different year than the number's year throws ValidationError", async () => {
    const { supplierId, materialId } = await seedPrerequisites(A.tenantId)

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [{ materialId, qty: "100", unit: "kg", unitPrice: "50" }],
    })

    // Updating within the same year (2026) succeeds
    await updatePurchase(testDb.db, A, p.id, {
      supplierId,
      orderedAt: "2026-11-20",
      items: [{ materialId, qty: "100", unit: "kg", unitPrice: "50" }],
    })

    const updated = await getPurchase(testDb.db, A, p.id)
    expect(updated.orderedAt).toBe("2026-11-20")

    // Updating to a different year (2027) throws ValidationError with errors.purchase.yearLocked
    await expect(
      updatePurchase(testDb.db, A, p.id, {
        supplierId,
        orderedAt: "2027-01-15",
        items: [{ materialId, qty: "100", unit: "kg", unitPrice: "50" }],
      })
    ).rejects.toThrow(ValidationError)

    try {
      await updatePurchase(testDb.db, A, p.id, {
        supplierId,
        orderedAt: "2027-01-15",
        items: [{ materialId, qty: "100", unit: "kg", unitPrice: "50" }],
      })
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors.orderedAt).toBe("errors.purchase.yearLocked")
    }
  })
})
