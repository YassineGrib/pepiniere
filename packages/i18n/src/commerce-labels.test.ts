import { describe, expect, test } from "vitest"

import { createTranslator, type MessageKey } from "./index.ts"
import { ar } from "./messages/ar.ts"
import { fr } from "./messages/fr.ts"

// Hard-coded key lists from docs/superpowers/plans/2026-10-18-phase-5b-commerce.md
// Must not import from packages/domain/src/sales (written concurrently).
const CUSTOMER_SEGMENTS = [
  "individual",
  "contractor",
  "administration",
  "reforestation_company",
  "other",
] as const

const ORDER_STATUSES = [
  "draft",
  "confirmed",
  "partially_delivered",
  "delivered",
  "cancelled",
] as const

const DELIVERY_STATUSES = [
  "draft",
  "prepared",
  "dispatched",
  "delivered",
  "cancelled",
] as const

const PAYMENT_TERMS = ["cash", "credit"] as const

const INVOICE_STATES = [
  "unpaid",
  "partially_paid",
  "paid",
  "overdue",
  "cancelled",
] as const

const PAYMENT_METHODS = ["cash", "bank", "cheque", "other"] as const

const RETURN_ROUTINGS = ["stock", "quality_review", "discard"] as const

const CUSTOMER_ERRORS = ["notFound", "nameTaken", "inactive"] as const

const SALES_ERRORS = [
  "notFound",
  "notDraft",
  "badTransition",
  "insufficient",
  "priceNoteRequired",
  "noListPrice",
  "duplicateBatch",
  "batchNotReady",
  "hasDeliveries",
  "creditLimitExceeded",
] as const

const DELIVERY_ERRORS = [
  "notFound",
  "notEditable",
  "badTransition",
  "alreadyDispatched",
  "notDispatched",
  "exceedsRemaining",
  "insufficient",
  "quarantineLocation",
  "quarantineRequired",
  "noUnitCost",
  "returnExceeds",
  "creditExceeds",
  "alreadyReleased",
] as const

const PAYMENT_ERRORS = [
  "notFound",
  "invoiceNotFound",
  "invoiceExists",
  "invoiceHasPayments",
  "invoiceCancelled",
  "invoiceMismatch",
  "overAllocated",
  "alreadyReversed",
  "cannotReverseReversal",
] as const

const NAV_COMMERCE_KEYS = [
  "customers",
  "salesOrders",
  "deliveries",
  "invoices",
  "customerPayments",
  "salesReturns",
] as const

const CUSTOMER_FIELDS = [
  "title",
  "add",
  "edit",
  "name",
  "segment",
  "phone",
  "address",
  "wilaya",
  "taxIds",
  "creditLimit",
  "active",
  "inactive",
  "notes",
  "balance",
  "invoiced",
  "paid",
  "credits",
  "empty",
  "detail",
] as const

const ORDER_FIELDS = [
  "title",
  "new",
  "number",
  "customer",
  "orderDate",
  "status",
  "lines",
  "batch",
  "species",
  "qty",
  "listPrice",
  "unitPrice",
  "priceNote",
  "amount",
  "total",
  "reserved",
  "dispatched",
  "returned",
  "remaining",
  "available",
  "confirm",
  "reserve",
  "cancel",
  "closeShort",
  "closeReason",
  "cancelReason",
  "fillFromOldest",
  "shortfall",
  "printQuote",
  "quote",
  "creditWarning",
  "acknowledge",
  "newDelivery",
  "empty",
] as const

const DELIVERY_FIELDS = [
  "title",
  "number",
  "deliveryDate",
  "recipient",
  "vehicle",
  "driver",
  "location",
  "pickable",
  "prepare",
  "dispatch",
  "dispatchDate",
  "markDelivered",
  "receivedBy",
  "cancel",
  "unitCost",
  "printNote",
  "deliveryNote",
  "empty",
] as const

const INVOICE_FIELDS = [
  "title",
  "issue",
  "number",
  "invoiceDate",
  "dueDate",
  "paymentTerms",
  "subtotal",
  "tva",
  "tvaExempt",
  "stamp",
  "total",
  "allocated",
  "open",
  "cancel",
  "print",
  "invoice",
  "header",
  "amountDue",
  "empty",
] as const

const PAYMENT_FIELDS = [
  "title",
  "add",
  "payDate",
  "amount",
  "method",
  "reference",
  "note",
  "allocations",
  "auto",
  "unallocated",
  "reverse",
  "reason",
  "reversed",
  "empty",
] as const

const RETURN_FIELDS = [
  "title",
  "add",
  "returnDate",
  "reason",
  "routing",
  "credit",
  "location",
  "release",
  "healthy",
  "loss",
  "lossCause",
  "pendingRelease",
  "empty",
] as const

const PRINT_FIELDS = [
  "quoteTitle",
  "deliveryTitle",
  "invoiceTitle",
  "customer",
  "signatureCustomer",
  "signatureNursery",
  "page",
  "validity",
] as const

function getNested(obj: unknown, path: string): string {
  const parts = path.split(".")
  let current: unknown = obj
  for (const part of parts) {
    expect(current).toBeDefined()
    current = (current as Record<string, unknown>)[part]
  }
  expect(typeof current).toBe("string")
  return current as string
}

describe("commerce i18n messages", () => {
  test("every commerce key exists in fr and ar", () => {
    // 1. Navigation group and items
    expect(fr.nav.groups.commerce).toBe("Commerce")
    expect(ar.nav.groups.commerce).toBe("التجارة")
    expect(fr.nav.groups.commerce).not.toEqual(ar.nav.groups.commerce)

    for (const key of NAV_COMMERCE_KEYS) {
      const frVal = fr.nav[key]
      const arVal = ar.nav[key]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    // 2. Customer fields and segments
    for (const field of CUSTOMER_FIELDS) {
      const frVal = fr.sales.customers[field]
      const arVal = ar.sales.customers[field]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    for (const seg of CUSTOMER_SEGMENTS) {
      const frVal = fr.sales.segments[seg]
      const arVal = ar.sales.segments[seg]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    // 3. Orders and statuses
    for (const field of ORDER_FIELDS) {
      const frVal = fr.sales.orders[field]
      const arVal = ar.sales.orders[field]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    for (const status of ORDER_STATUSES) {
      const frVal = fr.sales.orderStatuses[status]
      const arVal = ar.sales.orderStatuses[status]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }
    expect(fr.sales.orderStatuses.draft).toBe("Brouillon (devis)")

    // 4. Deliveries and statuses
    for (const field of DELIVERY_FIELDS) {
      const frVal = fr.sales.deliveries[field]
      const arVal = ar.sales.deliveries[field]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    for (const status of DELIVERY_STATUSES) {
      const frVal = fr.sales.deliveryStatuses[status]
      const arVal = ar.sales.deliveryStatuses[status]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    // 5. Invoices, payment terms, and invoice states
    for (const field of INVOICE_FIELDS) {
      const frVal = fr.sales.invoices[field]
      const arVal = ar.sales.invoices[field]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    for (const term of PAYMENT_TERMS) {
      const frVal = fr.sales.paymentTerms[term]
      const arVal = ar.sales.paymentTerms[term]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    for (const state of INVOICE_STATES) {
      const frVal = fr.sales.invoiceStates[state]
      const arVal = ar.sales.invoiceStates[state]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    // 6. Payments and methods
    for (const field of PAYMENT_FIELDS) {
      const frVal = fr.sales.payments[field]
      const arVal = ar.sales.payments[field]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    for (const method of PAYMENT_METHODS) {
      const frVal = fr.sales.paymentMethods[method]
      const arVal = ar.sales.paymentMethods[method]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }
    expect(fr.sales.paymentMethods).toEqual({
      cash: "Espèces",
      bank: "Virement",
      cheque: "Chèque",
      other: "Autre",
    })

    // 7. Returns and routings
    for (const field of RETURN_FIELDS) {
      const frVal = fr.sales.returns[field]
      const arVal = ar.sales.returns[field]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    for (const routing of RETURN_ROUTINGS) {
      const frVal = fr.sales.routings[routing]
      const arVal = ar.sales.routings[routing]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    // 8. Margins and print
    expect(fr.sales.margin.revenue).toBeTruthy()
    expect(fr.sales.margin.costOfSales).toBeTruthy()
    expect(fr.sales.margin.margin).toBeTruthy()
    expect(fr.sales.margin.revenue).not.toEqual(ar.sales.margin.revenue)

    for (const field of PRINT_FIELDS) {
      const frVal = fr.sales.print[field]
      const arVal = ar.sales.print[field]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }
    expect(fr.sales.print.quoteTitle).toBe("Devis")
    expect(ar.sales.print.quoteTitle).toBe("عرض سعر")
    expect(fr.sales.print.deliveryTitle).toBe("Bon de livraison")
    expect(ar.sales.print.deliveryTitle).toBe("وصل تسليم")
    expect(fr.sales.print.invoiceTitle).toBe("Facture")
    expect(ar.sales.print.invoiceTitle).toBe("فاتورة")

    // 9. Nursery stock movements
    expect(fr.nurseryStock.types.sale).toBe("Vente")
    expect(ar.nurseryStock.types.sale).toBe("بيع")
    expect(fr.nurseryStock.types.return).toBe("Retour client")
    expect(ar.nurseryStock.types.return).toBe("مرتجع عميل")

    // 10. Policies: numbering and sales
    expect(fr.settings.policies.numbering.order_format.label).toBeTruthy()
    expect(ar.settings.policies.numbering.order_format.label).toBeTruthy()
    expect(fr.settings.policies.numbering.delivery_format.label).toBeTruthy()
    expect(ar.settings.policies.numbering.delivery_format.label).toBeTruthy()
    expect(fr.settings.policies.numbering.invoice_format.label).toBeTruthy()
    expect(ar.settings.policies.numbering.invoice_format.label).toBeTruthy()

    expect(fr.settings.policies.sales.tva_rate_bp.label).toBeTruthy()
    expect(ar.settings.policies.sales.tva_rate_bp.label).toBeTruthy()
    expect(fr.settings.policies.sales.stamp_duty.label).toBeTruthy()
    expect(ar.settings.policies.sales.stamp_duty.enabled).toBeTruthy()
    expect(ar.settings.policies.sales.stamp_duty.rate).toBeTruthy()
    expect(ar.settings.policies.sales.stamp_duty.min).toBeTruthy()
    expect(ar.settings.policies.sales.stamp_duty.max).toBeTruthy()
    expect(fr.settings.policies.sales.invoice_header.label).toBeTruthy()
    expect(ar.settings.policies.sales.invoice_header.label).toBeTruthy()

    // 11. Error keys: non-empty and different between ar and fr
    for (const key of CUSTOMER_ERRORS) {
      const frVal = fr.errors.customers[key]
      const arVal = ar.errors.customers[key]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    for (const key of SALES_ERRORS) {
      const frVal = fr.errors.sales[key]
      const arVal = ar.errors.sales[key]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    for (const key of DELIVERY_ERRORS) {
      const frVal = fr.errors.delivery[key]
      const arVal = ar.errors.delivery[key]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }

    for (const key of PAYMENT_ERRORS) {
      const frVal = fr.errors.payment[key]
      const arVal = ar.errors.payment[key]
      expect(frVal).toBeTruthy()
      expect(arVal).toBeTruthy()
      expect(frVal).not.toEqual(arVal)
    }
  })

  test("parametrized messages keep placeholders in both languages", () => {
    const checks: Array<{ path: string; placeholder: string }> = [
      { path: "errors.sales.insufficient", placeholder: "{available}" },
      { path: "errors.delivery.insufficient", placeholder: "{available}" },
      { path: "errors.delivery.exceedsRemaining", placeholder: "{remaining}" },
      { path: "errors.delivery.returnExceeds", placeholder: "{max}" },
      { path: "errors.delivery.creditExceeds", placeholder: "{max}" },
      { path: "errors.payment.overAllocated", placeholder: "{max}" },
      { path: "errors.delivery.noUnitCost", placeholder: "{batch}" },
      { path: "errors.sales.creditLimitExceeded", placeholder: "{balance}" },
      { path: "errors.sales.creditLimitExceeded", placeholder: "{limit}" },
      { path: "errors.sales.creditLimitExceeded", placeholder: "{projected}" },
      { path: "sales.print.page", placeholder: "{page}" },
      { path: "sales.print.page", placeholder: "{total}" },
    ]

    for (const { path, placeholder } of checks) {
      const frVal = getNested(fr, path)
      const arVal = getNested(ar, path)
      expect(frVal).toContain(placeholder)
      expect(arVal).toContain(placeholder)
    }

    // Verify translator interpolation works for commerce keys
    const tFr = createTranslator("fr")
    const tAr = createTranslator("ar")

    const resFr = tFr("errors.sales.insufficient" as MessageKey, { available: 1200 })
    const resAr = tAr("errors.sales.insufficient" as MessageKey, { available: 1200 })
    expect(resFr).toContain("1200")
    expect(resAr).toContain("1200")
    expect(resFr).not.toContain("{available}")
    expect(resAr).not.toContain("{available}")

    const remFr = tFr("errors.delivery.exceedsRemaining" as MessageKey, { remaining: 1500 })
    const remAr = tAr("errors.delivery.exceedsRemaining" as MessageKey, { remaining: 1500 })
    expect(remFr).toContain("1500")
    expect(remAr).toContain("1500")

    const maxFr = tFr("errors.payment.overAllocated" as MessageKey, { max: "11 362,50 DA" })
    const maxAr = tAr("errors.payment.overAllocated" as MessageKey, { max: "11 362,50 د.ج" })
    expect(maxFr).toContain("11 362,50 DA")
    expect(maxAr).toContain("11 362,50 د.ج")
  })
})
