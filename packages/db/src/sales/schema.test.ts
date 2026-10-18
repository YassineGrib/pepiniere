import { afterEach, beforeEach, describe, expect, test } from "vitest"
import { eq } from "drizzle-orm"

import { createTestDb } from "../client.ts"
import { getBatchUnitCost } from "../costing/batch-cost.ts"
import {
  customers,
  customerPayments,
  deliveries,
  deliveryItems,
  invoices,
  nurseryStockMovements,
  paymentAllocations,
  salesItems,
  salesOrders,
  salesReturnItems,
  salesReturns,
} from "../schema.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import {
  scenarioA,
  seedCustomer,
  seedPayment,
  seedReadyBatch,
  seedSalesTenant,
} from "./test-fixtures.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let B: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const contexts = await seedSalesTenant(testDb)
  A = contexts.A
  B = contexts.B
})

afterEach(async () => {
  await testDb.close()
})

function errorMessage(err: unknown): string {
  const e = err as (Error & { cause?: Error }) | null | undefined
  return String(e?.cause?.message ?? e?.message ?? "")
}

describe("commerce schema, RLS, triggers and constraints", () => {
  test("customers are isolated per tenant", async () => {
    await seedCustomer(testDb, A, {
      name: "Client Tenant A",
      segment: "individual",
    })

    const bCustomers = await runAsTenant(testDb.db, B, null, (tx) =>
      tx.select().from(customers)
    )
    expect(bCustomers).toEqual([])
  })

  test("customer name is unique ignoring case", async () => {
    await seedCustomer(testDb, A, {
      name: "Conservation des forêts de Blida",
      segment: "administration",
    })

    let duplicateError: unknown = null
    try {
      await seedCustomer(testDb, A, {
        name: "Conservation des Forêts de Blida",
        segment: "administration",
      })
    } catch (err) {
      duplicateError = err
    }

    expect(duplicateError).not.toBeNull()
    expect(errorMessage(duplicateError)).toMatch(/customers_tenant_name_ci|unique/i)
  })

  test("customer payments cannot be updated or deleted", async () => {
    const customer = await seedCustomer(testDb, A, {
      name: "Client Paiement",
      segment: "contractor",
    })
    const paymentId = await seedPayment(testDb, A, {
      customerId: customer.id,
      amount: 10000n,
    })

    let updateError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .update(customerPayments)
          .set({ amount: 20000n })
          .where(eq(customerPayments.id, paymentId))
      )
    } catch (err) {
      updateError = err
    }
    expect(updateError).not.toBeNull()
    expect(errorMessage(updateError)).toMatch(/append-only|permission denied/i)

    let deleteError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .delete(customerPayments)
          .where(eq(customerPayments.id, paymentId))
      )
    } catch (err) {
      deleteError = err
    }
    expect(deleteError).not.toBeNull()
    expect(errorMessage(deleteError)).toMatch(/append-only|permission denied/i)
  })

  test("payment allocations cannot be updated or deleted", async () => {
    const sc = await scenarioA(testDb)
    const [order] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesOrders)
        .values({
          tenantId: A.tenantId,
          number: "CMD-2026-ALLOC",
          customerId: sc.customer.id,
          orderDate: "2026-10-18",
          status: "confirmed",
        })
        .returning({ id: salesOrders.id })
    )
    if (!order) throw new Error("failed to insert order")

    const [del] = await testDb.asAdmin((admin) =>
      admin
        .insert(deliveries)
        .values({
          tenantId: A.tenantId,
          number: "BL-2026-ALLOC",
          orderId: order.id,
          deliveryDate: "2026-10-18",
          status: "dispatched",
          dispatchedAt: new Date(),
        })
        .returning({ id: deliveries.id })
    )
    if (!del) throw new Error("failed to insert delivery")

    const [inv] = await testDb.asAdmin((admin) =>
      admin
        .insert(invoices)
        .values({
          tenantId: A.tenantId,
          number: "FAC-2026-ALLOC",
          customerId: sc.customer.id,
          deliveryId: del.id,
          invoiceDate: "2026-10-18",
          dueDate: "2026-10-18",
          paymentTerms: "cash",
          subtotal: 10000n,
          tvaAmount: 0n,
          stampAmount: 0n,
          total: 10000n,
          tvaRateBp: 0,
        })
        .returning({ id: invoices.id })
    )
    if (!inv) throw new Error("failed to insert invoice")

    const [payment] = await testDb.asAdmin((admin) =>
      admin
        .insert(customerPayments)
        .values({
          tenantId: A.tenantId,
          customerId: sc.customer.id,
          payDate: "2026-10-18",
          amount: 10000n,
          method: "bank",
        })
        .returning({ id: customerPayments.id })
    )
    if (!payment) throw new Error("failed to insert payment")

    const [alloc] = await testDb.asAdmin((admin) =>
      admin
        .insert(paymentAllocations)
        .values({
          tenantId: A.tenantId,
          paymentId: payment.id,
          invoiceId: inv.id,
          amount: 10000n,
        })
        .returning({ id: paymentAllocations.id })
    )
    if (!alloc) throw new Error("failed to insert allocation")

    let updateError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .update(paymentAllocations)
          .set({ amount: 5000n })
          .where(eq(paymentAllocations.id, alloc.id))
      )
    } catch (err) {
      updateError = err
    }
    expect(updateError).not.toBeNull()
    expect(errorMessage(updateError)).toMatch(/append-only|permission denied/i)

    let deleteError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .delete(paymentAllocations)
          .where(eq(paymentAllocations.id, alloc.id))
      )
    } catch (err) {
      deleteError = err
    }
    expect(deleteError).not.toBeNull()
    expect(errorMessage(deleteError)).toMatch(/append-only|permission denied/i)
  })

  test("sales returns cannot be updated or deleted", async () => {
    const sc = await scenarioA(testDb)
    const [order] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesOrders)
        .values({
          tenantId: A.tenantId,
          number: "CMD-2026-RET",
          customerId: sc.customer.id,
          orderDate: "2026-10-18",
          status: "confirmed",
        })
        .returning({ id: salesOrders.id })
    )
    if (!order) throw new Error("failed to insert order")

    const [del] = await testDb.asAdmin((admin) =>
      admin
        .insert(deliveries)
        .values({
          tenantId: A.tenantId,
          number: "BL-2026-RET",
          orderId: order.id,
          deliveryDate: "2026-10-18",
          status: "dispatched",
          dispatchedAt: new Date(),
        })
        .returning({ id: deliveries.id })
    )
    if (!del) throw new Error("failed to insert delivery")

    const [ret] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesReturns)
        .values({
          tenantId: A.tenantId,
          deliveryId: del.id,
          customerId: sc.customer.id,
          returnDate: "2026-10-18",
          reason: "Damaged seedlings",
          routing: "stock",
          creditAmount: 4500n,
        })
        .returning({ id: salesReturns.id })
    )
    if (!ret) throw new Error("failed to insert return")

    let updateError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .update(salesReturns)
          .set({ reason: "Changed reason" })
          .where(eq(salesReturns.id, ret.id))
      )
    } catch (err) {
      updateError = err
    }
    expect(updateError).not.toBeNull()
    expect(errorMessage(updateError)).toMatch(/append-only|permission denied/i)

    let deleteError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx
          .delete(salesReturns)
          .where(eq(salesReturns.id, ret.id))
      )
    } catch (err) {
      deleteError = err
    }
    expect(deleteError).not.toBeNull()
    expect(errorMessage(deleteError)).toMatch(/append-only|permission denied/i)
  })

  test("nursery movements accept sale and return types", async () => {
    const sc = await scenarioA(testDb)
    const locId = sc.batch.locations["Planche A"]
    if (!locId) throw new Error("Planche A location not found")

    // Sale with negative qty succeeds
    const [saleOk] = await testDb.asAdmin((admin) =>
      admin
        .insert(nurseryStockMovements)
        .values({
          tenantId: A.tenantId,
          groupId: crypto.randomUUID(),
          batchId: sc.batch.batchId,
          locationId: locId,
          type: "sale",
          qty: -10,
        })
        .returning({ id: nurseryStockMovements.id, qty: nurseryStockMovements.qty })
    )
    expect(saleOk?.qty).toBe(-10)

    // Sale with positive qty fails
    let salePositiveError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin.insert(nurseryStockMovements).values({
          tenantId: A.tenantId,
          groupId: crypto.randomUUID(),
          batchId: sc.batch.batchId,
          locationId: locId,
          type: "sale",
          qty: 10,
        })
      )
    } catch (err) {
      salePositiveError = err
    }
    expect(salePositiveError).not.toBeNull()
    expect(errorMessage(salePositiveError)).toMatch(/nursery_stock_movements_sale_sign|check/i)

    // Return with negative qty fails
    let returnNegativeError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin.insert(nurseryStockMovements).values({
          tenantId: A.tenantId,
          groupId: crypto.randomUUID(),
          batchId: sc.batch.batchId,
          locationId: locId,
          type: "return",
          qty: -10,
        })
      )
    } catch (err) {
      returnNegativeError = err
    }
    expect(returnNegativeError).not.toBeNull()
    expect(errorMessage(returnNegativeError)).toMatch(/nursery_stock_movements_return_sign|check/i)

    // Return with positive qty succeeds
    const [returnOk] = await testDb.asAdmin((admin) =>
      admin
        .insert(nurseryStockMovements)
        .values({
          tenantId: A.tenantId,
          groupId: crypto.randomUUID(),
          batchId: sc.batch.batchId,
          locationId: locId,
          type: "return",
          qty: 10,
        })
        .returning({ id: nurseryStockMovements.id, qty: nurseryStockMovements.qty })
    )
    expect(returnOk?.qty).toBe(10)
  })

  test("reserved plus dispatched cannot exceed the ordered quantity", async () => {
    const sc = await scenarioA(testDb)
    const [order] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesOrders)
        .values({
          tenantId: A.tenantId,
          number: "CMD-2026-OVER",
          customerId: sc.customer.id,
          orderDate: "2026-10-18",
          status: "confirmed",
        })
        .returning({ id: salesOrders.id })
    )
    if (!order) throw new Error("failed to insert order")

    // qty 100, reserved 60, dispatched 50 -> 110 > 100 refused
    let overflowError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin.insert(salesItems).values({
          tenantId: A.tenantId,
          orderId: order.id,
          position: 0,
          batchId: sc.batch.batchId,
          qty: 100,
          listPrice: 4500n,
          unitPrice: 4500n,
          reservedQty: 60,
          dispatchedQty: 50,
        })
      )
    } catch (err) {
      overflowError = err
    }
    expect(overflowError).not.toBeNull()
    expect(errorMessage(overflowError)).toMatch(/sales_items_reserved_dispatched|check/i)

    // qty 100, reserved 60, dispatched 40 -> 100 <= 100 accepted
    const [validItem] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesItems)
        .values({
          tenantId: A.tenantId,
          orderId: order.id,
          position: 0,
          batchId: sc.batch.batchId,
          qty: 100,
          listPrice: 4500n,
          unitPrice: 4500n,
          reservedQty: 60,
          dispatchedQty: 40,
        })
        .returning({ id: salesItems.id })
    )
    expect(validItem).toBeDefined()
  })

  test("price differing from the list needs a note", async () => {
    const sc = await scenarioA(testDb)
    const [order] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesOrders)
        .values({
          tenantId: A.tenantId,
          number: "CMD-2026-PRICE",
          customerId: sc.customer.id,
          orderDate: "2026-10-18",
          status: "draft",
        })
        .returning({ id: salesOrders.id })
    )
    if (!order) throw new Error("failed to insert order")

    // Differing price without note refused
    let noteRequiredError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin.insert(salesItems).values({
          tenantId: A.tenantId,
          orderId: order.id,
          position: 0,
          batchId: sc.batch.batchId,
          qty: 10,
          listPrice: 4500n,
          unitPrice: 4000n,
          priceNote: null,
        })
      )
    } catch (err) {
      noteRequiredError = err
    }
    expect(noteRequiredError).not.toBeNull()
    expect(errorMessage(noteRequiredError)).toMatch(/sales_items_price_note|check/i)

    // Differing price with note accepted
    const [itemWithNote] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesItems)
        .values({
          tenantId: A.tenantId,
          orderId: order.id,
          position: 0,
          batchId: sc.batch.batchId,
          qty: 10,
          listPrice: 4500n,
          unitPrice: 4000n,
          priceNote: "Remise pour grand volume",
        })
        .returning({ id: salesItems.id })
    )
    expect(itemWithNote).toBeDefined()
  })

  test("one issued invoice per delivery", async () => {
    const sc = await scenarioA(testDb)
    const [order] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesOrders)
        .values({
          tenantId: A.tenantId,
          number: "CMD-2026-INV-DEL",
          customerId: sc.customer.id,
          orderDate: "2026-10-18",
          status: "confirmed",
        })
        .returning({ id: salesOrders.id })
    )
    if (!order) throw new Error("failed to insert order")

    const [del] = await testDb.asAdmin((admin) =>
      admin
        .insert(deliveries)
        .values({
          tenantId: A.tenantId,
          number: "BL-2026-INV-DEL",
          orderId: order.id,
          deliveryDate: "2026-10-18",
          status: "dispatched",
          dispatchedAt: new Date(),
        })
        .returning({ id: deliveries.id })
    )
    if (!del) throw new Error("failed to insert delivery")

    // First issued invoice succeeds
    const [inv1] = await testDb.asAdmin((admin) =>
      admin
        .insert(invoices)
        .values({
          tenantId: A.tenantId,
          number: "FAC-2026-00001",
          customerId: sc.customer.id,
          deliveryId: del.id,
          invoiceDate: "2026-10-18",
          dueDate: "2026-10-18",
          paymentTerms: "cash",
          subtotal: 45000n,
          tvaAmount: 0n,
          stampAmount: 0n,
          total: 45000n,
          tvaRateBp: 0,
          status: "issued",
        })
        .returning({ id: invoices.id })
    )
    expect(inv1).toBeDefined()

    // Second issued invoice for the same delivery refused
    let secondInvError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin.insert(invoices).values({
          tenantId: A.tenantId,
          number: "FAC-2026-00002",
          customerId: sc.customer.id,
          deliveryId: del.id,
          invoiceDate: "2026-10-18",
          dueDate: "2026-10-18",
          paymentTerms: "cash",
          subtotal: 45000n,
          tvaAmount: 0n,
          stampAmount: 0n,
          total: 45000n,
          tvaRateBp: 0,
          status: "issued",
        })
      )
    } catch (err) {
      secondInvError = err
    }
    expect(secondInvError).not.toBeNull()
    expect(errorMessage(secondInvError)).toMatch(/invoices_delivery_issued|unique/i)

    // Cancel first invoice
    if (!inv1) throw new Error("inv1 is undefined")
    await testDb.asAdmin((admin) =>
      admin
        .update(invoices)
        .set({ status: "cancelled", cancelReason: "Error on invoice" })
        .where(eq(invoices.id, inv1.id))
    )

    // Now a new issued invoice is accepted
    const [inv2] = await testDb.asAdmin((admin) =>
      admin
        .insert(invoices)
        .values({
          tenantId: A.tenantId,
          number: "FAC-2026-00002",
          customerId: sc.customer.id,
          deliveryId: del.id,
          invoiceDate: "2026-10-18",
          dueDate: "2026-10-18",
          paymentTerms: "cash",
          subtotal: 45000n,
          tvaAmount: 0n,
          stampAmount: 0n,
          total: 45000n,
          tvaRateBp: 0,
          status: "issued",
        })
        .returning({ id: invoices.id })
    )
    expect(inv2).toBeDefined()
  })

  test("invoice amounts are frozen", async () => {
    const sc = await scenarioA(testDb)
    const [order] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesOrders)
        .values({
          tenantId: A.tenantId,
          number: "CMD-2026-FROZEN",
          customerId: sc.customer.id,
          orderDate: "2026-10-18",
          status: "confirmed",
        })
        .returning({ id: salesOrders.id })
    )
    if (!order) throw new Error("failed to insert order")

    const [del] = await testDb.asAdmin((admin) =>
      admin
        .insert(deliveries)
        .values({
          tenantId: A.tenantId,
          number: "BL-2026-FROZEN",
          orderId: order.id,
          deliveryDate: "2026-10-18",
          status: "dispatched",
          dispatchedAt: new Date(),
        })
        .returning({ id: deliveries.id })
    )
    if (!del) throw new Error("failed to insert delivery")

    const [inv] = await testDb.asAdmin((admin) =>
      admin
        .insert(invoices)
        .values({
          tenantId: A.tenantId,
          number: "FAC-2026-FROZEN",
          customerId: sc.customer.id,
          deliveryId: del.id,
          invoiceDate: "2026-10-18",
          dueDate: "2026-10-18",
          paymentTerms: "cash",
          subtotal: 100000n,
          tvaAmount: 0n,
          stampAmount: 0n,
          total: 100000n,
          tvaRateBp: 0,
          status: "issued",
        })
        .returning({ id: invoices.id })
    )
    if (!inv) throw new Error("failed to insert invoice")

    // UPDATE total refused
    let freezeError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin
          .update(invoices)
          .set({ total: 120000n })
          .where(eq(invoices.id, inv.id))
      )
    } catch (err) {
      freezeError = err
    }
    expect(freezeError).not.toBeNull()
    expect(errorMessage(freezeError)).toMatch(/invoice amounts are frozen/i)

    // UPDATE status -> cancelled accepted
    const [cancelledInv] = await testDb.asAdmin((admin) =>
      admin
        .update(invoices)
        .set({ status: "cancelled", cancelReason: "Annulation de test" })
        .where(eq(invoices.id, inv.id))
        .returning({ id: invoices.id, status: invoices.status })
    )
    expect(cancelledInv?.status).toBe("cancelled")

    // Cancellation is one-way
    let reopenError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin
          .update(invoices)
          .set({ status: "issued" })
          .where(eq(invoices.id, inv.id))
      )
    } catch (err) {
      reopenError = err
    }
    expect(reopenError).not.toBeNull()
    expect(errorMessage(reopenError)).toMatch(/invoice amounts are frozen/i)
  })

  test("return lines are frozen except the release", async () => {
    const sc = await scenarioA(testDb)
    const locQ = sc.batch.locations["Quarantaine"]
    if (!locQ) throw new Error("location not found")
    const [order] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesOrders)
        .values({
          tenantId: A.tenantId,
          number: "CMD-2026-RETI",
          customerId: sc.customer.id,
          orderDate: "2026-10-18",
          status: "confirmed",
        })
        .returning({ id: salesOrders.id })
    )
    if (!order) throw new Error("failed to insert order")
    const [item] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesItems)
        .values({
          tenantId: A.tenantId,
          orderId: order.id,
          position: 0,
          batchId: sc.batch.batchId,
          qty: 100,
          listPrice: 4500n,
          unitPrice: 4500n,
        })
        .returning({ id: salesItems.id })
    )
    if (!item) throw new Error("failed to insert item")
    const [del] = await testDb.asAdmin((admin) =>
      admin
        .insert(deliveries)
        .values({
          tenantId: A.tenantId,
          number: "BL-2026-RETI",
          orderId: order.id,
          deliveryDate: "2026-10-18",
          status: "dispatched",
          dispatchedAt: new Date(),
        })
        .returning({ id: deliveries.id })
    )
    if (!del) throw new Error("failed to insert delivery")
    const [delItem] = await testDb.asAdmin((admin) =>
      admin
        .insert(deliveryItems)
        .values({
          tenantId: A.tenantId,
          deliveryId: del.id,
          itemId: item.id,
          batchId: sc.batch.batchId,
          locationId: locQ,
          qty: 100,
        })
        .returning({ id: deliveryItems.id })
    )
    if (!delItem) throw new Error("failed to insert delivery item")
    const [ret] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesReturns)
        .values({
          tenantId: A.tenantId,
          deliveryId: del.id,
          customerId: sc.customer.id,
          returnDate: "2026-10-18",
          reason: "Contrôle",
          routing: "quality_review",
          creditAmount: 0n,
        })
        .returning({ id: salesReturns.id })
    )
    if (!ret) throw new Error("failed to insert return")
    const [retItem] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesReturnItems)
        .values({
          tenantId: A.tenantId,
          returnId: ret.id,
          deliveryItemId: delItem.id,
          batchId: sc.batch.batchId,
          locationId: locQ,
          qty: 10,
          unitPrice: 4500n,
        })
        .returning({ id: salesReturnItems.id })
    )
    if (!retItem) throw new Error("failed to insert return item")

    // Same delivery line twice in one return is refused by the unique index
    let duplicateError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin.insert(salesReturnItems).values({
          tenantId: A.tenantId,
          returnId: ret.id,
          deliveryItemId: delItem.id,
          batchId: sc.batch.batchId,
          locationId: locQ,
          qty: 5,
          unitPrice: 4500n,
        })
      )
    } catch (err) {
      duplicateError = err
    }
    expect(duplicateError).not.toBeNull()
    expect(errorMessage(duplicateError)).toMatch(/duplicate key|unique/i)

    let qtyError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.update(salesReturnItems).set({ qty: 9 }).where(eq(salesReturnItems.id, retItem.id))
      )
    } catch (err) {
      qtyError = err
    }
    expect(errorMessage(qtyError)).toMatch(/return item is frozen/i)

    let deleteError: unknown = null
    try {
      await runAsTenant(testDb.db, A, null, (tx) =>
        tx.delete(salesReturnItems).where(eq(salesReturnItems.id, retItem.id))
      )
    } catch (err) {
      deleteError = err
    }
    expect(errorMessage(deleteError)).toMatch(/return item is frozen/i)

    const [released] = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .update(salesReturnItems)
        .set({ releasedQty: 10 })
        .where(eq(salesReturnItems.id, retItem.id))
        .returning({ releasedQty: salesReturnItems.releasedQty })
    )
    expect(released?.releasedQty).toBe(10)
  })

  test("invoice total must add up", async () => {
    const sc = await scenarioA(testDb)
    const [order] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesOrders)
        .values({
          tenantId: A.tenantId,
          number: "CMD-2026-SUM",
          customerId: sc.customer.id,
          orderDate: "2026-10-18",
          status: "confirmed",
        })
        .returning({ id: salesOrders.id })
    )
    if (!order) throw new Error("failed to insert order")

    const [del] = await testDb.asAdmin((admin) =>
      admin
        .insert(deliveries)
        .values({
          tenantId: A.tenantId,
          number: "BL-2026-SUM",
          orderId: order.id,
          deliveryDate: "2026-10-18",
          status: "dispatched",
          dispatchedAt: new Date(),
        })
        .returning({ id: deliveries.id })
    )
    if (!del) throw new Error("failed to insert delivery")

    // Total does not equal subtotal + tva + stamp -> refused
    let sumError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin.insert(invoices).values({
          tenantId: A.tenantId,
          number: "FAC-2026-SUM-BAD",
          customerId: sc.customer.id,
          deliveryId: del.id,
          invoiceDate: "2026-10-18",
          dueDate: "2026-10-18",
          paymentTerms: "cash",
          subtotal: 10000n,
          tvaAmount: 900n,
          stampAmount: 100n,
          total: 12000n, // should be 11000n
          tvaRateBp: 900,
        })
      )
    } catch (err) {
      sumError = err
    }
    expect(sumError).not.toBeNull()
    expect(errorMessage(sumError)).toMatch(/invoices_total_sum_check|check/i)

    // Total matches -> accepted
    const [validInv] = await testDb.asAdmin((admin) =>
      admin
        .insert(invoices)
        .values({
          tenantId: A.tenantId,
          number: "FAC-2026-SUM-GOOD",
          customerId: sc.customer.id,
          deliveryId: del.id,
          invoiceDate: "2026-10-18",
          dueDate: "2026-10-18",
          paymentTerms: "cash",
          subtotal: 10000n,
          tvaAmount: 900n,
          stampAmount: 100n,
          total: 11000n,
          tvaRateBp: 900,
        })
        .returning({ id: invoices.id })
    )
    expect(validInv).toBeDefined()
  })

  test("dispatched cost snapshot is frozen", async () => {
    const sc = await scenarioA(testDb)
    const locId = sc.batch.locations["Planche A"]
    if (!locId) throw new Error("Planche A location not found")
    const locBId = sc.batch.locations["Planche B"]
    if (!locBId) throw new Error("Planche B location not found")

    const [order] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesOrders)
        .values({
          tenantId: A.tenantId,
          number: "CMD-2026-SNAP",
          customerId: sc.customer.id,
          orderDate: "2026-10-18",
          status: "confirmed",
        })
        .returning({ id: salesOrders.id })
    )
    if (!order) throw new Error("failed to insert order")

    const [item] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesItems)
        .values({
          tenantId: A.tenantId,
          orderId: order.id,
          position: 0,
          batchId: sc.batch.batchId,
          qty: 50,
          unitPrice: 4500n,
        })
        .returning({ id: salesItems.id })
    )
    if (!item) throw new Error("failed to insert sales item")

    const [del] = await testDb.asAdmin((admin) =>
      admin
        .insert(deliveries)
        .values({
          tenantId: A.tenantId,
          number: "BL-2026-SNAP",
          orderId: order.id,
          deliveryDate: "2026-10-18",
          status: "dispatched",
          dispatchedAt: new Date(),
        })
        .returning({ id: deliveries.id })
    )
    if (!del) throw new Error("failed to insert delivery")

    const [dispatchedItem] = await testDb.asAdmin((admin) =>
      admin
        .insert(deliveryItems)
        .values({
          tenantId: A.tenantId,
          deliveryId: del.id,
          itemId: item.id,
          batchId: sc.batch.batchId,
          locationId: locId,
          qty: 25,
          unitCostSnapshot: 1282n,
          returnedQty: 0,
        })
        .returning({ id: deliveryItems.id })
    )
    if (!dispatchedItem) throw new Error("failed to insert delivery item")

    // UPDATE snapshot refused
    let updateSnapshotError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin
          .update(deliveryItems)
          .set({ unitCostSnapshot: 1500n })
          .where(eq(deliveryItems.id, dispatchedItem.id))
      )
    } catch (err) {
      updateSnapshotError = err
    }
    expect(updateSnapshotError).not.toBeNull()
    expect(errorMessage(updateSnapshotError)).toMatch(/delivery item is frozen/i)

    // DELETE refused
    let deleteDispatchedError: unknown = null
    try {
      await testDb.asAdmin((admin) =>
        admin
          .delete(deliveryItems)
          .where(eq(deliveryItems.id, dispatchedItem.id))
      )
    } catch (err) {
      deleteDispatchedError = err
    }
    expect(deleteDispatchedError).not.toBeNull()
    expect(errorMessage(deleteDispatchedError)).toMatch(/delivery item is frozen/i)

    // UPDATE returned_qty accepted
    const [updatedReturned] = await testDb.asAdmin((admin) =>
      admin
        .update(deliveryItems)
        .set({ returnedQty: 5 })
        .where(eq(deliveryItems.id, dispatchedItem.id))
        .returning({ id: deliveryItems.id, returnedQty: deliveryItems.returnedQty })
    )
    expect(updatedReturned?.returnedQty).toBe(5)

    // Draft item without snapshot can be deleted
    const [draftItem] = await testDb.asAdmin((admin) =>
      admin
        .insert(deliveryItems)
        .values({
          tenantId: A.tenantId,
          deliveryId: del.id,
          itemId: item.id,
          batchId: sc.batch.batchId,
          locationId: locBId,
          qty: 10,
          unitCostSnapshot: null,
          returnedQty: 0,
        })
        .returning({ id: deliveryItems.id })
    )
    if (!draftItem) throw new Error("failed to insert draft delivery item")

    await testDb.asAdmin((admin) =>
      admin
        .delete(deliveryItems)
        .where(eq(deliveryItems.id, draftItem.id))
    )
    const remaining = await testDb.asAdmin((admin) =>
      admin
        .select({ id: deliveryItems.id })
        .from(deliveryItems)
        .where(eq(deliveryItems.id, draftItem.id))
    )
    expect(remaining).toEqual([])
  })

  test("fixtures give the requested unit cost", async () => {
    // With unit cost and quality check: getBatchUnitCost returns 1 282n
    const batchWithCost = await seedReadyBatch(testDb, A, {
      number: "NUR-COST-TEST-1",
      unitCostPerHealthy: 1282n,
      cells: [
        { locationName: "Planche 1", onHand: 1000 },
        { locationName: "Planche 2", onHand: 1000 },
      ],
    })

    const unitCost = await runAsTenant(testDb.db, A, null, (tx) =>
      getBatchUnitCost(tx, A, batchWithCost.batchId)
    )
    expect(unitCost).toBe(1282n)

    // Without quality check: getBatchUnitCost returns null
    const batchWithoutQuality = await seedReadyBatch(testDb, A, {
      number: "NUR-COST-TEST-2",
      unitCostPerHealthy: 1282n,
      withoutQualityCheck: true,
      cells: [
        { locationName: "Planche 3", onHand: 500 },
      ],
    })

    const nullUnitCost = await runAsTenant(testDb.db, A, null, (tx) =>
      getBatchUnitCost(tx, A, batchWithoutQuality.batchId)
    )
    expect(nullUnitCost).toBeNull()
  })
})
