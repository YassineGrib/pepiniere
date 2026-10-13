import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { and, eq, inArray } from "drizzle-orm"

import {
  DEFAULT_ROLES,
  ValidationError,
} from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  auditLogs,
  materialLots,
  materials,
  purchaseReceiptLines,
  purchaseReceipts,
  stockLocations,
  stockMovements,
  suppliers,
  tenants,
} from "../schema.ts"
import { postStock } from "../stock/posting.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import {
  cancelPurchase,
  createPurchase,
  getPurchase,
  orderPurchase,
  PurchaseAlreadyReceivedError,
} from "./repository.ts"
import { receivePurchase, reverseReceipt } from "./receiving.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext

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

describe("purchasing receiving", () => {
  test("partial receipts share the frozen unit cost", async () => {
    // 11 000 DZD worked numbers:
    // Order 2 t @ 5 000 DZD/t with 1 000 DZD transport (policy costing.include_transport_in_material default true).
    // Receipts 1,2 t and 0,8 t -> movement values 660 000 and 440 000 centimes, unit cost 0.550000 centime/g.
    const { supplierId, materialId, locationId } = await seedPrerequisites(A.tenantId)

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      transportCost: "1000", // 1 000 DZD = 100 000 centimes
      items: [
        {
          materialId,
          qty: "2",
          unit: "t",
          unitPrice: "5000", // 5 000 DZD/t
        },
      ],
    })

    await orderPurchase(testDb.db, A, p.id)

    const detailAfterOrder = await getPurchase(testDb.db, A, p.id)
    const item = detailAfterOrder.items[0]
    if (!item) throw new Error("Missing purchase item")
    // Extra transport cost micro: 100 000 centimes / 2 000 000 g = 0.050000 centime/g = 50 000 micro-centimes/g
    expect(item.transportCostMicro).toBe("0.050000")
    expect(item.unitCost).toBe("0.500000")

    // Receipt 1: 1,2 t
    const r1 = await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: `receipt-1-${crypto.randomUUID()}`,
      lines: [
        {
          purchaseItemId: item.id,
          qty: "1.2",
          unit: "t",
          locationId,
        },
      ],
    })

    // Receipt 2: 0,8 t
    const r2 = await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: `receipt-2-${crypto.randomUUID()}`,
      lines: [
        {
          purchaseItemId: item.id,
          qty: "0.8",
          unit: "t",
          locationId,
        },
      ],
    })

    // Check movements created
    const [rec1] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(purchaseReceipts).where(eq(purchaseReceipts.id, r1.id))
    )
    const [rec2] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(purchaseReceipts).where(eq(purchaseReceipts.id, r2.id))
    )
    if (!rec1 || !rec2) throw new Error("Missing receipts")

    const mvRows = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockMovements)
        .where(inArray(stockMovements.groupId, [rec1.movementGroupId, rec2.movementGroupId]))
    )

    const mv1 = mvRows.find((m) => m.groupId === rec1.movementGroupId)
    const mv2 = mvRows.find((m) => m.groupId === rec2.movementGroupId)
    if (!mv1 || !mv2) throw new Error("Missing stock movements")

    // Both receipts have unit cost 0.550000 centime/g
    expect(mv1.unitCost).toBe("0.550000")
    expect(mv2.unitCost).toBe("0.550000")

    // Movement values 660 000 and 440 000 centimes
    expect(mv1.value).toBe(660_000n)
    expect(mv2.value).toBe(440_000n)

    // Sum of values = exactly 1 100 000 centimes (11 000 DZD)
    expect(mv1.value + mv2.value).toBe(1_100_000n)

    // Status is fully received
    const detailFinal = await getPurchase(testDb.db, A, p.id)
    expect(detailFinal.status).toBe("received")
  })

  test("over-receipt is refused with the remaining quantity", async () => {
    const { supplierId, materialId, locationId } = await seedPrerequisites(A.tenantId)

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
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
    if (!item) throw new Error("Missing purchase item")

    // Receive 1,2 t (1 200 000 g)
    await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: `over-rec-1-${crypto.randomUUID()}`,
      lines: [
        {
          purchaseItemId: item.id,
          qty: "1.2",
          unit: "t",
          locationId,
        },
      ],
    })

    // Remaining is 0,8 t (800 000 g). Attempting to receive 1 t (1 000 000 g) must be refused
    let error: unknown = null
    try {
      await receivePurchase(testDb.db, A, p.id, {
        idempotencyKey: `over-rec-2-${crypto.randomUUID()}`,
        lines: [
          {
            purchaseItemId: item.id,
            qty: "1",
            unit: "t",
            locationId,
          },
        ],
      })
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(ValidationError)
    const valErr = error as ValidationError
    expect(valErr.fieldErrors["lines.0.qty"]).toBe("errors.purchase.overReceipt")
    expect(valErr.params?.remaining).toBe("800000.000")
  })

  test("receipt reversal refused when consumed", async () => {
    const { supplierId, materialId, locationId } = await seedPrerequisites(A.tenantId, {
      tracksLots: false,
    })

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [
        {
          materialId,
          qty: "1000",
          unit: "g",
          unitPrice: "10",
        },
      ],
    })

    await orderPurchase(testDb.db, A, p.id)

    const detail = await getPurchase(testDb.db, A, p.id)
    const item = detail.items[0]
    if (!item) throw new Error("Missing purchase item")

    // Receive 1 000 g
    const receipt = await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: `rev-consumed-${crypto.randomUUID()}`,
      lines: [
        {
          purchaseItemId: item.id,
          qty: "1000",
          unit: "g",
          locationId,
        },
      ],
    })

    // Issue 500 g out of the location (consuming stock)
    await postStock(testDb.db, A, {
      kind: "issue",
      idempotencyKey: `issue-consume-${crypto.randomUUID()}`,
      lines: [
        {
          materialId,
          locationId,
          qty: "500",
          unit: "g",
        },
      ],
    })

    // Reverse the receipt of 1 000 g (would leave balance at -500 g -> refused)
    let error: unknown = null
    try {
      await reverseReceipt(testDb.db, A, receipt.id, "Attempt reverse consumed")
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(ValidationError)
    const valErr = error as ValidationError
    expect(valErr.fieldErrors.movementId).toBe("errors.stock.insufficient")

    // Verify purchase received_qty and status are unchanged
    const after = await getPurchase(testDb.db, A, p.id)
    expect(after.status).toBe("received")
    expect(after.items[0]?.receivedQty).toBe("1000.000")
  })

  test("receipt idempotency", async () => {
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
    const item = detail.items[0]
    if (!item) throw new Error("Missing item")

    const idemKey = `idem-${crypto.randomUUID()}`

    // First call
    const res1 = await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: idemKey,
      lines: [
        {
          purchaseItemId: item.id,
          qty: "40",
          unit: "kg",
          locationId,
        },
      ],
    })
    expect(res1.replayed).toBe(false)

    // Second call with same idempotency key
    const res2 = await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: idemKey,
      lines: [
        {
          purchaseItemId: item.id,
          qty: "40",
          unit: "kg",
          locationId,
        },
      ],
    })
    expect(res2.replayed).toBe(true)
    expect(res2.id).toBe(res1.id)

    // Received qty moved only once
    const after = await getPurchase(testDb.db, A, p.id)
    expect(after.items[0]?.receivedQty).toBe("40000.000")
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
    const item = detail.items[0]
    if (!item) throw new Error("Missing item")

    await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: `cancel-refused-${crypto.randomUUID()}`,
      lines: [
        {
          purchaseItemId: item.id,
          qty: "20",
          unit: "kg",
          locationId,
        },
      ],
    })

    await expect(cancelPurchase(testDb.db, A, p.id)).rejects.toThrow(
      PurchaseAlreadyReceivedError
    )
  })

  test("receive now on a draft orders and receives in one go", async () => {
    const { supplierId, materialId, locationId } = await seedPrerequisites(A.tenantId)

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      transportCost: "500", // 500 DZD
      items: [
        {
          materialId,
          qty: "100",
          unit: "kg",
          unitPrice: "50",
        },
      ],
    })

    const initial = await getPurchase(testDb.db, A, p.id)
    expect(initial.status).toBe("draft")

    const itemId = initial.items[0]?.id
    if (!itemId) throw new Error("Missing item id")

    const res = await receivePurchase(testDb.db, A, p.id, {
      receiveNow: true,
      idempotencyKey: `receive-now-${crypto.randomUUID()}`,
      lines: [
        {
          purchaseItemId: itemId,
          qty: "100",
          unit: "kg",
          locationId,
        },
      ],
    })
    expect(res.replayed).toBe(false)

    const after = await getPurchase(testDb.db, A, p.id)
    expect(after.status).toBe("received")
    expect(after.items[0]?.receivedQty).toBe("100000.000")
    // Transport frozen: 50 000 centimes / 100 000 g = 0.500000 centime/g = 500 000 micro
    expect(after.items[0]?.transportCostMicro).toBe("0.500000")
  })

  test("tracked material needs lot code and expiry at receipt", async () => {
    const { supplierId, materialId, locationId } = await seedPrerequisites(A.tenantId, {
      tracksLots: true,
      tracksExpiry: true,
    })

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [
        {
          materialId,
          qty: "100",
          unit: "g",
          unitPrice: "50",
        },
      ],
    })

    await orderPurchase(testDb.db, A, p.id)

    const detail = await getPurchase(testDb.db, A, p.id)
    const itemId = detail.items[0]?.id
    if (!itemId) throw new Error("Missing item id")

    let error: unknown = null
    try {
      await receivePurchase(testDb.db, A, p.id, {
        idempotencyKey: `tracked-missing-${crypto.randomUUID()}`,
        lines: [
          {
            purchaseItemId: itemId,
            qty: "100",
            unit: "g",
            locationId,
            // lotCode and expiryDate omitted
          },
        ],
      })
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(ValidationError)
    const valErr = error as ValidationError
    expect(valErr.fieldErrors["lines.0.lotCode"]).toBe("errors.field.required")
    expect(valErr.fieldErrors["lines.0.expiryDate"]).toBe("errors.stock.expiryRequired")
  })

  test("lots carry the supplier", async () => {
    const { supplierId, materialId, locationId } = await seedPrerequisites(A.tenantId, {
      tracksLots: true,
      tracksExpiry: false,
    })

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [
        {
          materialId,
          qty: "100",
          unit: "g",
          unitPrice: "50",
        },
      ],
    })

    await orderPurchase(testDb.db, A, p.id)

    const detail = await getPurchase(testDb.db, A, p.id)
    const itemId = detail.items[0]?.id
    if (!itemId) throw new Error("Missing item id")

    const receipt = await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: `lot-supplier-${crypto.randomUUID()}`,
      lines: [
        {
          purchaseItemId: itemId,
          qty: "100",
          unit: "g",
          locationId,
          lotCode: "LOT-SUPP-1",
        },
      ],
    })

    const receiptDetail = await getPurchase(testDb.db, A, p.id)
    expect(receiptDetail.receipts.length).toBe(1)
    expect(receiptDetail.receipts[0]?.id).toBe(receipt.id)

    // Inspect created lot
    const lots = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(materialLots)
        .where(eq(materialLots.materialId, materialId))
    )

    const createdLot = lots.find((l) => l.lotCode === "LOT-SUPP-1")
    expect(createdLot).toBeDefined()
    expect(createdLot?.supplierId).toBe(supplierId)
  })

  test("reverse the only receipt returns to ordered", async () => {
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

    const receipt = await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: `rev-only-${crypto.randomUUID()}`,
      lines: [
        {
          purchaseItemId: itemId,
          qty: "100",
          unit: "kg",
          locationId,
        },
      ],
    })

    const afterRec = await getPurchase(testDb.db, A, p.id)
    expect(afterRec.status).toBe("received")
    expect(afterRec.items[0]?.receivedQty).toBe("100000.000")

    // Reverse receipt
    await reverseReceipt(testDb.db, A, receipt.id, "Reverse full receipt")

    const afterRev = await getPurchase(testDb.db, A, p.id)
    expect(afterRev.status).toBe("ordered")
    expect(afterRev.items[0]?.receivedQty).toBe("0.000")
  })

  test("two lines of the same item cannot exceed the remaining quantity", async () => {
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

    let error: unknown = null
    try {
      await receivePurchase(testDb.db, A, p.id, {
        idempotencyKey: `multi-line-over-${crypto.randomUUID()}`,
        lines: [
          {
            purchaseItemId: itemId,
            qty: "60",
            unit: "kg",
            locationId,
          },
          {
            purchaseItemId: itemId,
            qty: "50",
            unit: "kg",
            locationId,
          },
        ],
      })
    } catch (err) {
      error = err
    }

    expect(error).toBeInstanceOf(ValidationError)
    const valErr = error as ValidationError
    expect(valErr.fieldErrors["lines.1.qty"]).toBe("errors.purchase.overReceipt")
    expect(valErr.params?.remaining).toBe("40000.000")

    // Verify nothing was posted: received_qty unchanged, no receipts, no movements
    const after = await getPurchase(testDb.db, A, p.id)
    expect(after.items[0]?.receivedQty).toBe("0.000")
    expect(after.receipts.length).toBe(0)

    const movements = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(stockMovements)
        .where(eq(stockMovements.materialId, materialId))
    )
    expect(movements.length).toBe(0)
  })

  test("receipt lines keep their own lot and movement", async () => {
    const [supplier] = await testDb.asAdmin((admin) =>
      admin
        .insert(suppliers)
        .values({
          tenantId: A.tenantId,
          name: `Supplier-${crypto.randomUUID()}`,
          active: true,
        })
        .returning({ id: suppliers.id })
    )
    if (!supplier) throw new Error("Failed to seed supplier")

    const [mat1] = await testDb.asAdmin((admin) =>
      admin
        .insert(materials)
        .values({
          tenantId: A.tenantId,
          name: `Terre-${crypto.randomUUID()}`,
          category: "soil",
          baseUnit: "g",
          tracksLots: false,
        })
        .returning({ id: materials.id })
    )
    const [mat2] = await testDb.asAdmin((admin) =>
      admin
        .insert(materials)
        .values({
          tenantId: A.tenantId,
          name: `Seeds-${crypto.randomUUID()}`,
          category: "seeds",
          baseUnit: "g",
          tracksLots: true,
        })
        .returning({ id: materials.id })
    )
    const [loc] = await testDb.asAdmin((admin) =>
      admin
        .insert(stockLocations)
        .values({
          tenantId: A.tenantId,
          name: `Hangar-${crypto.randomUUID()}`,
          type: "warehouse",
        })
        .returning({ id: stockLocations.id })
    )
    if (!mat1 || !mat2 || !loc) throw new Error("Failed to seed prerequisites")

    // Repeat 5 times in a loop to defeat lucky ordering
    for (let iter = 1; iter <= 5; iter++) {
      const p = await createPurchase(testDb.db, A, {
        supplierId: supplier.id,
        orderedAt: "2026-05-10",
        items: [
          {
            materialId: mat1.id,
            qty: "100",
            unit: "kg",
            unitPrice: "10",
          },
          {
            materialId: mat2.id,
            qty: "50",
            unit: "kg",
            unitPrice: "20",
          },
        ],
      })

      await orderPurchase(testDb.db, A, p.id)
      const detail = await getPurchase(testDb.db, A, p.id)
      const item1 = detail.items.find((it) => it.materialId === mat1.id)
      const item2 = detail.items.find((it) => it.materialId === mat2.id)
      if (!item1 || !item2) throw new Error("Missing seeded purchase items")

      const receipt = await receivePurchase(testDb.db, A, p.id, {
        idempotencyKey: `receipt-multi-item-${iter}-${crypto.randomUUID()}`,
        lines: [
          {
            purchaseItemId: item1.id,
            qty: "100",
            unit: "kg",
            locationId: loc.id,
          },
          {
            purchaseItemId: item2.id,
            qty: "50",
            unit: "kg",
            locationId: loc.id,
            lotCode: `PIN-${iter}`,
          },
        ],
      })

      const rLines = await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .select()
          .from(purchaseReceiptLines)
          .where(eq(purchaseReceiptLines.receiptId, receipt.id))
      )
      expect(rLines).toHaveLength(2)

      for (const rl of rLines) {
        const expectedMaterialId = rl.purchaseItemId === item1.id ? mat1.id : mat2.id

        // Each purchase_receipt_line's lot belongs to its own item's material
        const [lot] = await runAsTenant(testDb.db, A, null, (tx) =>
          tx.select().from(materialLots).where(eq(materialLots.id, rl.lotId))
        )
        expect(lot).toBeDefined()
        expect(lot?.materialId).toBe(expectedMaterialId)

        // And its movement's material equals the item's material
        const [mv] = await runAsTenant(testDb.db, A, null, (tx) =>
          tx.select().from(stockMovements).where(eq(stockMovements.id, rl.movementId))
        )
        expect(mv).toBeDefined()
        expect(mv?.materialId).toBe(expectedMaterialId)
      }
    }
  })

  test("receipt key reused on another purchase is refused", async () => {
    const { supplierId, materialId, locationId } = await seedPrerequisites(A.tenantId)

    const p1 = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [{ materialId, qty: "50", unit: "g", unitPrice: "10" }],
    })
    await orderPurchase(testDb.db, A, p1.id)
    const detail1 = await getPurchase(testDb.db, A, p1.id)
    const item1Id = detail1.items[0]?.id
    if (!item1Id) throw new Error("Missing item 1 id")

    const p2 = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [{ materialId, qty: "50", unit: "g", unitPrice: "10" }],
    })
    await orderPurchase(testDb.db, A, p2.id)
    const detail2 = await getPurchase(testDb.db, A, p2.id)
    const item2Id = detail2.items[0]?.id
    if (!item2Id) throw new Error("Missing item 2 id")

    const sharedKey = `shared-key-${crypto.randomUUID()}`

    // Receive on p1 succeeds
    await receivePurchase(testDb.db, A, p1.id, {
      idempotencyKey: sharedKey,
      lines: [{ purchaseItemId: item1Id, qty: "50", unit: "g", locationId }],
    })

    // Reusing the same idempotencyKey on p2 must be refused
    await expect(
      receivePurchase(testDb.db, A, p2.id, {
        idempotencyKey: sharedKey,
        lines: [{ purchaseItemId: item2Id, qty: "50", unit: "g", locationId }],
      })
    ).rejects.toThrow(ValidationError)

    try {
      await receivePurchase(testDb.db, A, p2.id, {
        idempotencyKey: sharedKey,
        lines: [{ purchaseItemId: item2Id, qty: "50", unit: "g", locationId }],
      })
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors.idempotencyKey).toBe(
        "errors.purchase.idempotencyMismatch"
      )
    }
  })

  test("a replay after the first commit returns the same receipt id", async () => {
    const { supplierId, materialId, locationId } = await seedPrerequisites(A.tenantId)

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [{ materialId, qty: "50", unit: "g", unitPrice: "10" }],
    })
    await orderPurchase(testDb.db, A, p.id)
    const detail = await getPurchase(testDb.db, A, p.id)
    const itemId = detail.items[0]?.id
    if (!itemId) throw new Error("Missing item id")

    const key = `replay-key-${crypto.randomUUID()}`

    const firstResult = await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: key,
      lines: [{ purchaseItemId: itemId, qty: "50", unit: "g", locationId }],
    })
    expect(firstResult.replayed).toBe(false)

    const secondResult = await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: key,
      lines: [{ purchaseItemId: itemId, qty: "50", unit: "g", locationId }],
    })
    expect(secondResult.replayed).toBe(true)
    expect(secondResult.id).toBe(firstResult.id)
  })

  test("receive-now path (draft + receiveNow) writes the same purchase.order audit entry as orderPurchase", async () => {
    const { supplierId, materialId, locationId } = await seedPrerequisites(A.tenantId)

    const p = await createPurchase(testDb.db, A, {
      supplierId,
      orderedAt: "2026-05-10",
      items: [{ materialId, qty: "50", unit: "g", unitPrice: "10" }],
    })

    const detail = await getPurchase(testDb.db, A, p.id)
    expect(detail.status).toBe("draft")
    const itemId = detail.items[0]?.id
    if (!itemId) throw new Error("Missing item id")

    await receivePurchase(testDb.db, A, p.id, {
      idempotencyKey: `rec-now-${crypto.randomUUID()}`,
      receiveNow: true,
      lines: [{ purchaseItemId: itemId, qty: "50", unit: "g", locationId }],
    })

    // Verify audit log has purchase.order action
    const orderAudit = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(auditLogs)
        .where(and(eq(auditLogs.entityId, p.id), eq(auditLogs.action, "purchase.order")))
    )
    expect(orderAudit).toHaveLength(1)
    expect(orderAudit[0]?.action).toBe("purchase.order")
    expect(orderAudit[0]?.entityType).toBe("purchases")
    expect(orderAudit[0]?.after).toEqual({ id: p.id, status: "ordered" })
  })
})

