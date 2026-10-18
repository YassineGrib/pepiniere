import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"

import { createTestDb } from "../client.ts"
import { customerPayments, deliveries } from "../schema.ts"
import { PermissionDeniedError } from "../tenant.ts"
import { updatePolicy } from "../settings/policies.ts"
import {
  DeliveryNotDispatchedError,
  InvoiceExistsError,
  InvoiceHasPaymentsError,
  InvoiceNotFoundError,
} from "./shared.ts"
import {
  scenarioA,
  seedConfirmedOrder,
  seedDispatchedDelivery,
  seedPayment,
} from "./test-fixtures.ts"
import {
  cancelInvoice,
  getInvoice,
  getInvoicePrint,
  issueInvoice,
  listInvoices,
} from "./invoices.ts"

describe("invoices repository", () => {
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

  async function seedOrderAndDispatchedDelivery() {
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

    const { deliveryId } = await seedDispatchedDelivery(testDb, sA.A, {
      orderId,
      number: "BL-2026-00001",
      date: "2026-12-01",
      items: [{ itemId, locationId: locA, qty: 2500, unitCost: 1282n }],
    })

    return { orderId, itemId, deliveryId }
  }

  test("cash invoice with 1 % stamp", async () => {
    await updatePolicy(testDb.db, sA.A, "sales.stamp_duty", {
      enabled: true,
      rateBp: 100,
      minCentimes: 500,
      maxCentimes: 1_000_000,
    })

    const { deliveryId } = await seedOrderAndDispatchedDelivery()

    // Invoiced on the frozen "today" (2026-12-15) so the cash due date is not past
    const inv = await issueInvoice(testDb.db, sA.A, {
      deliveryId,
      invoiceDate: "2026-12-15",
      paymentTerms: "cash",
    })

    expect(inv.number).toBe("FAC-2026-00001")
    expect(inv.subtotal).toBe(11250000n)
    expect(inv.tvaAmount).toBe(0n)
    expect(inv.stampAmount).toBe(112500n)
    expect(inv.total).toBe(11362500n)
    expect(inv.dueDate).toBe("2026-12-15")
    expect(inv.status).toBe("issued")
    expect(inv.state).toBe("unpaid")
  })

  test("TVA 9 % then stamp", async () => {
    await updatePolicy(testDb.db, sA.A, "sales.tva_rate_bp", 900)
    await updatePolicy(testDb.db, sA.A, "sales.stamp_duty", {
      enabled: true,
      rateBp: 100,
      minCentimes: 500,
      maxCentimes: 1_000_000,
    })

    const { deliveryId } = await seedOrderAndDispatchedDelivery()

    const inv = await issueInvoice(testDb.db, sA.A, {
      deliveryId,
      invoiceDate: "2026-12-01",
      paymentTerms: "cash",
    })

    expect(inv.subtotal).toBe(11250000n)
    expect(inv.tvaAmount).toBe(1012500n)
    expect(inv.stampAmount).toBe(122625n)
    expect(inv.total).toBe(12385125n)
  })

  test("credit invoice has no stamp and a due date", async () => {
    await updatePolicy(testDb.db, sA.A, "sales.stamp_duty", {
      enabled: true,
      rateBp: 100,
      minCentimes: 500,
      maxCentimes: 1_000_000,
    })

    const { deliveryId } = await seedOrderAndDispatchedDelivery()

    // Due date before invoice date refused
    await expect(
      issueInvoice(testDb.db, sA.A, {
        deliveryId,
        invoiceDate: "2026-12-01",
        paymentTerms: "credit",
        dueDate: "2026-11-30",
      })
    ).rejects.toMatchObject({
      fieldErrors: { dueDate: "errors.field.range" },
    })

    // Valid credit invoice: stamp is 0n
    const inv = await issueInvoice(testDb.db, sA.A, {
      deliveryId,
      invoiceDate: "2026-12-01",
      paymentTerms: "credit",
      dueDate: "2026-12-31",
    })
    expect(inv.stampAmount).toBe(0n)
    expect(inv.total).toBe(11250000n)
    expect(inv.dueDate).toBe("2026-12-31")
  })

  test("one invoice per delivery", async () => {
    const { deliveryId } = await seedOrderAndDispatchedDelivery()

    const inv1 = await issueInvoice(testDb.db, sA.A, {
      deliveryId,
      invoiceDate: "2026-12-01",
      paymentTerms: "cash",
    })
    expect(inv1.number).toBe("FAC-2026-00001")

    // Second invoice on the same delivery refused
    await expect(
      issueInvoice(testDb.db, sA.A, {
        deliveryId,
        invoiceDate: "2026-12-01",
        paymentTerms: "cash",
      })
    ).rejects.toBeInstanceOf(InvoiceExistsError)

    // Cancel invoice 1
    await cancelInvoice(testDb.db, sA.A, inv1.id, {
      reason: "erreur de conditions",
    })

    // Now a new invoice can be issued, gets next number
    const inv2 = await issueInvoice(testDb.db, sA.A, {
      deliveryId,
      invoiceDate: "2026-12-01",
      paymentTerms: "cash",
    })
    expect(inv2.number).toBe("FAC-2026-00002")
  })

  test("undispatched delivery cannot be invoiced", async () => {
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

    // Create a draft delivery directly
    const [del] = await testDb.asAdmin((admin) =>
      admin
        .insert(deliveries)
        .values({
          tenantId: sA.A.tenantId,
          number: "BL-2026-DRAFT",
          orderId,
          deliveryDate: "2026-12-01",
          status: "draft",
        })
        .returning()
    )
    if (!del) throw new Error("No del")

    await expect(
      issueInvoice(testDb.db, sA.A, {
        deliveryId: del.id,
        invoiceDate: "2026-12-01",
        paymentTerms: "cash",
      })
    ).rejects.toBeInstanceOf(DeliveryNotDispatchedError)
  })

  test("invoice with payments cannot be cancelled", async () => {
    const { orderId, itemId, deliveryId } = await seedOrderAndDispatchedDelivery()

    const inv = await issueInvoice(testDb.db, sA.A, {
      deliveryId,
      invoiceDate: "2026-12-01",
      paymentTerms: "cash",
    })

    // Seed payment with allocation
    const paymentId = await seedPayment(testDb, sA.A, {
      customerId: sA.customer.id,
      amount: 6000000n,
      allocations: [{ invoiceId: inv.id, amount: 6000000n }],
    })

    // Cannot cancel invoice with payments
    await expect(
      cancelInvoice(testDb.db, sA.A, inv.id, { reason: "Annulation" })
    ).rejects.toBeInstanceOf(InvoiceHasPaymentsError)

    // Reverse the payment
    await testDb.asAdmin((admin) =>
      admin.insert(customerPayments).values({
        tenantId: sA.A.tenantId,
        customerId: sA.customer.id,
        payDate: "2026-12-02",
        amount: 6000000n,
        method: "bank",
        reversesId: paymentId,
        reason: "Rejet de virement",
      })
    )

    // With the payment reversed, invoice cancellation succeeds
    const cancelled = await cancelInvoice(testDb.db, sA.A, inv.id, {
      reason: "Client a changé d'avis",
    })
    expect(cancelled.status).toBe("cancelled")
    expect(cancelled.cancelReason).toBe("Client a changé d'avis")

    // Also verify with seedPayment reversed: true (second delivery of the same
    // order, from the 500 still reserved on Planche A)
    const { deliveryId: d2 } = await seedDispatchedDelivery(testDb, sA.A, {
      orderId,
      number: "BL-2026-00002",
      date: "2026-12-02",
      items: [
        {
          itemId,
          locationId: sA.batch.locations["Planche A"] ?? "",
          qty: 500,
          unitCost: 1282n,
        },
      ],
    })
    const inv2 = await issueInvoice(testDb.db, sA.A, {
      deliveryId: d2,
      invoiceDate: "2026-12-01",
      paymentTerms: "cash",
    })

    await seedPayment(testDb, sA.A, {
      customerId: sA.customer.id,
      amount: 6000000n,
      allocations: [{ invoiceId: inv2.id, amount: 6000000n }],
      reversed: true,
    })

    const cancelled2 = await cancelInvoice(testDb.db, sA.A, inv2.id, {
      reason: "Paiement d'avance annulé",
    })
    expect(cancelled2.status).toBe("cancelled")
  })

  test("rates and header are snapshots", async () => {
    await updatePolicy(
      testDb.db,
      sA.A,
      "sales.invoice_header",
      "NIF 000016001234567 — RC 16/00-1234567B"
    )
    await updatePolicy(testDb.db, sA.A, "sales.tva_rate_bp", 900)

    const { deliveryId } = await seedOrderAndDispatchedDelivery()

    const inv = await issueInvoice(testDb.db, sA.A, {
      deliveryId,
      invoiceDate: "2026-12-01",
      paymentTerms: "cash",
    })
    expect(inv.headerText).toBe("NIF 000016001234567 — RC 16/00-1234567B")
    expect(inv.tvaRateBp).toBe(900)

    // Change policies after issue
    await updatePolicy(testDb.db, sA.A, "sales.invoice_header", "Autre en-tête")
    await updatePolicy(testDb.db, sA.A, "sales.tva_rate_bp", 1900)

    const reloaded = await getInvoice(testDb.db, sA.A, inv.id)
    expect(reloaded.headerText).toBe("NIF 000016001234567 — RC 16/00-1234567B")
    expect(reloaded.tvaRateBp).toBe(900)
  })

  test("invoice state is derived", async () => {
    await updatePolicy(testDb.db, sA.A, "sales.stamp_duty", {
      enabled: true,
      rateBp: 100,
      minCentimes: 500,
      maxCentimes: 1_000_000,
    })
    const { deliveryId } = await seedOrderAndDispatchedDelivery()

    // Invoiced on the frozen "today" (2026-12-15): not overdue yet
    const inv = await issueInvoice(testDb.db, sA.A, {
      deliveryId,
      invoiceDate: "2026-12-15",
      paymentTerms: "cash",
    })
    expect(inv.total).toBe(11362500n)

    // Allocate 6 000 000n
    await seedPayment(testDb, sA.A, {
      customerId: sA.customer.id,
      amount: 6000000n,
      allocations: [{ invoiceId: inv.id, amount: 6000000n }],
    })

    const reloaded = await getInvoice(testDb.db, sA.A, inv.id)
    expect(reloaded.state).toBe("partially_paid")
    expect(reloaded.allocated).toBe(6000000n)
    expect(reloaded.open).toBe(5362500n) // 11 362 500 - 6 000 000
  })

  test("sales issues, accountant cancels", async () => {
    const { deliveryId } = await seedOrderAndDispatchedDelivery()

    // Sales role issues ok
    const inv = await issueInvoice(testDb.db, sA.sales, {
      deliveryId,
      invoiceDate: "2026-12-01",
      paymentTerms: "cash",
    })
    expect(inv.status).toBe("issued")

    // Sales role tries to cancel -> PermissionDeniedError reports.view.finance
    await expect(
      cancelInvoice(testDb.db, sA.sales, inv.id, { reason: "Annulation" })
    ).rejects.toBeInstanceOf(PermissionDeniedError)

    // Accountant cancels ok
    const cancelled = await cancelInvoice(testDb.db, sA.accountant, inv.id, {
      reason: "Annulation comptable",
    })
    expect(cancelled.status).toBe("cancelled")
  })

  test("tenant B cannot see tenant A invoices", async () => {
    const { deliveryId } = await seedOrderAndDispatchedDelivery()

    const inv = await issueInvoice(testDb.db, sA.A, {
      deliveryId,
      invoiceDate: "2026-12-01",
      paymentTerms: "cash",
    })

    await expect(
      getInvoice(testDb.db, sA.B, inv.id)
    ).rejects.toBeInstanceOf(InvoiceNotFoundError)
  })

  test("lists invoices and filters by customer and state", async () => {
    const { deliveryId } = await seedOrderAndDispatchedDelivery()

    const inv = await issueInvoice(testDb.db, sA.A, {
      deliveryId,
      invoiceDate: "2026-12-01",
      paymentTerms: "cash",
    })

    const list = await listInvoices(testDb.db, sA.A, { customerId: sA.customer.id })
    expect(list.some((i) => i.id === inv.id)).toBe(true)

    const listPaid = await listInvoices(testDb.db, sA.A, { state: "paid" })
    expect(listPaid.some((i) => i.id === inv.id)).toBe(false)
  })

  test("prints invoice with tenant name", async () => {
    const { deliveryId } = await seedOrderAndDispatchedDelivery()

    const inv = await issueInvoice(testDb.db, sA.A, {
      deliveryId,
      invoiceDate: "2026-12-01",
      paymentTerms: "cash",
    })

    const printDoc = await getInvoicePrint(testDb.db, sA.A, inv.id)
    expect(printDoc.tenantName).toBe("Pépinière A")
    expect(printDoc.number).toBe(inv.number)
  })
})
