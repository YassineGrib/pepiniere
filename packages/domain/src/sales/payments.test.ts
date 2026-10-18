import { describe, expect, test } from "vitest"
import { ValidationError } from "../errors.ts"
import {
  allocateOldestFirst,
  checkAllocations,
  netPaid,
  normalizeCustomerPayment,
} from "./payments.ts"

describe("payments domain", () => {
  test("oldest unpaid first", () => {
    const openInvoices = [
      {
        invoiceId: "fac-2",
        invoiceDate: "2026-12-05",
        number: "FAC-2026-00002",
        open: 6_817_500n,
      },
      {
        invoiceId: "fac-1",
        invoiceDate: "2026-12-01",
        number: "FAC-2026-00001",
        open: 11_362_500n,
      },
    ]

    const result15 = allocateOldestFirst(15_000_000n, openInvoices)
    expect(result15).toEqual({
      allocations: [
        { invoiceId: "fac-1", amount: 11_362_500n },
        { invoiceId: "fac-2", amount: 3_637_500n },
      ],
      unallocated: 0n,
    })

    const result20 = allocateOldestFirst(20_000_000n, openInvoices)
    expect(result20).toEqual({
      allocations: [
        { invoiceId: "fac-1", amount: 11_362_500n },
        { invoiceId: "fac-2", amount: 6_817_500n },
      ],
      unallocated: 1_820_000n,
    })
  })

  test("allocation above the open amount refused", () => {
    const openById = new Map([["fac-1", 11_362_500n]])
    const allocations = [{ invoiceId: "fac-1", amount: 12_000_000n }]

    try {
      checkAllocations(20_000_000n, allocations, openById)
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const v = err as ValidationError
      expect(v.fieldErrors["allocations.0.amount"]).toBe(
        "errors.payment.overAllocated",
      )
      expect(v.params?.max).toBe(11_362_500)
    }
  })

  test("allocations above the payment refused", () => {
    const openById = new Map([
      ["fac-1", 11_362_500n],
      ["fac-2", 6_817_500n],
    ])
    const allocations = [
      { invoiceId: "fac-1", amount: 10_000_000n },
      { invoiceId: "fac-2", amount: 6_000_000n },
    ]

    try {
      checkAllocations(15_000_000n, allocations, openById)
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const v = err as ValidationError
      expect(v.fieldErrors["allocations.1.amount"]).toBe(
        "errors.payment.overAllocated",
      )
      expect(v.params?.max).toBe(5_000_000)
    }
  })

  test("net paid ignores reversed payments", () => {
    const rows = [
      { id: "p1", amount: 6_000_000n, reversesId: null },
      { id: "p2", amount: 1_000_000n, reversesId: null },
      { id: "p3", amount: 1_000_000n, reversesId: "p2" },
    ]
    expect(netPaid(rows)).toBe(6_000_000n)
  })

  test("French amount", () => {
    const today = "2026-10-18"
    const customerId = "00000000-0000-0000-0000-000000000001"

    const payment = normalizeCustomerPayment(
      {
        customerId,
        payDate: "2026-10-18",
        amount: "60 000,00",
        method: "bank",
      },
      today,
    )

    expect(payment.amount).toBe(6_000_000n)
    expect(payment.method).toBe("bank")
  })

  test("zero amount refused", () => {
    const today = "2026-10-18"
    const customerId = "00000000-0000-0000-0000-000000000001"

    try {
      normalizeCustomerPayment(
        {
          customerId,
          payDate: "2026-10-18",
          amount: "0,00",
          method: "cash",
        },
        today,
      )
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors.amount).toBe(
        "errors.field.range",
      )
    }

    try {
      normalizeCustomerPayment(
        {
          customerId,
          payDate: "2026-10-18",
          amount: 0n,
          method: "cash",
        },
        today,
      )
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors.amount).toBe(
        "errors.field.range",
      )
    }
  })
  test("an invoice cannot be allocated twice in one payment", () => {
    const invoiceId = "00000000-0000-4000-8000-000000000009"
    try {
      normalizeCustomerPayment(
        {
          customerId: "00000000-0000-0000-0000-000000000001",
          payDate: "2026-10-18",
          amount: "100,00",
          method: "cash",
          allocations: [
            { invoiceId, amount: "50,00" },
            { invoiceId, amount: "50,00" },
          ],
        },
        "2026-10-18",
      )
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect(
        (err as ValidationError).fieldErrors["allocations.1.invoiceId"],
      ).toBe("errors.field.duplicate")
    }
  })
})
