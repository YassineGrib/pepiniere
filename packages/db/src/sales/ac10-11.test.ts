import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { and, eq } from "drizzle-orm"

import { DEFAULT_ROLES, ValidationError } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import { createCatalogRecord } from "../catalogs/repository.ts"
import { recordCare } from "../care/records.ts"
import { getBatchUnitCost } from "../costing/batch-cost.ts"
import { allocateOverhead } from "../costing/overhead.ts"
import {
  seedBatchA,
  seedMaterial,
  seedSownBatch,
  seedStandardNovemberExpenses,
} from "../costing/test-fixtures.ts"
import { postNurseryStock } from "../nursery-stock/posting.ts"
import { nurseryStock, salesReservations, stockLocations, tenants } from "../schema.ts"
import { updatePolicy } from "../settings/policies.ts"
import { postStock } from "../stock/posting.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { createCustomer, getCustomer } from "./customers.ts"
import { createDelivery, dispatchDelivery, getDelivery } from "./deliveries.ts"
import { getInvoice, issueInvoice } from "./invoices.ts"
import { computeMargin, getOrderMargin } from "./margin.ts"
import { confirmOrder, createOrder, getBatchAvailability, getOrder } from "./orders.ts"
import { recordPayment } from "./payments.ts"
import { createReturn } from "./returns.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let accountant: TenantContext

// The worked example (spec §5.4) lives in November / December 2026: freeze the clock (Date only).
beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-12-15T10:00:00Z"))
})
afterAll(() => {
  vi.useRealTimers()
})

beforeEach(async () => {
  testDb = await createTestDb()
  const rows = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([{ name: "Pépinière A", slug: `pepiniere-a-${crypto.randomUUID()}` }])
      .returning({ id: tenants.id })
  )
  const tenantId = rows[0]?.id
  if (!tenantId) throw new Error("failed to seed tenant")
  A = { tenantId, userId: "owner-a", permissions: DEFAULT_ROLES.owner }
  accountant = { tenantId, userId: "accountant-a", permissions: DEFAULT_ROLES.accountant }
})

afterEach(async () => {
  await testDb.close()
})

/**
 * Batch A from 5a (real postings + real November allocation → 12,82 DA per healthy seedling),
 * 5 200 ready split Planche A 3 000 / Planche B 2 200, customer and price row through the real repositories.
 */
async function seedScenario() {
  const fixture = await seedBatchA(testDb, A, { skipOverhead: true })
  await seedSownBatch(testDb, A, {
    number: "NUR-2026-00011",
    sachets: 2000,
    sowDate: "2026-09-01",
    status: "closed",
    closedAt: new Date("2026-11-10T12:00:00+01:00"),
  })
  await seedStandardNovemberExpenses(testDb, A)
  await allocateOverhead(testDb.db, A, { month: "2026-11" })

  const batchId = fixture.batchA.id
  const locA = fixture.bedLocationId

  // The 5a bed carries a unique suffix: name it "Planche A", add "Planche B".
  const locB = await testDb.asAdmin(async (admin) => {
    await admin.update(stockLocations).set({ name: "Planche A" }).where(eq(stockLocations.id, locA))
    const [loc] = await admin
      .insert(stockLocations)
      .values({ tenantId: A.tenantId, name: "Planche B", type: "bed" })
      .returning({ id: stockLocations.id })
    if (!loc) throw new Error("failed to insert Planche B")
    return loc.id
  })

  await postNurseryStock(testDb.db, A, {
    kind: "transfer",
    idempotencyKey: `ac10-transfer-${crypto.randomUUID()}`,
    batchId,
    locationId: locA,
    toLocationId: locB,
    qty: 2200,
  })

  const customer = await createCustomer(testDb.db, A, {
    name: "Conservation des forêts de Blida",
    segment: "administration",
  })
  await createCatalogRecord(testDb.db, A, "price_lists", {
    segment: "administration",
    speciesId: fixture.species.id,
    ageMonths: "",
    unitPrice: "45,00",
  })

  return { fixture, batchId, locA, locB, customerId: customer.id }
}

async function cell(batchId: string, locationId: string) {
  const [row] = await testDb.asAdmin((admin) =>
    admin
      .select({ onHand: nurseryStock.onHand, reserved: nurseryStock.reserved })
      .from(nurseryStock)
      .where(and(eq(nurseryStock.batchId, batchId), eq(nurseryStock.locationId, locationId)))
  )
  return row
}

async function unitCost(batchId: string) {
  return runAsTenant(testDb.db, A, null, (tx) => getBatchUnitCost(tx, A, batchId))
}

/** Spec §5.4 steps 1–4, asserted along the way. */
async function runAc10(s: Awaited<ReturnType<typeof seedScenario>>) {
  const { fixture, batchId, locA, locB, customerId } = s

  expect(await cell(batchId, locA)).toEqual({ onHand: 3000, reserved: 0 })
  expect(await cell(batchId, locB)).toEqual({ onHand: 2200, reserved: 0 })
  expect(await unitCost(batchId)).toBe(1282n)

  // 1. CMD-2026-00001: 4 000 @ 45,00 confirmed → 3 000 @ A + 1 000 @ B, available 1 200
  const order = await createOrder(testDb.db, A, {
    customerId,
    orderDate: "2026-11-30",
    lines: [{ batchId, qty: 4000 }],
  })
  expect(order.number).toBe("CMD-2026-00001")
  expect(order.lines[0]?.unitPrice).toBe(4500n)
  expect(order.lines[0]?.listPrice).toBe(4500n)

  const confirmed = await confirmOrder(testDb.db, A, order.id, {})
  expect(confirmed.status).toBe("confirmed")
  const line = confirmed.lines[0]
  if (!line) throw new Error("order line missing")
  expect(line.reservedQty).toBe(4000)
  expect(line.reservations.find((r) => r.locationId === locA)?.qty).toBe(3000)
  expect(line.reservations.find((r) => r.locationId === locB)?.qty).toBe(1000)
  expect(await cell(batchId, locA)).toEqual({ onHand: 3000, reserved: 3000 })
  expect(await cell(batchId, locB)).toEqual({ onHand: 2200, reserved: 1000 })

  const avail = await getBatchAvailability(testDb.db, A, { speciesId: fixture.species.id })
  expect(avail.find((b) => b.batchId === batchId)?.available).toBe(1200)

  // Second order for 1 500 is refused (available 1 200), nothing written
  const second = await createOrder(testDb.db, A, {
    customerId,
    orderDate: "2026-11-30",
    lines: [{ batchId, qty: 1500 }],
  })
  const refusal = await confirmOrder(testDb.db, A, second.id, {}).catch((e: unknown) => e)
  expect(refusal).toBeInstanceOf(ValidationError)
  expect((refusal as ValidationError).fieldErrors.qty).toBe("errors.sales.insufficient")
  expect((refusal as ValidationError).params?.available).toBe(1200)
  const secondAfter = await getOrder(testDb.db, A, second.id)
  expect(secondAfter.status).toBe("draft")
  expect(secondAfter.lines[0]?.reservedQty).toBe(0)

  // 2. BL-2026-00001: 2 500 @ Planche A dispatched 2026-12-01 → snapshot 12,82
  const bl1 = await createDelivery(testDb.db, A, {
    orderId: order.id,
    deliveryDate: "2026-12-01",
    items: [{ itemId: line.id, locationId: locA, qty: 2500 }],
  })
  expect(bl1.number).toBe("BL-2026-00001")
  const bl1Dispatched = await dispatchDelivery(testDb.db, A, bl1.id, { dispatchDate: "2026-12-01" })
  expect(bl1Dispatched.status).toBe("dispatched")
  expect(bl1Dispatched.deliveryDate).toBe("2026-12-01")
  expect(bl1Dispatched.items[0]?.unitCostSnapshot).toBe(1282n)
  expect(bl1Dispatched.order.status).toBe("partially_delivered")
  expect(await cell(batchId, locA)).toEqual({ onHand: 500, reserved: 500 })

  const afterBl1 = await getOrder(testDb.db, A, order.id)
  expect(afterBl1.status).toBe("partially_delivered")
  expect(afterBl1.lines[0]?.dispatchedQty).toBe(2500)
  expect(afterBl1.lines[0]?.remaining).toBe(1500)

  // 3. Care record on A alone worth 520,00 DA after the dispatch → live cost 12,92
  const careMat = await seedMaterial(testDb, A.tenantId, "Traitement tardif", "fertilizer", "unit", false)
  await postStock(testDb.db, A, {
    kind: "opening",
    idempotencyKey: `ac10-open-care-${crypto.randomUUID()}`,
    lines: [
      {
        materialId: careMat,
        locationId: fixture.warehouseId,
        qty: "10",
        unit: "unit",
        costMicro: 52_000_000_000n, // 520,00 DA per unit
      },
    ],
  })
  await recordCare(testDb.db, A, {
    idempotencyKey: `ac10-care-${crypto.randomUUID()}`,
    recordDate: "2026-12-02",
    type: "treatment",
    batchIds: [batchId],
    materials: [{ materialId: careMat, locationId: fixture.warehouseId, qty: "1", unit: "unit" }],
  })
  expect(await unitCost(batchId)).toBe(1292n)
  expect((await getDelivery(testDb.db, A, bl1.id)).items[0]?.unitCostSnapshot).toBe(1282n)

  // 4. BL-2026-00002: 500 @ A + 1 000 @ B → 12,92; order delivered
  const bl2 = await createDelivery(testDb.db, A, {
    orderId: order.id,
    deliveryDate: "2026-12-05",
    items: [
      { itemId: line.id, locationId: locA, qty: 500 },
      { itemId: line.id, locationId: locB, qty: 1000 },
    ],
  })
  expect(bl2.number).toBe("BL-2026-00002")
  const bl2Dispatched = await dispatchDelivery(testDb.db, A, bl2.id, { dispatchDate: "2026-12-05" })
  expect(bl2Dispatched.items).toHaveLength(2)
  for (const it of bl2Dispatched.items) expect(it.unitCostSnapshot).toBe(1292n)

  const delivered = await getOrder(testDb.db, A, order.id)
  expect(delivered.status).toBe("delivered")
  expect(delivered.lines[0]?.dispatchedQty).toBe(4000)
  expect(delivered.lines[0]?.reservedQty).toBe(0)

  const a = await cell(batchId, locA)
  const b = await cell(batchId, locB)
  expect(a).toEqual({ onHand: 0, reserved: 0 })
  expect(b).toEqual({ onHand: 1200, reserved: 0 })
  expect((a?.onHand ?? 0) + (b?.onHand ?? 0)).toBe(1200)
  const ledger = await testDb.asAdmin((admin) =>
    admin.select().from(salesReservations).where(eq(salesReservations.itemId, line.id))
  )
  expect(ledger).toEqual([])

  // BL-1 keeps its frozen snapshot
  expect((await getDelivery(testDb.db, A, bl1.id)).items[0]?.unitCostSnapshot).toBe(1282n)

  return { orderId: order.id, bl1, bl2 }
}

describe("AC-10 / AC-11 commerce integration (spec §5.4)", () => {
  test("AC-10 order, reservation and partial deliveries reconcile", async () => {
    const s = await seedScenario()
    await runAc10(s)
  })

  test("AC-11 invoice, payment and return reconcile the customer balance and margin", async () => {
    const s = await seedScenario()
    const { orderId, bl1 } = await runAc10(s)

    // 5. Margin 180 000,00 − (32 050,00 + 19 380,00) = 128 570,00 DA
    const margin = await getOrderMargin(testDb.db, accountant, orderId)
    expect(margin.revenue).toBe(18_000_000n)
    expect(margin.costOfSales).toBe(5_143_000n)
    expect(margin.margin).toBe(12_857_000n)

    // 6. FAC-2026-00001 for BL-1, cash, TVA 0 %, stamp 1 % → 113 625,00 DA
    await updatePolicy(testDb.db, A, "sales.stamp_duty", {
      enabled: true,
      rateBp: 100,
      minCentimes: 500,
      maxCentimes: 1_000_000,
    })
    const invoice = await issueInvoice(testDb.db, A, {
      deliveryId: bl1.id,
      invoiceDate: "2026-12-15",
      paymentTerms: "cash",
    })
    expect(invoice.number).toBe("FAC-2026-00001")
    expect(invoice.subtotal).toBe(11_250_000n)
    expect(invoice.tvaAmount).toBe(0n)
    expect(invoice.stampAmount).toBe(112_500n)
    expect(invoice.total).toBe(11_362_500n)

    // Payment 60 000,00 by bank → allocated to FAC-1, invoice partially paid, balance 53 625,00
    const payment = await recordPayment(testDb.db, accountant, {
      customerId: s.customerId,
      payDate: "2026-12-15",
      amount: "60 000,00",
      method: "bank",
    })
    expect(payment.amount).toBe(6_000_000n)
    expect(payment.allocations).toEqual([
      { invoiceId: invoice.id, invoiceNumber: "FAC-2026-00001", amount: 6_000_000n },
    ])
    expect(payment.unallocated).toBe(0n)
    expect((await getInvoice(testDb.db, A, invoice.id)).state).toBe("partially_paid")
    expect((await getCustomer(testDb.db, A, s.customerId)).balance.balance).toBe(5_362_500n)

    // 7. Return 100 from BL-1 to stock at Planche A, credit 4 500,00
    await updatePolicy(testDb.db, A, "sales.returns_go_to", "stock")
    const deliveryItemId = bl1.items[0]?.id
    if (!deliveryItemId) throw new Error("BL-1 item missing")
    const ret = await createReturn(testDb.db, A, {
      deliveryId: bl1.id,
      returnDate: "2026-12-15",
      reason: "Plants excédentaires",
      creditAmount: "4 500,00",
      items: [{ deliveryItemId, qty: 100, locationId: s.locA }],
    })
    expect(ret.routing).toBe("stock")
    expect(ret.creditAmount).toBe(450_000n)

    expect((await cell(s.batchId, s.locA))?.onHand).toBe(100)

    const customer = await getCustomer(testDb.db, A, s.customerId)
    expect(customer.balance.invoiced).toBe(11_362_500n)
    expect(customer.balance.netPaid).toBe(6_000_000n)
    expect(customer.balance.credits).toBe(450_000n)
    expect(customer.balance.balance).toBe(4_912_500n)

    const after = await getOrderMargin(testDb.db, accountant, orderId)
    expect(after.revenue).toBe(17_550_000n)
    expect(after.costOfSales).toBe(5_014_800n)
    expect(after.margin).toBe(12_535_200n)

    const computed = await runAsTenant(testDb.db, A, null, (tx) => computeMargin(tx, A, { orderId }))
    expect(computed).toEqual({ revenue: 17_550_000n, costOfSales: 5_014_800n, margin: 12_535_200n })
  })
})
