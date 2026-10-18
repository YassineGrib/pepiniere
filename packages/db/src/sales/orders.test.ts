import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { eq, sql } from "drizzle-orm"

import { ValidationError } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import { postNurseryStock } from "../nursery-stock/posting.ts"
import {
  deliveries,
  nurseryStock,
  productionBatches,
  sachetTypes,
  salesOrders,
  salesReservations,
} from "../schema.ts"
import { updatePolicy } from "../settings/policies.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import {
  cancelOrder,
  closeOrderShort,
  confirmOrder,
  createOrder,
  getBatchAvailability,
  getOrder,
  getQuotePrint,
  listOrders,
  reserveOrder,
  suggestLinesFromOldest,
  updateOrder,
} from "./orders.ts"
import {
  SalesBadTransitionError,
  SalesBatchNotReadyError,
  SalesHasDeliveriesError,
  SalesNotDraftError,
  SalesNotFoundError,
} from "./shared.ts"
import {
  scenarioA,
  type ScenarioAContext,
  seedCustomer,
  seedDispatchedDelivery,
  seedPriceRow,
  seedReadyBatch,
} from "./test-fixtures.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let sc: ScenarioAContext
let A: TenantContext
let B: TenantContext
let sales: TenantContext
let stockManager: TenantContext
let viewer: TenantContext

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"))
})

afterAll(() => {
  vi.useRealTimers()
})

beforeEach(async () => {
  testDb = await createTestDb()
  sc = await scenarioA(testDb)
  A = sc.A
  B = sc.B
  sales = sc.sales
  stockManager = sc.stockManager
  viewer = sc.viewer
})

afterEach(async () => {
  await testDb.close()
})

describe("sales orders repository", () => {
  test("order line takes the list price", async () => {

    const order = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 4000 }],
    })

    expect(order.number).toBe("CMD-2026-00001")
    expect(order.status).toBe("draft")
    expect(order.lines.length).toBe(1)
    const line = order.lines[0]
    expect(line?.unitPrice).toBe(4500n)
    expect(line?.listPrice).toBe(4500n)
    expect(line?.amount).toBe(18_000_000n)
    expect(order.total).toBe(18_000_000n)
  })

  test("exact age price wins over the default row", async () => {

    // Seed exact age row for age = 2 months at 5 000n
    await seedPriceRow(testDb, A, {
      segment: "administration",
      speciesId: sc.batch.speciesId,
      ageMonths: 2,
      unitPrice: 5000n,
    })

    // Batch sowing is 2026-10-06.
    // Order date 2026-12-06 -> age is exactly 2 whole months -> 5 000n
    const order2Months = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-12-06",
      lines: [{ batchId: sc.batch.batchId, qty: 100 }],
    })
    expect(order2Months.lines[0]?.unitPrice).toBe(5000n)

    // Order date 2026-12-01 -> age is 1 whole month -> fallback to null age (4 500n)
    const order1Month = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-12-01",
      lines: [{ batchId: sc.batch.batchId, qty: 100 }],
    })
    expect(order1Month.lines[0]?.unitPrice).toBe(4500n)
  })

  test("sales user cannot change the price", async () => {

    // Sales role has sales.create but not pricing.manage
    await expect(
      createOrder(testDb.db, sales, {
        customerId: sc.customer.id,
        orderDate: "2026-10-18",
        lines: [
          {
            batchId: sc.batch.batchId,
            qty: 4000,
            unitPrice: "40,00",
            priceNote: "Remise demandée",
          },
        ],
      })
    ).rejects.toThrow(PermissionDeniedError)
  })

  test("discount needs a note", async () => {

    // Owner has pricing.manage: changing price without note throws priceNoteRequired
    await expect(
      createOrder(testDb.db, A, {
        customerId: sc.customer.id,
        orderDate: "2026-10-18",
        lines: [
          {
            batchId: sc.batch.batchId,
            qty: 4000,
            unitPrice: "40,00",
            priceNote: "",
          },
        ],
      })
    ).rejects.toThrow(ValidationError)

    // With note "remise quantité", order is accepted
    const order = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [
        {
          batchId: sc.batch.batchId,
          qty: 4000,
          unitPrice: "40,00",
          priceNote: "remise quantité",
        },
      ],
    })
    expect(order.lines[0]?.unitPrice).toBe(4000n)
    expect(order.lines[0]?.priceNote).toBe("remise quantité")
  })

  test("no list price needs pricing.manage", async () => {
    const contractor = await seedCustomer(testDb, A, {
      name: "Entreprise Bois",
      segment: "contractor",
    })

    // Sales role (no pricing.manage) cannot create order when no price list row exists
    await expect(
      createOrder(testDb.db, sales, {
        customerId: contractor.id,
        orderDate: "2026-10-18",
        lines: [{ batchId: sc.batch.batchId, qty: 100 }],
      })
    ).rejects.toThrow(ValidationError)
  })

  test("confirmation reserves the largest beds first", async () => {

    const order = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 4000 }],
    })

    const confirmed = await confirmOrder(testDb.db, A, order.id, {})
    expect(confirmed.status).toBe("confirmed")

    // Check reservations: Planche A (3000) and Planche B (1000)
    const line = confirmed.lines[0]
    expect(line?.reservedQty).toBe(4000)
    expect(line?.reservations.length).toBe(2)
    const resA = line?.reservations.find((r) => r.locationName === "Planche A")
    const resB = line?.reservations.find((r) => r.locationName === "Planche B")
    expect(resA?.qty).toBe(3000)
    expect(resB?.qty).toBe(1000)

    // Check nursery_stock reserved
    const stockRows = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(nurseryStock)
        .where(eq(nurseryStock.batchId, sc.batch.batchId))
    )
    const cellA = stockRows.find((r) => r.locationId === sc.batch.locations["Planche A"])
    const cellB = stockRows.find((r) => r.locationId === sc.batch.locations["Planche B"])
    expect(cellA?.reserved).toBe(3000)
    expect(cellB?.reserved).toBe(1000)

    // Available is 5200 - 4000 = 1200
    const avail = await getBatchAvailability(testDb.db, A, { speciesId: sc.batch.speciesId })
    const batchAvail = avail.find((b) => b.batchId === sc.batch.batchId)
    expect(batchAvail?.available).toBe(1200)
  })

  test("second order beyond availability is refused", async () => {

    const order1 = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 4000 }],
    })
    await confirmOrder(testDb.db, A, order1.id, {})

    const order2 = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 1500 }],
    })

    await expect(confirmOrder(testDb.db, A, order2.id, {})).rejects.toThrow(
      ValidationError
    )

    const unconfirmed = await getOrder(testDb.db, A, order2.id)
    expect(unconfirmed.status).toBe("draft")
    expect(unconfirmed.lines[0]?.reservedQty).toBe(0)
  })

  test("two confirmations race for the last 1 200 plants", async () => {

    const order1 = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 4000 }],
    })
    await confirmOrder(testDb.db, A, order1.id, {})

    const oA = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 1200 }],
    })
    const oB = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 1200 }],
    })

    const results = await Promise.allSettled([
      confirmOrder(testDb.db, A, oA.id, {}),
      confirmOrder(testDb.db, A, oB.id, {}),
    ])

    const fulfilled = results.filter((r) => r.status === "fulfilled")
    const rejected = results.filter((r) => r.status === "rejected")

    expect(fulfilled.length).toBe(1)
    expect(rejected.length).toBe(1)

    // Check invariants: 0 <= reserved <= on_hand
    const stockRows = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(nurseryStock)
        .where(eq(nurseryStock.batchId, sc.batch.batchId))
    )
    for (const cell of stockRows) {
      expect(cell.reserved).toBeLessThanOrEqual(cell.onHand)
      expect(cell.reserved).toBeGreaterThanOrEqual(0)
    }

    // Reservation ledger matches
    const resRows = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select({
          locationId: salesReservations.locationId,
          qty: sql<number>`sum(${salesReservations.qty})::int`,
        })
        .from(salesReservations)
        .where(eq(salesReservations.batchId, sc.batch.batchId))
        .groupBy(salesReservations.locationId)
    )
    for (const rr of resRows) {
      const cell = stockRows.find((c) => c.locationId === rr.locationId)
      expect(cell?.reserved).toBe(rr.qty)
    }
  })

  test("nursery moves cannot take reserved plants", async () => {

    const order = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 4000 }],
    })
    await confirmOrder(testDb.db, A, order.id, {})

    const locBId = sc.batch.locations["Planche B"]
    const locAId = sc.batch.locations["Planche A"]
    if (!locBId || !locAId) throw new Error("locations not found")

    // Planche B has 2 200 on hand, 1 000 reserved -> 1 200 available.
    // Transferring 1 500 exceeds available (1 200)
    await expect(
      postNurseryStock(testDb.db, A, {
        kind: "transfer",
        idempotencyKey: "move-cannot-take-reserved-1",
        batchId: sc.batch.batchId,
        locationId: locBId,
        toLocationId: locAId,
        qty: 1500,
      })
    ).rejects.toThrow(ValidationError)
  })

  test("manual policy confirms without reserving", async () => {

    await updatePolicy(testDb.db, A, "sales.reserve_on", "manual")

    const order = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 4000 }],
    })

    const confirmed = await confirmOrder(testDb.db, A, order.id, {})
    expect(confirmed.status).toBe("confirmed")
    expect(confirmed.lines[0]?.reservedQty).toBe(0)

    // Manual reserve
    const reserved = await reserveOrder(testDb.db, A, order.id)
    expect(reserved.lines[0]?.reservedQty).toBe(4000)

    // Second call is idempotent/unchanged
    const secondReserve = await reserveOrder(testDb.db, A, order.id)
    expect(secondReserve.lines[0]?.reservedQty).toBe(4000)
  })

  test("quarantine stock is never reserved", async () => {

    // Seed batch with 500 in quarantine and 300 on Planche C
    const mixedBatch = await seedReadyBatch(testDb, A, {
      number: "NUR-2026-QUAR-TEST",
      cells: [
        { locationName: "Quarantaine", type: "quarantine", onHand: 500 },
        { locationName: "Planche C", onHand: 300 },
      ],
    })

    const order = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: mixedBatch.batchId, qty: 600 }],
    })

    await expect(confirmOrder(testDb.db, A, order.id, {})).rejects.toThrow(
      ValidationError
    )
  })

  test("cancel releases the reservation", async () => {

    const order = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 4000 }],
    })
    await confirmOrder(testDb.db, A, order.id, {})

    const cancelled = await cancelOrder(testDb.db, A, order.id, {
      reason: "Désistement du client",
    })
    expect(cancelled.status).toBe("cancelled")
    expect(cancelled.lines[0]?.reservedQty).toBe(0)
    expect(cancelled.lines[0]?.reservations).toEqual([])

    const avail = await getBatchAvailability(testDb.db, A, { speciesId: sc.batch.speciesId })
    const b = avail.find((item) => item.batchId === sc.batch.batchId)
    expect(b?.available).toBe(5200)
  })

  test("cancel refused with an open delivery", async () => {

    const order = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 4000 }],
    })
    await confirmOrder(testDb.db, A, order.id, {})

    // Insert draft delivery via asAdmin
    await testDb.asAdmin((admin) =>
      admin.insert(deliveries).values({
        tenantId: A.tenantId,
        number: "BL-2026-TEST-OPEN",
        orderId: order.id,
        deliveryDate: "2026-10-18",
        status: "draft",
      })
    )

    await expect(
      cancelOrder(testDb.db, A, order.id, { reason: "Annuler" })
    ).rejects.toThrow(SalesHasDeliveriesError)
  })

  test("close short releases the rest", async () => {

    const order = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 4000 }],
    })
    const confirmed = await confirmOrder(testDb.db, A, order.id, {})
    const itemId = confirmed.lines[0]?.id
    if (!itemId) throw new Error("No itemId")

    // Seed dispatched delivery 2 500 @ Planche A
    await seedDispatchedDelivery(testDb, A, {
      orderId: order.id,
      date: "2026-10-18",
      items: [
        {
          itemId,
          locationId: sc.batch.locations["Planche A"] ?? "",
          qty: 2500,
          unitCost: 1282n,
        },
      ],
    })

    // Order is now partially_delivered
    const closed = await closeOrderShort(testDb.db, A, order.id, {
      reason: "le client n'en veut plus",
    })
    expect(closed.status).toBe("delivered")
    expect(closed.closedShort).toBe(true)
    expect(closed.closeReason).toBe("le client n'en veut plus")
    expect(closed.lines[0]?.reservedQty).toBe(0)

    const avail = await getBatchAvailability(testDb.db, A, { speciesId: sc.batch.speciesId })
    const b = avail.find((item) => item.batchId === sc.batch.batchId)
    expect(b?.available).toBe(2700)
  })

  test("credit limit warns but does not block", async () => {
    const customer = await seedCustomer(testDb, A, {
      name: "Client Plafond",
      segment: "administration",
      creditLimit: 10_000_000n, // 100 000,00 DA
    })

    // Order total is 4 000 * 4 500 = 18 000 000n > 10 000 000n
    const order = await createOrder(testDb.db, A, {
      customerId: customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 4000 }],
    })

    // Without acknowledgement: throws ValidationError
    await expect(confirmOrder(testDb.db, A, order.id, {})).rejects.toThrow(
      ValidationError
    )

    // With acknowledgeCreditLimit: true: confirmed
    const confirmed = await confirmOrder(testDb.db, A, order.id, {
      acknowledgeCreditLimit: true,
    })
    expect(confirmed.status).toBe("confirmed")
  })

  test("numbers follow the tenant format", async () => {

    const o1 = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 10 }],
    })
    const o2 = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 10 }],
    })

    expect(o1.number).toBe("CMD-2026-00001")
    expect(o2.number).toBe("CMD-2026-00002")

    // Update numbering policy
    await updatePolicy(testDb.db, A, "numbering.order_format", "VTE-{YYYY}-{###}")

    const o3 = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 10 }],
    })
    // The format changes, the (tenant, "order", year) counter continues
    expect(o3.number).toBe("VTE-2026-003")
  })

  test("same request id returns the same order", async () => {
    const requestId = crypto.randomUUID()

    const o1 = await createOrder(testDb.db, A, {
      requestId,
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 10 }],
    })

    const o2 = await createOrder(testDb.db, A, {
      requestId,
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 10 }],
    })

    expect(o1.id).toBe(o2.id)

    const allOrders = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(salesOrders)
        .where(eq(salesOrders.requestId, requestId))
    )
    expect(allOrders.length).toBe(1)
  })

  test("lines editable only in draft", async () => {

    const order = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 10 }],
    })
    await confirmOrder(testDb.db, A, order.id, {})

    await expect(
      updateOrder(testDb.db, A, order.id, {
        customerId: sc.customer.id,
        orderDate: "2026-10-18",
        lines: [{ batchId: sc.batch.batchId, qty: 20 }],
      })
    ).rejects.toThrow(SalesNotDraftError)
  })

  test("one line per batch", async () => {

    await expect(
      createOrder(testDb.db, A, {
        customerId: sc.customer.id,
        orderDate: "2026-10-18",
        lines: [
          { batchId: sc.batch.batchId, qty: 10 },
          { batchId: sc.batch.batchId, qty: 20 },
        ],
      })
    ).rejects.toThrow(ValidationError)
  })

  test("growing batch cannot be sold", async () => {
    const [sachet] = await testDb.asAdmin((admin) =>
      admin
        .select({ id: sachetTypes.id })
        .from(sachetTypes)
        .where(eq(sachetTypes.tenantId, A.tenantId))
        .limit(1)
    )
    if (!sachet) throw new Error("No sachet type")

    const [growingBatch] = await testDb.asAdmin((admin) =>
      admin
        .insert(productionBatches)
        .values({
          tenantId: A.tenantId,
          number: "NUR-2026-GROWING",
          speciesId: sc.batch.speciesId,
          sachetTypeId: sachet.id,
          plannedSachets: 500,
          status: "growing",
        })
        .returning({ id: productionBatches.id })
    )
    if (!growingBatch) throw new Error("No growing batch")

    await expect(
      createOrder(testDb.db, A, {
        customerId: sc.customer.id,
        orderDate: "2026-10-18",
        lines: [{ batchId: growingBatch.id, qty: 50 }],
      })
    ).rejects.toThrow(SalesBatchNotReadyError)
  })

  test("fill from the oldest ready batches", async () => {
    await seedReadyBatch(testDb, A, {
      number: "NUR-2026-OLDEST-X",
      firstSowingDate: "2026-09-01",
      cells: [{ locationName: "Planche X", onHand: 800 }],
    })

    await seedReadyBatch(testDb, A, {
      number: "NUR-2026-OLDEST-Y",
      firstSowingDate: "2026-09-15",
      cells: [{ locationName: "Planche Y", onHand: 1000 }],
    })

    const suggestion = await suggestLinesFromOldest(testDb.db, A, {
      speciesId: sc.batch.speciesId,
      qty: 1500,
    })

    expect(suggestion.shortfall).toBe(0)
    expect(suggestion.lines.length).toBeGreaterThanOrEqual(2)
  })

  test("reservation ledger matches nursery reserved", async () => {

    const order = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 4000 }],
    })
    await confirmOrder(testDb.db, A, order.id, {})

    const stockRows = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(nurseryStock)
        .where(eq(nurseryStock.batchId, sc.batch.batchId))
    )

    const resRows = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select({
          locationId: salesReservations.locationId,
          qty: sql<number>`sum(${salesReservations.qty})::int`,
        })
        .from(salesReservations)
        .where(eq(salesReservations.batchId, sc.batch.batchId))
        .groupBy(salesReservations.locationId)
    )

    for (const cell of stockRows) {
      const match = resRows.find((r) => r.locationId === cell.locationId)
      expect(cell.reserved).toBe(match?.qty ?? 0)
    }
  })

  test("quote prints only a draft", async () => {

    const order = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 4000 }],
    })

    const quote = await getQuotePrint(testDb.db, A, order.id)
    expect(quote.total).toBe(18_000_000n)
    expect(quote.tvaRateBp).toBe(0)
    expect(quote.tenantName).toBe("Pépinière A")

    await confirmOrder(testDb.db, A, order.id, {})

    await expect(getQuotePrint(testDb.db, A, order.id)).rejects.toThrow(
      SalesBadTransitionError
    )
  })

  test("viewer reads, stock manager cannot sell", async () => {

    // Viewer can list orders
    const orders = await listOrders(testDb.db, viewer, {})
    expect(Array.isArray(orders)).toBe(true)

    // Stock manager cannot create orders
    await expect(
      createOrder(testDb.db, stockManager, {
        customerId: sc.customer.id,
        orderDate: "2026-10-18",
        lines: [{ batchId: sc.batch.batchId, qty: 10 }],
      })
    ).rejects.toThrow(PermissionDeniedError)
  })

  test("tenant B cannot see tenant A orders", async () => {

    const orderA = await createOrder(testDb.db, A, {
      customerId: sc.customer.id,
      orderDate: "2026-10-18",
      lines: [{ batchId: sc.batch.batchId, qty: 10 }],
    })

    await expect(getOrder(testDb.db, B, orderA.id)).rejects.toThrow(
      SalesNotFoundError
    )
  })
})
