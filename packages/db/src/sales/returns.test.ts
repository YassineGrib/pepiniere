import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { and, eq } from "drizzle-orm"

import { ValidationError } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  deliveries,
  deliveryItems,
  nurseryStock,
  nurseryStockMovements,
  productionBatches,
  salesItems,
  salesReturns,
  tenantPolicies,
} from "../schema.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import {
  createReturn,
  getReturn,
  listReturns,
  releaseReturnItem,
} from "./returns.ts"
import {
  DeliveryAlreadyReleasedError,
  DeliveryNotDispatchedError,
  DeliveryNotFoundError,
  DeliveryQuarantineRequiredError,
  loadCustomerBalances,
  SalesBatchNotReadyError,
} from "./shared.ts"
import {
  scenarioA,
  seedConfirmedOrder,
  seedReadyBatch,
  seedDispatchedDelivery,
  seedIssuedInvoice,
  seedPayment,
  type ScenarioAContext,
} from "./test-fixtures.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let actors: ScenarioAContext
let A: TenantContext
let B: TenantContext
let sales: TenantContext
let clerk: TenantContext
let agronomist: TenantContext

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"))
})

afterAll(() => {
  vi.useRealTimers()
})

beforeEach(async () => {
  testDb = await createTestDb()
  const base = await scenarioA(testDb)
  actors = base
  A = base.A
  B = base.B
  sales = base.sales
  clerk = base.clerk
  agronomist = base.agronomist
})

afterEach(async () => {
  await testDb.close()
})

async function setReturnsPolicy(policy: "stock" | "quality_review") {
  await testDb.asAdmin((admin) =>
    admin
      .insert(tenantPolicies)
      .values({
        tenantId: A.tenantId,
        key: "sales.returns_go_to",
        value: policy,
      })
      .onConflictDoUpdate({
        target: [tenantPolicies.tenantId, tenantPolicies.key],
        set: { value: policy },
      })
  )
}

async function setupDeliveryAndInvoice() {
  const locA = actors.batch.locations["Planche A"]
  const locB = actors.batch.locations["Planche B"]
  const locQ = actors.batch.locations["Quarantaine"]
  if (!locA || !locB || !locQ) throw new Error("locations not found")

  const { orderId, itemIds } = await seedConfirmedOrder(testDb, A, {
    customerId: actors.customer.id,
    number: "CMD-2026-00001",
    lines: [
      {
        batchId: actors.batch.batchId,
        qty: 4000,
        unitPrice: 4500n,
        reserve: [
          { locationId: locA, qty: 3000 },
          { locationId: locB, qty: 1000 },
        ],
      },
    ],
  })

  const salesItemId = itemIds[0]
  if (!salesItemId) throw new Error("sales item not found")

  const { deliveryId, deliveryItemIds } = await seedDispatchedDelivery(testDb, A, {
    orderId,
    number: "BL-2026-00001",
    date: "2026-12-01",
    items: [
      {
        itemId: salesItemId,
        locationId: locA,
        qty: 2500,
        unitCost: 1282n,
      },
    ],
  })

  const deliveryItemId = deliveryItemIds[0]
  if (!deliveryItemId) throw new Error("delivery item not found")

  const invoiceId = await seedIssuedInvoice(testDb, A, {
    deliveryId,
    number: "FAC-2026-00001",
    paymentTerms: "cash",
    invoiceDate: "2026-12-01",
    totals: {
      subtotal: 11250000n,
      tvaAmount: 0n,
      stampAmount: 112500n,
      total: 11362500n,
    },
  })

  await seedPayment(testDb, A, {
    customerId: actors.customer.id,
    amount: 6000000n,
    allocations: [{ invoiceId, amount: 6000000n }],
  })

  return {
    orderId,
    salesItemId,
    deliveryId,
    deliveryItemId,
    invoiceId,
    locA,
    locB,
    locQ,
  }
}

describe("DB — sales returns", () => {
  test("return to stock credits the customer", async () => {
    await setReturnsPolicy("stock")
    const { deliveryId, deliveryItemId, salesItemId, locA } = await setupDeliveryAndInvoice()

    // Owner: the snapshot field is only present with cost permission
    const ret = await createReturn(testDb.db, A, {
      deliveryId,
      returnDate: "2026-12-02",
      reason: "Plants excédentaires retournés en bon état",
      items: [
        {
          deliveryItemId,
          qty: 100,
          locationId: locA,
        },
      ],
    })

    expect(ret.creditAmount).toBe(450000n)
    expect(ret.routing).toBe("stock")
    expect(ret.items).toHaveLength(1)
    expect(ret.items[0]?.qty).toBe(100)
    expect(ret.items[0]?.unitPrice).toBe(4500n)
    expect(ret.items[0]?.unitCostSnapshot).toBe(1282n)

    const [stockA] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, actors.batch.batchId),
            eq(nurseryStock.locationId, locA)
          )
        )
    )
    expect(stockA?.onHand).toBe(600)

    const movements = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, A.tenantId),
            eq(nurseryStockMovements.refType, "sales_return"),
            eq(nurseryStockMovements.refId, ret.id)
          )
        )
    )
    expect(movements).toHaveLength(1)
    expect(movements[0]?.type).toBe("return")
    expect(movements[0]?.qty).toBe(100)

    const [delItem] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(deliveryItems).where(eq(deliveryItems.id, deliveryItemId))
    )
    expect(delItem?.returnedQty).toBe(100)

    const [sItem] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(salesItems).where(eq(salesItems.id, salesItemId))
    )
    expect(sItem?.returnedQty).toBe(100)

    const balMap = await runAsTenant(testDb.db, A, null, (tx) =>
      loadCustomerBalances(tx, A, [actors.customer.id])
    )
    const custBal = balMap.get(actors.customer.id)
    expect(custBal?.invoiced).toBe(11362500n)
    expect(custBal?.netPaid).toBe(6000000n)
    expect(custBal?.credits).toBe(450000n)
    expect(custBal?.balance).toBe(4912500n)
  })

  test("return cannot exceed what was dispatched", async () => {
    await setReturnsPolicy("stock")
    const { deliveryId, deliveryItemId, locA } = await setupDeliveryAndInvoice()

    await createReturn(testDb.db, sales, {
      deliveryId,
      returnDate: "2026-12-02",
      reason: "Premier retour 100",
      items: [{ deliveryItemId, qty: 100, locationId: locA }],
    })

    try {
      await createReturn(testDb.db, sales, {
        deliveryId,
        returnDate: "2026-12-03",
        reason: "Deuxième retour trop grand",
        items: [{ deliveryItemId, qty: 2401, locationId: locA }],
      })
      expect.unreachable("should have thrown")
    } catch (err) {
      const valErr = err as ValidationError
      expect(valErr.fieldErrors["items.0.qty"]).toBe("errors.delivery.returnExceeds")
      expect(valErr.params?.max).toBe(2400)
    }
  })

  test("credit cannot exceed the returned value", async () => {
    await setReturnsPolicy("stock")
    const { deliveryId, deliveryItemId, locA } = await setupDeliveryAndInvoice()

    try {
      await createReturn(testDb.db, sales, {
        deliveryId,
        returnDate: "2026-12-02",
        reason: "Crédit demandé excessif",
        creditAmount: "4 500,01",
        items: [{ deliveryItemId, qty: 100, locationId: locA }],
      })
      expect.unreachable("should have thrown")
    } catch (err) {
      const valErr = err as ValidationError
      expect(valErr.fieldErrors.creditAmount).toBe("errors.delivery.creditExceeds")
      expect(valErr.params?.max).toBe(450000)
    }

    const retZero = await createReturn(testDb.db, sales, {
      deliveryId,
      returnDate: "2026-12-02",
      reason: "Sans compensation",
      creditAmount: 0n,
      items: [{ deliveryItemId, qty: 100, locationId: locA }],
    })
    expect(retZero.creditAmount).toBe(0n)
  })

  test("quality review return goes to quarantine", async () => {
    await setReturnsPolicy("quality_review")
    const { deliveryId, deliveryItemId, locA, locQ } = await setupDeliveryAndInvoice()

    await expect(
      createReturn(testDb.db, sales, {
        deliveryId,
        returnDate: "2026-12-02",
        reason: "Retour pour revue qualité",
        items: [{ deliveryItemId, qty: 100, locationId: locA }],
      })
    ).rejects.toThrow(DeliveryQuarantineRequiredError)

    const ret = await createReturn(testDb.db, sales, {
      deliveryId,
      returnDate: "2026-12-02",
      reason: "Retour pour revue qualité vers quarantaine",
      items: [{ deliveryItemId, qty: 100, locationId: locQ }],
    })
    expect(ret.routing).toBe("quality_review")

    const [stockQ] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, actors.batch.batchId),
            eq(nurseryStock.locationId, locQ)
          )
        )
    )
    expect(stockQ?.onHand).toBe(100)
    expect(stockQ?.reserved).toBe(0)
  })

  test("releasing a quarantine return", async () => {
    await setReturnsPolicy("quality_review")
    const { deliveryId, deliveryItemId, locA, locQ } = await setupDeliveryAndInvoice()

    const ret = await createReturn(testDb.db, sales, {
      deliveryId,
      returnDate: "2026-12-02",
      reason: "Planches suspectes à inspecter",
      items: [{ deliveryItemId, qty: 100, locationId: locQ }],
    })

    const returnItemId = ret.items[0]?.id
    if (!returnItemId) throw new Error("return item id not found")

    await expect(
      releaseReturnItem(testDb.db, clerk, {
        returnItemId,
        healthyQty: 80,
        toLocationId: locA,
        lossCause: "damage",
      })
    ).rejects.toThrow(PermissionDeniedError)

    await expect(
      releaseReturnItem(testDb.db, agronomist, {
        returnItemId,
        healthyQty: 101,
        toLocationId: locA,
        lossCause: "damage",
      })
    ).rejects.toThrow(ValidationError)

    const released = await releaseReturnItem(testDb.db, agronomist, {
      returnItemId,
      healthyQty: 80,
      toLocationId: locA,
      lossCause: "damage",
    })

    expect(released.items[0]?.releasedQty).toBe(100)

    const [stockQ] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, actors.batch.batchId),
            eq(nurseryStock.locationId, locQ)
          )
        )
    )
    expect(stockQ?.onHand).toBe(0)

    const [stockA] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(nurseryStock)
        .where(
          and(
            eq(nurseryStock.tenantId, A.tenantId),
            eq(nurseryStock.batchId, actors.batch.batchId),
            eq(nurseryStock.locationId, locA)
          )
        )
    )
    expect(stockA?.onHand).toBe(580)

    const movements = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, A.tenantId),
            eq(nurseryStockMovements.refType, "sales_return")
          )
        )
    )
    const types = movements.map((m) => m.type)
    expect(types).toContain("transfer_out")
    expect(types).toContain("transfer_in")
    expect(types).toContain("loss")

    const lossMove = movements.find((m) => m.type === "loss")
    expect(lossMove?.qty).toBe(-20)
    expect(lossMove?.reason).toBe("return:damage")

    await expect(
      releaseReturnItem(testDb.db, agronomist, {
        returnItemId,
        healthyQty: 80,
        toLocationId: locA,
        lossCause: "damage",
      })
    ).rejects.toThrow(DeliveryAlreadyReleasedError)
  })

  test("return on a closed batch is a discard", async () => {
    const { deliveryId, deliveryItemId } = await setupDeliveryAndInvoice()

    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "closed" })
        .where(eq(productionBatches.id, actors.batch.batchId))
    )

    const ret = await createReturn(testDb.db, sales, {
      deliveryId,
      returnDate: "2026-12-02",
      reason: "Retour sur lot archivé",
      items: [{ deliveryItemId, qty: 100, locationId: null }],
    })

    expect(ret.routing).toBe("discard")
    expect(ret.creditAmount).toBe(450000n)
    expect(ret.items[0]?.locationId).toBeNull()

    const movements = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, A.tenantId),
            eq(nurseryStockMovements.refId, ret.id)
          )
        )
    )
    expect(movements).toHaveLength(0)
  })

  test("undispatched delivery cannot take a return", async () => {
    const locA = actors.batch.locations["Planche A"]
    if (!locA) throw new Error("location A not found")

    const { orderId, itemIds } = await seedConfirmedOrder(testDb, A, {
      customerId: actors.customer.id,
      number: "CMD-2026-00002",
      lines: [{ batchId: actors.batch.batchId, qty: 1000, unitPrice: 4500n }],
    })

    const itemId = itemIds[0]
    if (!itemId) throw new Error("item id not found")

    const [draftDel] = await testDb.asAdmin((admin) =>
      admin
        .insert(deliveries)
        .values({
          tenantId: A.tenantId,
          number: "BL-2026-00099",
          orderId,
          deliveryDate: "2026-12-01",
          status: "draft",
        })
        .returning({ id: deliveries.id })
    )
    if (!draftDel) throw new Error("draft delivery insert failed")

    const [draftItem] = await testDb.asAdmin((admin) =>
      admin
        .insert(deliveryItems)
        .values({
          tenantId: A.tenantId,
          deliveryId: draftDel.id,
          itemId,
          batchId: actors.batch.batchId,
          locationId: locA,
          qty: 500,
        })
        .returning({ id: deliveryItems.id })
    )
    if (!draftItem) throw new Error("draft item insert failed")

    await expect(
      createReturn(testDb.db, sales, {
        deliveryId: draftDel.id,
        returnDate: "2026-12-02",
        reason: "Test retour non expédié",
        items: [{ deliveryItemId: draftItem.id, qty: 50, locationId: locA }],
      })
    ).rejects.toThrow(DeliveryNotDispatchedError)
  })

  test("same request id records one return", async () => {
    await setReturnsPolicy("stock")
    const { deliveryId, deliveryItemId, locA } = await setupDeliveryAndInvoice()
    const requestId = crypto.randomUUID()

    const ret1 = await createReturn(testDb.db, sales, {
      deliveryId,
      returnDate: "2026-12-02",
      reason: "Retour idempotent",
      requestId,
      items: [{ deliveryItemId, qty: 100, locationId: locA }],
    })

    const ret2 = await createReturn(testDb.db, sales, {
      deliveryId,
      returnDate: "2026-12-02",
      reason: "Retour idempotent",
      requestId,
      items: [{ deliveryItemId, qty: 100, locationId: locA }],
    })

    expect(ret1.id).toBe(ret2.id)

    const allReturns = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(salesReturns).where(eq(salesReturns.tenantId, A.tenantId))
    )
    expect(allReturns).toHaveLength(1)
  })

  test("return needs delivery.approve", async () => {
    await setReturnsPolicy("stock")
    const { deliveryId, deliveryItemId, locA } = await setupDeliveryAndInvoice()

    await expect(
      createReturn(testDb.db, clerk, {
        deliveryId,
        returnDate: "2026-12-02",
        reason: "Tentative commis",
        items: [{ deliveryItemId, qty: 100, locationId: locA }],
      })
    ).rejects.toThrow(PermissionDeniedError)

    const ret = await createReturn(testDb.db, sales, {
      deliveryId,
      returnDate: "2026-12-02",
      reason: "Gestionnaire de stock ok",
      items: [{ deliveryItemId, qty: 100, locationId: locA }],
    })
    expect(ret.id).toBeDefined()
  })

  test("tenant B cannot see tenant A returns", async () => {
    await setReturnsPolicy("stock")
    const { deliveryId, deliveryItemId, locA } = await setupDeliveryAndInvoice()

    const ret = await createReturn(testDb.db, sales, {
      deliveryId,
      returnDate: "2026-12-02",
      reason: "Retour loc A",
      items: [{ deliveryItemId, qty: 100, locationId: locA }],
    })

    await expect(getReturn(testDb.db, B, ret.id)).rejects.toThrow(DeliveryNotFoundError)
  })
  test("a return cannot list the same delivery line twice", async () => {
    await setReturnsPolicy("stock")
    const { deliveryId, deliveryItemId, salesItemId, locA } = await setupDeliveryAndInvoice()

    try {
      await createReturn(testDb.db, sales, {
        deliveryId,
        returnDate: "2026-12-02",
        reason: "Ligne en double",
        items: [
          { deliveryItemId, qty: 2000, locationId: locA },
          { deliveryItemId, qty: 2000, locationId: locA },
        ],
      })
      expect.unreachable("should have thrown")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors["items.1.deliveryItemId"]).toBe(
        "errors.field.duplicate"
      )
    }

    const [delItem] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(deliveryItems).where(eq(deliveryItems.id, deliveryItemId))
    )
    expect(delItem?.returnedQty).toBe(0)
    const [sItem] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(salesItems).where(eq(salesItems.id, salesItemId))
    )
    expect(sItem?.returnedQty).toBe(0)
  })

  test("returning from two beds adds up on the order line", async () => {
    await setReturnsPolicy("stock")
    const locA = actors.batch.locations["Planche A"]
    const locB = actors.batch.locations["Planche B"]
    if (!locA || !locB) throw new Error("locations not found")

    const { orderId, itemIds } = await seedConfirmedOrder(testDb, A, {
      customerId: actors.customer.id,
      number: "CMD-2026-00003",
      lines: [
        {
          batchId: actors.batch.batchId,
          qty: 3000,
          unitPrice: 4500n,
          reserve: [
            { locationId: locA, qty: 2000 },
            { locationId: locB, qty: 1000 },
          ],
        },
      ],
    })
    const salesItemId = itemIds[0]
    if (!salesItemId) throw new Error("sales item not found")

    const { deliveryId, deliveryItemIds } = await seedDispatchedDelivery(testDb, A, {
      orderId,
      number: "BL-2026-00003",
      date: "2026-12-01",
      items: [
        { itemId: salesItemId, locationId: locA, qty: 2000, unitCost: 1282n },
        { itemId: salesItemId, locationId: locB, qty: 1000, unitCost: 1282n },
      ],
    })
    const [itemA, itemB] = deliveryItemIds
    if (!itemA || !itemB) throw new Error("delivery items not found")

    await createReturn(testDb.db, sales, {
      deliveryId,
      returnDate: "2026-12-02",
      reason: "Retour depuis deux planches",
      items: [
        { deliveryItemId: itemA, qty: 100, locationId: locA },
        { deliveryItemId: itemB, qty: 50, locationId: locB },
      ],
    })

    const [sItem] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx.select().from(salesItems).where(eq(salesItems.id, salesItemId))
    )
    expect(sItem?.returnedQty).toBe(150)
  })

  test("a return never posts stock into a closed batch", async () => {
    await setReturnsPolicy("stock")
    const locA = actors.batch.locations["Planche A"]
    if (!locA) throw new Error("location A not found")

    const batch2 = await seedReadyBatch(testDb, A, {
      number: "NUR-2026-00013",
      speciesName: "Pin d'Alep",
      cells: [{ locationName: "Planche C", onHand: 1000 }],
    })
    const locC = batch2.locations["Planche C"]
    if (!locC) throw new Error("location C not found")

    const { orderId, itemIds } = await seedConfirmedOrder(testDb, A, {
      customerId: actors.customer.id,
      number: "CMD-2026-00004",
      lines: [
        {
          batchId: actors.batch.batchId,
          qty: 500,
          unitPrice: 4500n,
          reserve: [{ locationId: locA, qty: 500 }],
        },
        {
          batchId: batch2.batchId,
          qty: 500,
          unitPrice: 4500n,
          reserve: [{ locationId: locC, qty: 500 }],
        },
      ],
    })
    const [line1, line2] = itemIds
    if (!line1 || !line2) throw new Error("sales items not found")

    const { deliveryId, deliveryItemIds } = await seedDispatchedDelivery(testDb, A, {
      orderId,
      number: "BL-2026-00004",
      date: "2026-12-01",
      items: [
        { itemId: line1, locationId: locA, qty: 500, unitCost: 1282n },
        { itemId: line2, locationId: locC, qty: 500, unitCost: 1282n },
      ],
    })
    const [del1, del2] = deliveryItemIds
    if (!del1 || !del2) throw new Error("delivery items not found")

    await testDb.asAdmin((admin) =>
      admin
        .update(productionBatches)
        .set({ status: "closed" })
        .where(eq(productionBatches.id, actors.batch.batchId))
    )

    await expect(
      createReturn(testDb.db, sales, {
        deliveryId,
        returnDate: "2026-12-02",
        reason: "Retour sur lots mixtes",
        items: [
          { deliveryItemId: del1, qty: 10, locationId: locA },
          { deliveryItemId: del2, qty: 10, locationId: locC },
        ],
      })
    ).rejects.toThrow(SalesBatchNotReadyError)

    const closedMoves = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(nurseryStockMovements)
        .where(
          and(
            eq(nurseryStockMovements.tenantId, A.tenantId),
            eq(nurseryStockMovements.batchId, actors.batch.batchId),
            eq(nurseryStockMovements.type, "return")
          )
        )
    )
    expect(closedMoves).toHaveLength(0)

    // The open batch alone still routes per policy
    const ret = await createReturn(testDb.db, sales, {
      deliveryId,
      returnDate: "2026-12-02",
      reason: "Retour sur le lot ouvert",
      items: [{ deliveryItemId: del2, qty: 10, locationId: locC }],
    })
    expect(ret.routing).toBe("stock")
  })
  test("malformed ids are refused before reaching PostgreSQL", async () => {
    await setReturnsPolicy("stock")
    const { deliveryId, deliveryItemId, locA } = await setupDeliveryAndInvoice()

    await expect(getReturn(testDb.db, sales, "not-a-uuid")).rejects.toThrow(
      DeliveryNotFoundError
    )
    await expect(
      releaseReturnItem(testDb.db, agronomist, {
        returnItemId: "not-a-uuid",
        healthyQty: 1,
        toLocationId: locA,
      })
    ).rejects.toThrow(DeliveryNotFoundError)

    try {
      await createReturn(testDb.db, sales, {
        deliveryId,
        returnDate: "2026-12-02",
        reason: "Clé invalide",
        requestId: "abc",
        items: [{ deliveryItemId, qty: 1, locationId: locA }],
      })
      expect.unreachable("should have thrown")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors.requestId).toBe("errors.field.reference")
    }
  })

  test("an agronomist can list returns and release from quarantine", async () => {
    await setReturnsPolicy("quality_review")
    const { deliveryId, deliveryItemId, locA, locQ } = await setupDeliveryAndInvoice()

    const ret = await createReturn(testDb.db, sales, {
      deliveryId,
      returnDate: "2026-12-02",
      reason: "Retour pour revue qualité",
      items: [{ deliveryItemId, qty: 100, locationId: locQ }],
    })

    const returnItemId = ret.items[0]?.id
    if (!returnItemId) throw new Error("return item id not found")

    // Agronomist can list returns
    const list = await listReturns(testDb.db, agronomist)
    expect(list.some((r) => r.id === ret.id)).toBe(true)

    // Agronomist can get return
    const fetched = await getReturn(testDb.db, agronomist, ret.id)
    expect(fetched.id).toBe(ret.id)

    // Agronomist can release return from quarantine
    const released = await releaseReturnItem(testDb.db, agronomist, {
      returnItemId,
      healthyQty: 80,
      toLocationId: locA,
      lossCause: "damage",
    })
    const firstItem = released.items[0]
    expect(firstItem?.releasedQty).toBe(100)

    // Viewer cannot list returns
    const viewer: TenantContext = {
      tenantId: A.tenantId,
      userId: "viewer-a",
      permissions: [],
    }
    await expect(listReturns(testDb.db, viewer)).rejects.toThrow(
      PermissionDeniedError
    )
    await expect(getReturn(testDb.db, viewer, ret.id)).rejects.toThrow(
      PermissionDeniedError
    )
  })
})
