import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest"
import { eq } from "drizzle-orm"

import { ValidationError } from "@workspace/domain"

import { createTestDb } from "../client.ts"
import {
  customerPayments,
  invoices,
  paymentAllocations,
} from "../schema.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"
import {
  listPayments,
  previewAllocation,
  recordPayment,
  reversePayment,
} from "./payments.ts"
import {
  InvoiceCancelledError,
  InvoiceMismatchError,
  loadCustomerBalances,
  loadInvoiceAllocated,
  PaymentAlreadyReversedError,
  PaymentCannotReverseReversalError,
  PaymentNotFoundError,
} from "./shared.ts"
import {
  scenarioA,
  seedConfirmedOrder,
  seedCustomer,
  seedDispatchedDelivery,
  seedIssuedInvoice,
  type ScenarioAContext,
} from "./test-fixtures.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let actors: ScenarioAContext
let A: TenantContext
let B: TenantContext
let sales: TenantContext
let accountant: TenantContext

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
  accountant = base.accountant
})

afterEach(async () => {
  await testDb.close()
})

async function setupOrderDeliveryAndInvoice(options?: {
  deliveryNumber?: string
  invoiceNumber?: string
  invoiceDate?: string
  total?: bigint
  subtotal?: bigint
  stampAmount?: bigint
}) {
  const locA = actors.batch.locations["Planche A"]
  const locB = actors.batch.locations["Planche B"]
  if (!locA || !locB) throw new Error("locations not found")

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

  const firstItemId = itemIds[0]
  if (!firstItemId) throw new Error("sales item not found")

  const { deliveryId } = await seedDispatchedDelivery(testDb, A, {
    orderId,
    number: options?.deliveryNumber ?? "BL-2026-00001",
    date: options?.invoiceDate ?? "2026-12-01",
    items: [
      {
        itemId: firstItemId,
        locationId: locA,
        qty: 2500,
        unitCost: 1282n,
      },
    ],
  })

  const subtotal = options?.subtotal ?? 11250000n
  const stampAmount = options?.stampAmount ?? 112500n
  const total = options?.total ?? 11362500n

  const invoiceId = await seedIssuedInvoice(testDb, A, {
    deliveryId,
    number: options?.invoiceNumber ?? "FAC-2026-00001",
    paymentTerms: "cash",
    invoiceDate: options?.invoiceDate ?? "2026-12-01",
    totals: {
      subtotal,
      tvaAmount: 0n,
      stampAmount,
      total,
    },
  })

  return { orderId, deliveryId, invoiceId, itemId: firstItemId }
}

describe("DB — customer payments", () => {
  test("bank payment partially pays the invoice", async () => {
    const { invoiceId } = await setupOrderDeliveryAndInvoice()

    const payment = await recordPayment(testDb.db, accountant, {
      customerId: actors.customer.id,
      payDate: "2026-12-02",
      amount: "60 000,00",
      method: "bank",
      reference: "VIR 4471",
    })

    expect(payment.amount).toBe(6000000n)
    expect(payment.method).toBe("bank")
    expect(payment.reference).toBe("VIR 4471")
    expect(payment.allocations).toHaveLength(1)
    expect(payment.allocations[0]?.invoiceId).toBe(invoiceId)
    expect(payment.allocations[0]?.invoiceNumber).toBe("FAC-2026-00001")
    expect(payment.allocations[0]?.amount).toBe(6000000n)
    expect(payment.unallocated).toBe(0n)

    const allocatedMap = await runAsTenant(testDb.db, A, null, (tx) =>
      loadInvoiceAllocated(tx, A, [invoiceId])
    )
    expect(allocatedMap.get(invoiceId)).toBe(6000000n)

    const balanceMap = await runAsTenant(testDb.db, A, null, (tx) =>
      loadCustomerBalances(tx, A, [actors.customer.id])
    )
    const custBal = balanceMap.get(actors.customer.id)
    expect(custBal?.invoiced).toBe(11362500n)
    expect(custBal?.netPaid).toBe(6000000n)
    expect(custBal?.balance).toBe(5362500n)
  })

  test("payment goes to the oldest unpaid first", async () => {
    const { orderId, itemId, invoiceId: fac1Id } = await setupOrderDeliveryAndInvoice()

    const locB = actors.batch.locations["Planche B"]
    if (!locB) throw new Error("location Planche B not found")

    const { deliveryId: del2Id } = await seedDispatchedDelivery(testDb, A, {
      orderId,
      number: "BL-2026-00002",
      date: "2026-12-05",
      items: [
        {
          itemId,
          locationId: locB,
          qty: 1500,
          unitCost: 1282n,
        },
      ],
    })

    const fac2Id = await seedIssuedInvoice(testDb, A, {
      deliveryId: del2Id,
      number: "FAC-2026-00002",
      paymentTerms: "cash",
      invoiceDate: "2026-12-05",
      totals: {
        subtotal: 6750000n,
        tvaAmount: 0n,
        stampAmount: 67500n,
        total: 6817500n,
      },
    })

    const preview = await previewAllocation(testDb.db, accountant, {
      customerId: actors.customer.id,
      amount: "150 000,00",
    })
    expect(preview.allocations).toHaveLength(2)
    expect(preview.allocations[0]?.invoiceId).toBe(fac1Id)
    expect(preview.allocations[0]?.amount).toBe(11362500n)
    expect(preview.allocations[1]?.invoiceId).toBe(fac2Id)
    expect(preview.allocations[1]?.amount).toBe(3637500n)
    expect(preview.unallocated).toBe(0n)

    const pay1 = await recordPayment(testDb.db, accountant, {
      customerId: actors.customer.id,
      payDate: "2026-12-06",
      amount: "150 000,00",
      method: "bank",
    })

    expect(pay1.allocations).toHaveLength(2)
    expect(pay1.allocations[0]?.invoiceId).toBe(fac1Id)
    expect(pay1.allocations[0]?.amount).toBe(11362500n)
    expect(pay1.allocations[1]?.invoiceId).toBe(fac2Id)
    expect(pay1.allocations[1]?.amount).toBe(3637500n)
    expect(pay1.unallocated).toBe(0n)

    const customer2 = await seedCustomer(testDb, A, {
      name: "Direction des forêts Médéa",
      segment: "administration",
    })

    const locA = actors.batch.locations["Planche A"]
    if (!locA) throw new Error("location Planche A not found")

    const { orderId: order2Id, itemIds: item2Ids } = await seedConfirmedOrder(testDb, A, {
      customerId: customer2.id,
      number: "CMD-2026-00002",
      lines: [
        {
          batchId: actors.batch.batchId,
          qty: 4000,
          unitPrice: 4500n,
          reserve: [
            { locationId: locA, qty: 500 },
            { locationId: locB, qty: 700 },
          ],
        },
      ],
    })

    const item2Id = item2Ids[0]
    if (!item2Id) throw new Error("item not found")

    const { deliveryId: delFresh1 } = await seedDispatchedDelivery(testDb, A, {
      orderId: order2Id,
      number: "BL-2026-00003",
      date: "2026-12-01",
      // Only 1 200 plants are left in batch A (500 @ A, 700 @ B): the deliveries
      // ship those, the invoices are seeded with the plan's amounts.
      items: [{ itemId: item2Id, locationId: locA, qty: 500, unitCost: 1282n }],
    })
    const invFresh1 = await seedIssuedInvoice(testDb, A, {
      deliveryId: delFresh1,
      number: "FAC-2026-00003",
      paymentTerms: "cash",
      invoiceDate: "2026-12-01",
      totals: { subtotal: 11250000n, tvaAmount: 0n, stampAmount: 112500n, total: 11362500n },
    })

    const { deliveryId: delFresh2 } = await seedDispatchedDelivery(testDb, A, {
      orderId: order2Id,
      number: "BL-2026-00004",
      date: "2026-12-05",
      items: [{ itemId: item2Id, locationId: locB, qty: 700, unitCost: 1282n }],
    })
    const invFresh2 = await seedIssuedInvoice(testDb, A, {
      deliveryId: delFresh2,
      number: "FAC-2026-00004",
      paymentTerms: "cash",
      invoiceDate: "2026-12-05",
      totals: { subtotal: 6750000n, tvaAmount: 0n, stampAmount: 67500n, total: 6817500n },
    })

    const pay2 = await recordPayment(testDb.db, accountant, {
      customerId: customer2.id,
      payDate: "2026-12-07",
      amount: "200 000,00",
      method: "bank",
    })

    expect(pay2.allocations).toHaveLength(2)
    expect(pay2.allocations[0]?.invoiceId).toBe(invFresh1)
    expect(pay2.allocations[0]?.amount).toBe(11362500n)
    expect(pay2.allocations[1]?.invoiceId).toBe(invFresh2)
    expect(pay2.allocations[1]?.amount).toBe(6817500n)
    expect(pay2.unallocated).toBe(1820000n)

    const bal2 = await runAsTenant(testDb.db, A, null, (tx) =>
      loadCustomerBalances(tx, A, [customer2.id])
    )
    const c2Bal = bal2.get(customer2.id)
    expect(c2Bal?.invoiced).toBe(18180000n)
    expect(c2Bal?.netPaid).toBe(20000000n)
    expect(c2Bal?.balance).toBe(-1820000n)
  })

  test("allocation above the open amount refused", async () => {
    const { invoiceId } = await setupOrderDeliveryAndInvoice()

    await expect(
      recordPayment(testDb.db, accountant, {
        customerId: actors.customer.id,
        payDate: "2026-12-02",
        amount: "120 000,00",
        method: "cash",
        allocations: [{ invoiceId, amount: 11362501n }],
      })
    ).rejects.toThrow(ValidationError)

    try {
      await recordPayment(testDb.db, accountant, {
        customerId: actors.customer.id,
        payDate: "2026-12-02",
        amount: "120 000,00",
        method: "cash",
        allocations: [{ invoiceId, amount: 11362501n }],
      })
    } catch (err) {
      const valErr = err as ValidationError
      expect(valErr.fieldErrors["allocations.0.amount"]).toBe("errors.payment.overAllocated")
      expect(valErr.params?.max).toBe(11362500)
    }
  })

  test("allocations above the payment refused", async () => {
    const { invoiceId } = await setupOrderDeliveryAndInvoice()

    try {
      await recordPayment(testDb.db, accountant, {
        customerId: actors.customer.id,
        payDate: "2026-12-02",
        amount: "50 000,00",
        method: "cash",
        allocations: [{ invoiceId, amount: "60 000,00" }],
      })
      expect.unreachable("should have thrown")
    } catch (err) {
      const valErr = err as ValidationError
      expect(valErr.fieldErrors["allocations.0.amount"]).toBe("errors.payment.overAllocated")
      expect(valErr.params?.max).toBe(5000000)
    }
  })

  test("invoice of another customer refused", async () => {
    const { invoiceId: invOfCustomer1 } = await setupOrderDeliveryAndInvoice()

    const customer2 = await seedCustomer(testDb, A, {
      name: "Client Deux",
      segment: "individual",
    })

    await expect(
      recordPayment(testDb.db, accountant, {
        customerId: customer2.id,
        payDate: "2026-12-02",
        amount: "10 000,00",
        method: "cash",
        allocations: [{ invoiceId: invOfCustomer1, amount: "10 000,00" }],
      })
    ).rejects.toThrow(InvoiceMismatchError)
  })

  test("cancelled invoice cannot receive payment", async () => {
    const { invoiceId } = await setupOrderDeliveryAndInvoice()

    await testDb.asAdmin((admin) =>
      admin
        .update(invoices)
        .set({ status: "cancelled", cancelReason: "Annulation pour test" })
        .where(eq(invoices.id, invoiceId))
    )

    await expect(
      recordPayment(testDb.db, accountant, {
        customerId: actors.customer.id,
        payDate: "2026-12-02",
        amount: "50 000,00",
        method: "cash",
        allocations: [{ invoiceId, amount: "50 000,00" }],
      })
    ).rejects.toThrow(InvoiceCancelledError)
  })

  test("reversal frees the invoice", async () => {
    const { invoiceId } = await setupOrderDeliveryAndInvoice()

    const payment = await recordPayment(testDb.db, accountant, {
      customerId: actors.customer.id,
      payDate: "2026-12-02",
      amount: "60 000,00",
      method: "bank",
    })

    const reversal = await reversePayment(testDb.db, accountant, {
      paymentId: payment.id,
      reason: "chèque rejeté",
    })

    expect(reversal.reversesId).toBe(payment.id)
    expect(reversal.reason).toBe("chèque rejeté")
    expect(reversal.amount).toBe(6000000n)
    expect(reversal.allocations).toEqual([])

    const allocatedMap = await runAsTenant(testDb.db, A, null, (tx) =>
      loadInvoiceAllocated(tx, A, [invoiceId])
    )
    expect(allocatedMap.get(invoiceId)).toBe(0n)

    const balanceMap = await runAsTenant(testDb.db, A, null, (tx) =>
      loadCustomerBalances(tx, A, [actors.customer.id])
    )
    const custBal = balanceMap.get(actors.customer.id)
    expect(custBal?.balance).toBe(11362500n)

    await expect(
      reversePayment(testDb.db, accountant, {
        paymentId: payment.id,
        reason: "deuxième tentative",
      })
    ).rejects.toThrow(PaymentAlreadyReversedError)

    await expect(
      reversePayment(testDb.db, accountant, {
        paymentId: reversal.id,
        reason: "annuler l'annulation",
      })
    ).rejects.toThrow(PaymentCannotReverseReversalError)
  })

  test("same request id records one payment", async () => {
    await setupOrderDeliveryAndInvoice()
    const requestId = crypto.randomUUID()

    const pay1 = await recordPayment(testDb.db, accountant, {
      customerId: actors.customer.id,
      payDate: "2026-12-02",
      amount: "60 000,00",
      method: "bank",
      requestId,
    })

    const pay2 = await recordPayment(testDb.db, accountant, {
      customerId: actors.customer.id,
      payDate: "2026-12-02",
      amount: "60 000,00",
      method: "bank",
      requestId,
    })

    expect(pay1.id).toBe(pay2.id)

    const allPayments = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(customerPayments)
        .where(eq(customerPayments.tenantId, A.tenantId))
    )
    expect(allPayments).toHaveLength(1)

    const allAllocations = await runAsTenant(testDb.db, A, null, (tx) =>
      tx
        .select()
        .from(paymentAllocations)
        .where(eq(paymentAllocations.tenantId, A.tenantId))
    )
    expect(allAllocations).toHaveLength(1)
  })

  test("payments need finance permission", async () => {
    await setupOrderDeliveryAndInvoice()

    await expect(
      recordPayment(testDb.db, sales, {
        customerId: actors.customer.id,
        payDate: "2026-12-02",
        amount: "60 000,00",
        method: "cash",
      })
    ).rejects.toThrow(PermissionDeniedError)

    const ok = await recordPayment(testDb.db, accountant, {
      customerId: actors.customer.id,
      payDate: "2026-12-02",
      amount: "60 000,00",
      method: "cash",
    })
    expect(ok.amount).toBe(6000000n)
  })

  test("tenant B cannot see tenant A payments", async () => {
    await setupOrderDeliveryAndInvoice()

    const pay = await recordPayment(testDb.db, accountant, {
      customerId: actors.customer.id,
      payDate: "2026-12-02",
      amount: "60 000,00",
      method: "cash",
    })

    const bList = await listPayments(testDb.db, B)
    expect(bList).toEqual([])

    const aList = await listPayments(testDb.db, accountant)
    expect(aList).toHaveLength(1)
    expect(aList[0]?.createdByName).toBeNull()

    await expect(
      reversePayment(testDb.db, B, {
        paymentId: pay.id,
        reason: "chèque rejeté",
      })
    ).rejects.toThrow(PaymentNotFoundError)
  })
})
