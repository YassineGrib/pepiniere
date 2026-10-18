import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { and, eq, sql } from "drizzle-orm"

import { ValidationError } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  nurseryStock,
  nurseryStockMovements,
  salesItems,
  salesOrders,
} from "../schema.ts"
import { PermissionDeniedError } from "../tenant.ts"
import { updatePolicy } from "../settings/policies.ts"
import { postNurseryStock } from "../nursery-stock/posting.ts"
import {
  DeliveryAlreadyDispatchedError,
  DeliveryBadTransitionError,
  DeliveryNotFoundError,
  DeliveryQuarantineLocationError,
} from "./shared.ts"
import {
  addBatchCost,
  scenarioA,
  seedConfirmedOrder,
  seedReadyBatch,
} from "./test-fixtures.ts"
import {
  cancelDelivery,
  createDelivery,
  dispatchDelivery,
  getDelivery,
  getDeliveryPrint,
  listDeliveries,
  markDelivered,
  prepareDelivery,
} from "./deliveries.ts"

describe("deliveries repository", () => {
  let testDb: Awaited<ReturnType<typeof createTestDb>>
  let sA: Awaited<ReturnType<typeof scenarioA>>

  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-12-15T10:00:00Z"))
  })

  afterAll(() => {
    vi.useRealTimers()
  })

  beforeEach(async () => {
    testDb = await createTestDb()
    sA = await scenarioA(testDb)
  })

  afterEach(async () => {
    await testDb.close()
  })

  test("partial dispatch freezes 12,82 and keeps the order open", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 4000,
          unitPrice: 4500n,
          reserve: [
            { locationId: sA.batch.locations["Planche A"] ?? "", qty: 3000 },
            { locationId: sA.batch.locations["Planche B"] ?? "", qty: 1000 },
          ],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")

    const locA = sA.batch.locations["Planche A"] ?? ""
    const locB = sA.batch.locations["Planche B"] ?? ""

    const delivery = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 2500 }],
    })
    expect(delivery.number).toBe("BL-2026-00001")

    const dispatched = await dispatchDelivery(testDb.db, sA.A, delivery.id, {
      dispatchDate: "2026-12-01",
    })
    expect(dispatched.status).toBe("dispatched")
    expect(dispatched.items[0]?.unitCostSnapshot).toBe(1282n)
    expect(dispatched.dispatchedAt).toBeInstanceOf(Date)
    expect(dispatched.dispatchedBy).toBe(sA.A.userId)
    expect(dispatched.dispatchedByName).toBeNull()
    expect(dispatched.preparedByName).toBeNull()

    // Planche A on hand 500, reserved 500; Planche B reserved 1 000
    const [stockA] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, sA.A.tenantId),
            eq(nurseryStock.batchId, sA.batch.batchId),
            eq(nurseryStock.locationId, locA)
          )
        )
    )
    expect(stockA?.onHand).toBe(500)
    expect(stockA?.reserved).toBe(500)

    const [stockB] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, sA.A.tenantId),
            eq(nurseryStock.batchId, sA.batch.batchId),
            eq(nurseryStock.locationId, locB)
          )
        )
    )
    expect(stockB?.reserved).toBe(1000)

    // Order status is partially_delivered
    const [order] = await testDb.asAdmin((admin) =>
      admin.select().from(salesOrders).where(eq(salesOrders.id, orderId))
    )
    expect(order?.status).toBe("partially_delivered")

    // Item dispatched 2 500, reserved 1 500
    const [item] = await testDb.asAdmin((admin) =>
      admin.select().from(salesItems).where(eq(salesItems.id, itemId))
    )
    expect(item?.dispatchedQty).toBe(2500)
    expect(item?.reservedQty).toBe(1500)

    // One sale movement -2 500 ref_type='delivery'
    const movements = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, sA.A.tenantId),
            eq(nurseryStockMovements.refId, delivery.id)
          )
        )
    )
    expect(movements).toHaveLength(1)
    expect(movements[0]?.type).toBe("sale")
    expect(movements[0]?.qty).toBe(-2500)
    expect(movements[0]?.refType).toBe("delivery")
  })

  test("later costs do not change a past snapshot", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 4000,
          unitPrice: 4500n,
          reserve: [
            { locationId: sA.batch.locations["Planche A"] ?? "", qty: 3000 },
            { locationId: sA.batch.locations["Planche B"] ?? "", qty: 1000 },
          ],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""
    const locB = sA.batch.locations["Planche B"] ?? ""

    // First delivery 2 500 @ A
    const d1 = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 2500 }],
    })
    await dispatchDelivery(testDb.db, sA.A, d1.id, { dispatchDate: "2026-12-01" })

    // Add cost in 2026-12 (520,00 DA = 52 000n) -> live cost lifts to 1 292n
    // 6 720 000n / 5 200 healthy = 1 292,31 -> 1 292n
    await addBatchCost(testDb, sA.A, sA.batch.batchId, "2026-12", 52000n)

    // Second delivery: 500 @ A + 1 000 @ B
    const d2 = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-05",
      items: [
        { itemId, locationId: locA, qty: 500 },
        { itemId, locationId: locB, qty: 1000 },
      ],
    })
    const dispatched2 = await dispatchDelivery(testDb.db, sA.A, d2.id, {
      dispatchDate: "2026-12-05",
    })

    // BL-2 freezes 1 292n
    expect(dispatched2.items[0]?.unitCostSnapshot).toBe(1292n)
    expect(dispatched2.items[1]?.unitCostSnapshot).toBe(1292n)

    // BL-1 keeps 1 282n
    const d1Reloaded = await getDelivery(testDb.db, sA.A, d1.id)
    expect(d1Reloaded.items[0]?.unitCostSnapshot).toBe(1282n)

    // Order status is now delivered
    const [order] = await testDb.asAdmin((admin) =>
      admin.select().from(salesOrders).where(eq(salesOrders.id, orderId))
    )
    expect(order?.status).toBe("delivered")

    // Planche A 0/0, Planche B 1 200/0
    const [stockA] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, sA.A.tenantId),
            eq(nurseryStock.batchId, sA.batch.batchId),
            eq(nurseryStock.locationId, locA)
          )
        )
    )
    expect(stockA?.onHand).toBe(0)
    expect(stockA?.reserved).toBe(0)

    const [stockB] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, sA.A.tenantId),
            eq(nurseryStock.batchId, sA.batch.batchId),
            eq(nurseryStock.locationId, locB)
          )
        )
    )
    expect(stockB?.onHand).toBe(1200)
    expect(stockB?.reserved).toBe(0)
  })

  test("dispatch from an unreserved bed moves the reservation", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 4000,
          unitPrice: 4500n,
          reserve: [
            { locationId: sA.batch.locations["Planche A"] ?? "", qty: 3000 },
            { locationId: sA.batch.locations["Planche B"] ?? "", qty: 1000 },
          ],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""
    const locB = sA.batch.locations["Planche B"] ?? ""

    // Pick 2 000 @ Planche B (which had only 1 000 reserved)
    const delivery = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locB, qty: 2000 }],
    })
    await dispatchDelivery(testDb.db, sA.A, delivery.id, {})

    // B on hand 200 (2 200 - 2 000), reserved 0
    const [stockB] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, sA.A.tenantId),
            eq(nurseryStock.batchId, sA.batch.batchId),
            eq(nurseryStock.locationId, locB)
          )
        )
    )
    expect(stockB?.onHand).toBe(200)
    expect(stockB?.reserved).toBe(0)

    // A reserved 2 000
    const [stockA] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, sA.A.tenantId),
            eq(nurseryStock.batchId, sA.batch.batchId),
            eq(nurseryStock.locationId, locA)
          )
        )
    )
    expect(stockA?.onHand).toBe(3000)
    expect(stockA?.reserved).toBe(2000)

    // Batch available still 1 200 (A: 3000 - 2000 = 1000, B: 200 - 0 = 200)
    const avail = (stockA?.onHand ?? 0) - (stockA?.reserved ?? 0) + ((stockB?.onHand ?? 0) - (stockB?.reserved ?? 0))
    expect(avail).toBe(1200)
  })

  test("cannot deliver more than the remaining", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 4000,
          unitPrice: 4500n,
          reserve: [
            { locationId: sA.batch.locations["Planche A"] ?? "", qty: 3000 },
            { locationId: sA.batch.locations["Planche B"] ?? "", qty: 1000 },
          ],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""
    const locB = sA.batch.locations["Planche B"] ?? ""

    // First delivery 3 000
    await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 3000 }],
    })

    // Second delivery 1 500 -> exceeds remaining 1 000
    await expect(
      createDelivery(testDb.db, sA.A, {
        orderId,
        deliveryDate: "2026-12-02",
        items: [{ itemId, locationId: locB, qty: 1500 }],
      })
    ).rejects.toMatchObject({
      fieldErrors: { "items.0.qty": "errors.delivery.exceedsRemaining" },
      params: { remaining: 1000 },
    })
  })

  test("cannot pick more than the bed holds", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 4000,
          unitPrice: 4500n,
          reserve: [
            { locationId: sA.batch.locations["Planche A"] ?? "", qty: 3000 },
            { locationId: sA.batch.locations["Planche B"] ?? "", qty: 1000 },
          ],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locB = sA.batch.locations["Planche B"] ?? ""

    // Try picking 2 300 @ Planche B (which holds 2 200)
    const del = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locB, qty: 2300 }],
    })

    await expect(
      dispatchDelivery(testDb.db, sA.A, del.id, {})
    ).rejects.toMatchObject({
      fieldErrors: { "items.0.qty": "errors.delivery.insufficient" },
      params: { available: 2200 },
    })
  })

  test("other orders' reservations are protected", async () => {
    const { orderId: order1, itemIds: itemIds1 } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 4000,
          unitPrice: 4500n,
          reserve: [
            { locationId: sA.batch.locations["Planche A"] ?? "", qty: 3000 },
            { locationId: sA.batch.locations["Planche B"] ?? "", qty: 1000 },
          ],
        },
      ],
    })

    // Second order 1 200 confirmed (reserves remaining 1 200 at B)
    await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 1200,
          unitPrice: 4500n,
          reserve: [
            { locationId: sA.batch.locations["Planche B"] ?? "", qty: 1200 },
          ],
        },
      ],
    })

    const itemId1 = itemIds1[0]
    if (!itemId1) throw new Error("No itemId1")
    const locB = sA.batch.locations["Planche B"] ?? ""

    // First order tries to pick 2 200 @ B.
    // At B: on_hand 2 200, reserved 2 200 (1 000 own, 1 200 other order).
    // Pickable = 2 200 - (2 200 - 1 000) = 1 000.
    const del = await createDelivery(testDb.db, sA.A, {
      orderId: order1,
      deliveryDate: "2026-12-01",
      items: [{ itemId: itemId1, locationId: locB, qty: 2200 }],
    })

    await expect(
      dispatchDelivery(testDb.db, sA.A, del.id, {})
    ).rejects.toMatchObject({
      fieldErrors: { "items.0.qty": "errors.delivery.insufficient" },
      params: { available: 1000 },
    })
  })

  test("manual order dispatches from free stock", async () => {
    // Policy manual: order confirmed with 0 reservations
    await updatePolicy(testDb.db, sA.A, "sales.reserve_on", "manual")

    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 1000,
          unitPrice: 4500n,
          reserve: [], // unreserved
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locB = sA.batch.locations["Planche B"] ?? ""

    // Pick 1 000 @ Planche B (where on_hand = 2 200, reserved = 0)
    const del = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locB, qty: 1000 }],
    })

    const dispatched = await dispatchDelivery(testDb.db, sA.A, del.id, {})
    expect(dispatched.status).toBe("dispatched")

    // On hand at B is now 1 200, reserved 0
    const [stockB] = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, sA.A.tenantId),
            eq(nurseryStock.batchId, sA.batch.batchId),
            eq(nurseryStock.locationId, locB)
          )
        )
    )
    expect(stockB?.onHand).toBe(1200)
    expect(stockB?.reserved).toBe(0)
  })

  test("quarantine bed cannot be picked", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 100,
          unitPrice: 4500n,
          reserve: [],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locQuarantine = sA.batch.locations["Quarantaine"] ?? ""

    await expect(
      createDelivery(testDb.db, sA.A, {
        orderId,
        deliveryDate: "2026-12-01",
        items: [{ itemId, locationId: locQuarantine, qty: 50 }],
      })
    ).rejects.toBeInstanceOf(DeliveryQuarantineLocationError)
  })

  test("dispatch without unit cost refused", async () => {
    // Seed a batch without quality check -> getBatchUnitCost returns null
    const batchNoCost = await seedReadyBatch(testDb, sA.A, {
      number: "NUR-2026-NOCOST",
      cells: [{ locationName: "Planche C", onHand: 1000 }],
      withoutQualityCheck: true,
    })

    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: batchNoCost.batchId,
          qty: 500,
          unitPrice: 4500n,
          reserve: [{ locationId: batchNoCost.locations["Planche C"] ?? "", qty: 500 }],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locC = batchNoCost.locations["Planche C"] ?? ""

    const del = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locC, qty: 500 }],
    })

    await expect(
      dispatchDelivery(testDb.db, sA.A, del.id, {})
    ).rejects.toMatchObject({
      fieldErrors: { form: "errors.delivery.noUnitCost" },
      params: { batch: "NUR-2026-NOCOST" },
    })

    // Nothing written: delivery remains draft
    const reloaded = await getDelivery(testDb.db, sA.A, del.id)
    expect(reloaded.status).toBe("draft")
  })

  test("dispatching twice posts once", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 1000,
          unitPrice: 4500n,
          reserve: [{ locationId: sA.batch.locations["Planche A"] ?? "", qty: 1000 }],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""

    const del = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 1000 }],
    })

    await dispatchDelivery(testDb.db, sA.A, del.id, {})

    await expect(
      dispatchDelivery(testDb.db, sA.A, del.id, {})
    ).rejects.toBeInstanceOf(DeliveryAlreadyDispatchedError)

    // Only one group of movements
    const movements = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, sA.A.tenantId),
            eq(nurseryStockMovements.refId, del.id)
          )
        )
    )
    expect(movements).toHaveLength(1)
  })

  test("dispatch date cannot precede the order date", async () => {
    const locA = sA.batch.locations["Planche A"] ?? ""
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 100,
          unitPrice: 4500n,
          reserve: [{ locationId: locA, qty: 100 }],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")

    const del = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 100 }],
    })

    for (const dispatchDate of ["2026-10-17", "not-a-date", "2026-12-16"]) {
      try {
        await dispatchDelivery(testDb.db, sA.A, del.id, { dispatchDate })
        expect.unreachable("should have thrown")
      } catch (err) {
        expect(err).toBeInstanceOf(ValidationError)
        expect((err as ValidationError).fieldErrors.dispatchDate).toBe("errors.field.range")
      }
    }

    const dispatched = await dispatchDelivery(testDb.db, sA.A, del.id, {
      dispatchDate: "2026-10-18",
    })
    expect(dispatched.status).toBe("dispatched")
  })

  test("dispatch, loss and transfer racing never go negative", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 4000,
          unitPrice: 4500n,
          reserve: [
            { locationId: sA.batch.locations["Planche A"] ?? "", qty: 3000 },
            { locationId: sA.batch.locations["Planche B"] ?? "", qty: 1000 },
          ],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""
    const locB = sA.batch.locations["Planche B"] ?? ""

    const del = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 2500 }],
    })

    // Race: dispatch 2 500 @ A, loss 600 @ A, transfer 400 A -> B
    // Total attempted deductions from Planche A: 2 500 + 600 + 400 = 3 500 on 3 000 on hand.
    // Exactly one or two should succeed, but stock must never go negative.
    await Promise.allSettled([
      dispatchDelivery(testDb.db, sA.A, del.id, {}),
      postNurseryStock(testDb.db, sA.A, {
        kind: "loss",
        idempotencyKey: "race-loss-1",
        batchId: sA.batch.batchId,
        locationId: locA,
        qty: 600,
        reason: "drought",
      }),
      postNurseryStock(testDb.db, sA.A, {
        kind: "transfer",
        idempotencyKey: "race-transfer-1",
        batchId: sA.batch.batchId,
        locationId: locA,
        toLocationId: locB,
        qty: 400,
      }),
    ])

    // Verify invariants: on every cell 0 <= reserved <= on_hand and on_hand = sum(movements)
    const cells = await testDb.asAdmin((admin) =>
      admin
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, sA.A.tenantId),
            eq(nurseryStock.batchId, sA.batch.batchId)
          )
        )
    )

    for (const cell of cells) {
      expect(cell.reserved).toBeGreaterThanOrEqual(0)
      expect(cell.onHand).toBeGreaterThanOrEqual(cell.reserved)

      const [sumRow] = await testDb.asAdmin((admin) =>
        admin
          .select({ sum: sql<number>`coalesce(sum(${nurseryStockMovements.qty}), 0)::int` })
          .from(nurseryStockMovements)
          .where(
            and(
              eq(nurseryStockMovements.tenantId, sA.A.tenantId),
              eq(nurseryStockMovements.batchId, sA.batch.batchId),
              eq(nurseryStockMovements.locationId, cell.locationId)
            )
          )
      )
      expect(cell.onHand).toBe(sumRow?.sum)
    }
  })

  test("cancel only before dispatch", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 1000,
          unitPrice: 4500n,
          reserve: [{ locationId: sA.batch.locations["Planche A"] ?? "", qty: 1000 }],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""

    const del = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 500 }],
    })

    // Prepare delivery -> status prepared
    const prepared = await prepareDelivery(testDb.db, sA.A, del.id)
    expect(prepared.status).toBe("prepared")

    // Cancel prepared delivery -> cancelled ok
    const cancelled = await cancelDelivery(testDb.db, sA.A, del.id, {
      reason: "Camion en panne",
    })
    expect(cancelled.status).toBe("cancelled")
    expect(cancelled.cancelReason).toBe("Camion en panne")

    // Another delivery dispatched
    const del2 = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-02",
      items: [{ itemId, locationId: locA, qty: 500 }],
    })
    await dispatchDelivery(testDb.db, sA.A, del2.id, {})

    // Dispatched cannot be cancelled
    await expect(
      cancelDelivery(testDb.db, sA.A, del2.id, { reason: "Erreur" })
    ).rejects.toBeInstanceOf(DeliveryBadTransitionError)
  })

  test("dispatch needs delivery.approve", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 1000,
          unitPrice: 4500n,
          reserve: [{ locationId: sA.batch.locations["Planche A"] ?? "", qty: 1000 }],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""

    // Clerk creates and prepares delivery ok
    const del = await createDelivery(testDb.db, sA.clerk, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 500 }],
    })
    await prepareDelivery(testDb.db, sA.clerk, del.id)

    // Clerk tries to dispatch -> PermissionDeniedError delivery.approve
    await expect(
      dispatchDelivery(testDb.db, sA.clerk, del.id, {})
    ).rejects.toBeInstanceOf(PermissionDeniedError)
  })

  test("cost snapshot hidden without cost permission", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 1000,
          unitPrice: 4500n,
          reserve: [{ locationId: sA.batch.locations["Planche A"] ?? "", qty: 1000 }],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""

    const del = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 500 }],
    })
    await dispatchDelivery(testDb.db, sA.A, del.id, {})

    // Sales role: unitCostSnapshot absent
    const forSales = await getDelivery(testDb.db, sA.sales, del.id)
    expect("unitCostSnapshot" in (forSales.items[0] ?? {})).toBe(false)

    // Owner: unitCostSnapshot is 1 282n
    const forOwner = await getDelivery(testDb.db, sA.A, del.id)
    expect(forOwner.items[0]?.unitCostSnapshot).toBe(1282n)
  })

  test("mark delivered keeps the stock", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 1000,
          unitPrice: 4500n,
          reserve: [{ locationId: sA.batch.locations["Planche A"] ?? "", qty: 1000 }],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""

    const del = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 500 }],
    })
    await dispatchDelivery(testDb.db, sA.A, del.id, {})

    const mvsBefore = await testDb.asAdmin((admin) =>
      admin.select().from(nurseryStockMovements).where(eq(nurseryStockMovements.refId, del.id))
    )

    const delivered = await markDelivered(testDb.db, sA.A, del.id, {
      receivedByName: "M. Benali",
    })
    expect(delivered.status).toBe("delivered")
    expect(delivered.receivedByName).toBe("M. Benali")
    expect(delivered.receivedAt).toBeInstanceOf(Date)

    const mvsAfter = await testDb.asAdmin((admin) =>
      admin.select().from(nurseryStockMovements).where(eq(nurseryStockMovements.refId, del.id))
    )
    expect(mvsAfter).toHaveLength(mvsBefore.length)
  })

  test("numbers follow the delivery format", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 2000,
          unitPrice: 4500n,
          reserve: [{ locationId: sA.batch.locations["Planche A"] ?? "", qty: 2000 }],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""

    const d1 = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 500 }],
    })
    expect(d1.number).toBe("BL-2026-00001")

    const d2 = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-02",
      items: [{ itemId, locationId: locA, qty: 500 }],
    })
    expect(d2.number).toBe("BL-2026-00002")
  })

  test("same request id returns the same delivery", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 1000,
          unitPrice: 4500n,
          reserve: [{ locationId: sA.batch.locations["Planche A"] ?? "", qty: 1000 }],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""
    const reqId = crypto.randomUUID()

    const d1 = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      requestId: reqId,
      items: [{ itemId, locationId: locA, qty: 500 }],
    })

    const d2 = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      requestId: reqId,
      items: [{ itemId, locationId: locA, qty: 500 }],
    })

    expect(d1.id).toBe(d2.id)
  })

  test("tenant B cannot see tenant A deliveries", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 1000,
          unitPrice: 4500n,
          reserve: [{ locationId: sA.batch.locations["Planche A"] ?? "", qty: 1000 }],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""

    const del = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 500 }],
    })

    await expect(
      getDelivery(testDb.db, sA.B, del.id)
    ).rejects.toBeInstanceOf(DeliveryNotFoundError)
  })

  test("lists deliveries and filters by status", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 1000,
          unitPrice: 4500n,
          reserve: [{ locationId: sA.batch.locations["Planche A"] ?? "", qty: 1000 }],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""

    const del = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 500 }],
    })

    const list = await listDeliveries(testDb.db, sA.A, { status: "draft" })
    expect(list.some((d) => d.id === del.id)).toBe(true)

    const listDispatched = await listDeliveries(testDb.db, sA.A, { status: "dispatched" })
    expect(listDispatched.some((d) => d.id === del.id)).toBe(false)
  })

  test("prints delivery note without prices", async () => {
    const { orderId, itemIds } = await seedConfirmedOrder(testDb, sA.A, {
      customerId: sA.customer.id,
      lines: [
        {
          batchId: sA.batch.batchId,
          qty: 1000,
          unitPrice: 4500n,
          reserve: [{ locationId: sA.batch.locations["Planche A"] ?? "", qty: 1000 }],
        },
      ],
    })
    const itemId = itemIds[0]
    if (!itemId) throw new Error("No itemId")
    const locA = sA.batch.locations["Planche A"] ?? ""

    const del = await createDelivery(testDb.db, sA.A, {
      orderId,
      deliveryDate: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 500 }],
    })
    await dispatchDelivery(testDb.db, sA.A, del.id, {})

    const printDoc = await getDeliveryPrint(testDb.db, sA.A, del.id)
    expect(printDoc.tenantName).toBe("Pépinière A")
    expect(printDoc.items[0]?.unitPrice).toBe(0n)
    expect("unitCostSnapshot" in (printDoc.items[0] ?? {})).toBe(false)
  })
})
