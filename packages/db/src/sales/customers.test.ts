import { afterEach, beforeEach, describe, expect, test } from "vitest"

import { createTestDb } from "../client.ts"
import { deliveries, salesOrders, salesReturns } from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import {
  createCustomer,
  getCustomer,
} from "./customers.ts"
import {
  CustomerNameTakenError,
  CustomerNotFoundError,
} from "./shared.ts"
import {
  seedIssuedInvoice,
  seedPayment,
  seedSalesTenant,
} from "./test-fixtures.ts"

let testDb: Awaited<ReturnType<typeof createTestDb>>
let A: TenantContext
let B: TenantContext
let stockManager: TenantContext

beforeEach(async () => {
  testDb = await createTestDb()
  const contexts = await seedSalesTenant(testDb)
  A = contexts.A
  B = contexts.B
  stockManager = contexts.stockManager
})

afterEach(async () => {
  await testDb.close()
})

describe("sales customers repository", () => {
  test("creates a customer with a credit limit", async () => {
    const customer = await createCustomer(testDb.db, A, {
      name: "Coopérative El Feth",
      segment: "contractor",
      creditLimit: "100 000,00",
      phone: "+213 555 12 34 56",
      wilaya: "Blida",
      notes: "Client régulier",
    })

    expect(customer.id).toBeDefined()
    expect(customer.name).toBe("Coopérative El Feth")
    expect(customer.segment).toBe("contractor")
    expect(customer.creditLimit).toBe(10_000_000n)
    expect(customer.active).toBe(true)
    expect(customer.phone).toBe("+213 555 12 34 56")
    expect(customer.wilaya).toBe("Blida")
  })

  test("customer name is unique ignoring case", async () => {
    await createCustomer(testDb.db, A, {
      name: "Conservation des forêts de Blida",
      segment: "administration",
    })

    await expect(
      createCustomer(testDb.db, A, {
        name: "CONSERVATION DES FORÊTS DE BLIDA",
        segment: "administration",
      })
    ).rejects.toThrow(CustomerNameTakenError)
  })

  test("customer balance starts at zero", async () => {
    const customer = await createCustomer(testDb.db, A, {
      name: "Nouveau Client",
      segment: "individual",
    })

    const detail = await getCustomer(testDb.db, A, customer.id)
    expect(detail.balance.invoiced).toBe(0n)
    expect(detail.balance.netPaid).toBe(0n)
    expect(detail.balance.credits).toBe(0n)
    expect(detail.balance.balance).toBe(0n)
    expect(detail.invoices).toEqual([])
    expect(detail.payments).toEqual([])
    expect(detail.returns).toEqual([])
    expect(detail.orders).toEqual([])
  })

  test("customer detail shows invoices, payments and returns", async () => {
    const customer = await createCustomer(testDb.db, A, {
      name: "Client Polyvalent",
      segment: "contractor",
    })

    // Seed order & delivery via asAdmin
    const [order] = await testDb.asAdmin((admin) =>
      admin
        .insert(salesOrders)
        .values({
          tenantId: A.tenantId,
          number: "CMD-2026-DET",
          customerId: customer.id,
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
          number: "BL-2026-DET",
          orderId: order.id,
          deliveryDate: "2026-10-18",
          status: "dispatched",
          dispatchedAt: new Date(),
        })
        .returning({ id: deliveries.id })
    )
    if (!del) throw new Error("failed to insert delivery")

    // Seed invoice 11 362 500n
    const invoiceId = await seedIssuedInvoice(testDb, A, {
      deliveryId: del.id,
      number: "FAC-2026-DET",
      paymentTerms: "cash",
      invoiceDate: "2026-10-18",
      totals: {
        subtotal: 11_250_000n,
        tvaAmount: 0n,
        stampAmount: 112_500n,
        total: 11_362_500n,
      },
    })

    // Seed payment 6 000 000n allocated to the invoice
    await seedPayment(testDb, A, {
      customerId: customer.id,
      amount: 6_000_000n,
      allocations: [{ invoiceId, amount: 6_000_000n }],
    })

    // Seed return with credit 450 000n
    await testDb.asAdmin((admin) =>
      admin.insert(salesReturns).values({
        tenantId: A.tenantId,
        deliveryId: del.id,
        customerId: customer.id,
        returnDate: "2026-10-18",
        reason: "Retour plants endommagés",
        routing: "stock",
        creditAmount: 450_000n,
      })
    )

    const detail = await getCustomer(testDb.db, A, customer.id)
    expect(detail.balance.invoiced).toBe(11_362_500n)
    expect(detail.balance.netPaid).toBe(6_000_000n)
    expect(detail.balance.credits).toBe(450_000n)
    expect(detail.balance.balance).toBe(4_912_500n)

    expect(detail.invoices.length).toBe(1)
    const inv = detail.invoices[0]
    expect(inv?.number).toBe("FAC-2026-DET")
    expect(inv?.total).toBe(11_362_500n)
    expect(inv?.allocated).toBe(6_000_000n)
    expect(inv?.state).toBe("partially_paid")

    expect(detail.payments.length).toBe(1)
    expect(detail.payments[0]?.amount).toBe(6_000_000n)
    expect(detail.payments[0]?.reversed).toBe(false)
    expect(detail.payments[0]?.isReversal).toBe(false)

    expect(detail.returns.length).toBe(1)
    expect(detail.returns[0]?.deliveryNumber).toBe("BL-2026-DET")
    expect(detail.returns[0]?.creditAmount).toBe(450_000n)
  })

  test("stock manager cannot manage customers", async () => {
    await expect(
      createCustomer(testDb.db, stockManager, {
        name: "Test Client",
        segment: "individual",
      })
    ).rejects.toThrow(PermissionDeniedError)
  })

  test("tenant B does not see tenant A customers", async () => {
    const customer = await createCustomer(testDb.db, A, {
      name: "Client Tenant A Exclusif",
      segment: "other",
    })

    await expect(getCustomer(testDb.db, B, customer.id)).rejects.toThrow(
      CustomerNotFoundError
    )
  })
})
