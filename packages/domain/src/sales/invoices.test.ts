import { describe, expect, test } from "vitest"
import { ValidationError } from "../errors.ts"
import {
  computeInvoiceTotals,
  invoicePayState,
  normalizeInvoiceInput,
  type StampDuty,
} from "./invoices.ts"

describe("invoices domain", () => {
  const defaultStamp: StampDuty = {
    enabled: true,
    rateBp: 100,
    minCentimes: 500,
    maxCentimes: 1_000_000,
  }

  test("cash invoice with 1 % stamp", () => {
    const totals = computeInvoiceTotals({
      subtotal: 11_250_000n,
      tvaRateBp: 0,
      paymentTerms: "cash",
      stamp: defaultStamp,
    })

    expect(totals).toEqual({
      subtotal: 11_250_000n,
      tvaAmount: 0n,
      stampAmount: 112_500n,
      total: 11_362_500n,
    })
  })

  test("TVA 9 % then stamp on the TTC", () => {
    const totals = computeInvoiceTotals({
      subtotal: 11_250_000n,
      tvaRateBp: 900,
      paymentTerms: "cash",
      stamp: defaultStamp,
    })

    expect(totals).toEqual({
      subtotal: 11_250_000n,
      tvaAmount: 1_012_500n,
      stampAmount: 122_625n,
      total: 12_385_125n,
    })
  })

  test("stamp clamps to the minimum", () => {
    const totals = computeInvoiceTotals({
      subtotal: 30_000n,
      tvaRateBp: 0,
      paymentTerms: "cash",
      stamp: defaultStamp,
    })

    expect(totals.stampAmount).toBe(500n)
  })

  test("stamp clamps to the maximum", () => {
    const totals = computeInvoiceTotals({
      subtotal: 200_000_000n,
      tvaRateBp: 0,
      paymentTerms: "cash",
      stamp: defaultStamp,
    })

    expect(totals.stampAmount).toBe(1_000_000n)
  })

  test("credit invoice has no stamp", () => {
    const totals = computeInvoiceTotals({
      subtotal: 11_250_000n,
      tvaRateBp: 0,
      paymentTerms: "credit",
      stamp: defaultStamp,
    })

    expect(totals.stampAmount).toBe(0n)
    expect(totals.total).toBe(11_250_000n)
  })

  test("stamp disabled adds nothing", () => {
    const totals = computeInvoiceTotals({
      subtotal: 11_250_000n,
      tvaRateBp: 0,
      paymentTerms: "cash",
      stamp: { ...defaultStamp, enabled: false },
    })

    expect(totals.stampAmount).toBe(0n)
    expect(totals.total).toBe(11_250_000n)
  })

  test("TVA rounds half away from zero", () => {
    const totals = computeInvoiceTotals({
      subtotal: 1_050n,
      tvaRateBp: 900,
      paymentTerms: "credit",
      stamp: defaultStamp,
    })

    // 1 050 * 900 / 10 000 = 94.5 -> 95
    expect(totals.tvaAmount).toBe(95n)
  })

  test("credit needs a due date after the invoice date", () => {
    const today = "2026-12-01"

    // dueDate before invoiceDate
    try {
      normalizeInvoiceInput(
        {
          invoiceDate: "2026-11-20",
          paymentTerms: "credit",
          dueDate: "2026-11-19",
        },
        today,
      )
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors.dueDate).toBe(
        "errors.field.range",
      )
    }

    // dueDate missing on credit
    try {
      normalizeInvoiceInput(
        {
          invoiceDate: "2026-11-20",
          paymentTerms: "credit",
        },
        today,
      )
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors.dueDate).toBe(
        "errors.field.required",
      )
    }

    // cash defaults dueDate to invoiceDate
    const cash = normalizeInvoiceInput(
      {
        invoiceDate: "2026-11-20",
        paymentTerms: "cash",
      },
      today,
    )
    expect(cash.dueDate).toBe("2026-11-20")
  })

  test("pay state", () => {
    const total = 11_362_500n
    const dueDate = "2026-12-31"

    // allocated 6 000 000n, due 2026-12-31: today 2026-12-10 → partially_paid
    expect(
      invoicePayState({
        status: "issued",
        total,
        allocated: 6_000_000n,
        dueDate,
        today: "2026-12-10",
      }),
    ).toBe("partially_paid")

    // allocated 6 000 000n, due 2026-12-31: today 2027-01-05 → overdue
    expect(
      invoicePayState({
        status: "issued",
        total,
        allocated: 6_000_000n,
        dueDate,
        today: "2027-01-05",
      }),
    ).toBe("overdue")

    // allocated 11 362 500n → paid
    expect(
      invoicePayState({
        status: "issued",
        total,
        allocated: 11_362_500n,
        dueDate,
        today: "2027-01-05",
      }),
    ).toBe("paid")

    // 0n → unpaid
    expect(
      invoicePayState({
        status: "issued",
        total,
        allocated: 0n,
        dueDate,
        today: "2026-12-10",
      }),
    ).toBe("unpaid")

    // cancelled → cancelled
    expect(
      invoicePayState({
        status: "cancelled",
        total,
        allocated: 0n,
        dueDate,
        today: "2026-12-10",
      }),
    ).toBe("cancelled")
  })
})
