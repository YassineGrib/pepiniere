import { describe, expect, test } from "vitest"

import { fieldErrorsOf } from "../stock/test-helpers.ts"
import { normalizePurchase } from "./purchase.ts"

describe("normalizePurchase", () => {
  const matSoil = "00000000-0000-0000-0000-000000000001"
  const matSand = "00000000-0000-0000-0000-000000000002"
  const matSeedling = "00000000-0000-0000-0000-000000000003"
  const supplierId = "11111111-1111-1111-1111-111111111111"

  const materials = new Map([
    [matSoil, { baseUnit: "g" as const }],
    [matSand, { baseUnit: "g" as const }],
    [matSeedling, { baseUnit: "unit" as const }],
  ])

  test("normalizes a valid purchase with multiple items and transport", () => {
    const input = {
      supplierId,
      orderedAt: "2026-10-13",
      supplierInvoiceRef: "FAC-2026-001",
      transportCost: "1 000",
      notes: "Livraison par camion",
      items: [
        {
          materialId: matSoil,
          qty: "2",
          entryUnit: "t",
          unitPrice: "5 000",
        },
        {
          materialId: matSand,
          qty: "0,5",
          entryUnit: "t",
          unitPrice: "8 000",
        },
      ],
    }

    const result = normalizePurchase(input, materials)
    expect(result).toEqual({
      supplierId,
      orderedAt: "2026-10-13",
      supplierInvoiceRef: "FAC-2026-001",
      transportCost: 100_000n, // 1 000 DZD = 100 000 centimes
      notes: "Livraison par camion",
      items: [
        {
          materialId: matSoil,
          qtyMilli: 2_000_000_000n, // 2 t = 2 000 000 g = 2 000 000 000 milli
          entryUnit: "t",
          unitPrice: 500_000n, // 5 000 DZD/t = 500 000 centimes/t
          unitCostMicro: 500_000n, // 0,5 centimes/g = 500 000 micro
        },
        {
          materialId: matSand,
          qtyMilli: 500_000_000n, // 0,5 t = 500 000 g = 500 000 000 milli
          entryUnit: "t",
          unitPrice: 800_000n, // 8 000 DZD/t = 800 000 centimes/t
          unitCostMicro: 800_000n, // 0,8 centimes/g = 800 000 micro
        },
      ],
    })
  })

  test("allows duplicate material lines", () => {
    const input = {
      supplierId,
      orderedAt: "2026-10-13",
      items: [
        {
          materialId: matSoil,
          qty: "1",
          entryUnit: "t",
          unitPrice: "5000",
        },
        {
          materialId: matSoil,
          qty: "2",
          entryUnit: "t",
          unitPrice: "4800",
        },
      ],
    }

    const result = normalizePurchase(input, materials)
    expect(result.items).toHaveLength(2)
    expect(result.items[0]?.materialId).toBe(matSoil)
    expect(result.items[1]?.materialId).toBe(matSoil)
    expect(result.items[0]?.qtyMilli).toBe(1_000_000_000n)
    expect(result.items[1]?.qtyMilli).toBe(2_000_000_000n)
  })

  test("defaults transportCost to 0n and optional fields to null", () => {
    const input = {
      supplierId,
      orderedAt: "2026-10-13",
      items: [
        {
          materialId: matSoil,
          qty: "100",
          entryUnit: "kg",
          unitPrice: "50",
        },
      ],
    }

    const result = normalizePurchase(input, materials)
    expect(result.transportCost).toBe(0n)
    expect(result.supplierInvoiceRef).toBeNull()
    expect(result.notes).toBeNull()
  })

  test("defaults entryUnit to material's baseUnit when omitted", () => {
    const input = {
      supplierId,
      orderedAt: "2026-10-13",
      items: [
        {
          materialId: matSeedling,
          qty: "50",
          unitPrice: "10",
        },
      ],
    }

    const result = normalizePurchase(input, materials)
    expect(result.items[0]?.entryUnit).toBe("unit")
    expect(result.items[0]?.qtyMilli).toBe(50_000n)
    expect(result.items[0]?.unitPrice).toBe(1_000n)
  })

  test("rejects missing supplierId and non-uuid supplierId", () => {
    const missing = fieldErrorsOf(() =>
      normalizePurchase({ orderedAt: "2026-10-13", items: [] }, materials)
    )
    expect(missing.supplierId).toBe("errors.field.required")

    const invalid = fieldErrorsOf(() =>
      normalizePurchase({ supplierId: "not-a-uuid", orderedAt: "2026-10-13", items: [] }, materials)
    )
    expect(invalid.supplierId).toBe("errors.field.reference")
  })

  test("rejects missing or invalid calendar orderedAt", () => {
    const missing = fieldErrorsOf(() =>
      normalizePurchase({ supplierId, items: [] }, materials)
    )
    expect(missing.orderedAt).toBe("errors.field.required")

    // Feb 30 does not exist
    const feb30 = fieldErrorsOf(() =>
      normalizePurchase({ supplierId, orderedAt: "2026-02-30", items: [] }, materials)
    )
    expect(feb30.orderedAt).toBe("errors.field.date")

    // Format not matching YYYY-MM-DD
    const badFmt = fieldErrorsOf(() =>
      normalizePurchase({ supplierId, orderedAt: "13-10-2026", items: [] }, materials)
    )
    expect(badFmt.orderedAt).toBe("errors.field.date")
  })

  test("validates supplierInvoiceRef and notes length limits", () => {
    const errors = fieldErrorsOf(() =>
      normalizePurchase(
        {
          supplierId,
          orderedAt: "2026-10-13",
          supplierInvoiceRef: "A".repeat(61),
          notes: "N".repeat(501),
          items: [],
        },
        materials
      )
    )
    expect(errors.supplierInvoiceRef).toBe("errors.field.range")
    expect(errors.notes).toBe("errors.field.range")
  })

  test("validates transportCost format and bounds", () => {
    const negative = fieldErrorsOf(() =>
      normalizePurchase(
        {
          supplierId,
          orderedAt: "2026-10-13",
          transportCost: "-50",
          items: [],
        },
        materials
      )
    )
    expect(negative.transportCost).toBe("errors.field.money")

    const ambiguous = fieldErrorsOf(() =>
      normalizePurchase(
        {
          supplierId,
          orderedAt: "2026-10-13",
          transportCost: "1.000,50",
          items: [],
        },
        materials
      )
    )
    expect(ambiguous.transportCost).toBe("errors.field.number")

    const notMoney = fieldErrorsOf(() =>
      normalizePurchase(
        {
          supplierId,
          orderedAt: "2026-10-13",
          transportCost: "invalid",
          items: [],
        },
        materials
      )
    )
    expect(notMoney.transportCost).toBe("errors.field.money")
  })

  test("validates items count range (1..100)", () => {
    const empty = fieldErrorsOf(() =>
      normalizePurchase(
        {
          supplierId,
          orderedAt: "2026-10-13",
          items: [],
        },
        materials
      )
    )
    expect(empty.items).toBe("errors.purchase.noItems")

    const tooMany = fieldErrorsOf(() =>
      normalizePurchase(
        {
          supplierId,
          orderedAt: "2026-10-13",
          items: Array.from({ length: 101 }, () => ({
            materialId: matSoil,
            qty: "1",
            entryUnit: "kg",
            unitPrice: "10",
          })),
        },
        materials
      )
    )
    expect(tooMany.items).toBe("errors.field.range")
  })

  test("validates item fields and collect errors under items.<i>.<field>", () => {
    const errors = fieldErrorsOf(() =>
      normalizePurchase(
        {
          supplierId,
          orderedAt: "2026-10-13",
          items: [
            {
              // Line 0: missing materialId, negative qty, missing unitPrice
              qty: "-5",
              entryUnit: "kg",
            },
            {
              // Line 1: unknown materialId
              materialId: "00000000-0000-0000-0000-999999999999",
              qty: "10",
              entryUnit: "kg",
              unitPrice: "100",
            },
            {
              // Line 2: dimension mismatch (ml for soil which is mass)
              materialId: matSoil,
              qty: "5",
              entryUnit: "l",
              unitPrice: "50",
            },
            {
              // Line 3: negative unitPrice
              materialId: matSand,
              qty: "10",
              entryUnit: "kg",
              unitPrice: "-20",
            },
          ],
        },
        materials
      )
    )

    expect(errors["items.0.materialId"]).toBe("errors.field.required")
    expect(errors["items.0.unitPrice"]).toBe("errors.field.required")

    expect(errors["items.1.materialId"]).toBe("errors.field.reference")

    expect(errors["items.2.qty"]).toBe("errors.stock.unitMismatch")
    expect(errors["items.2.entryUnit"]).toBe("errors.stock.unitMismatch")

    expect(errors["items.3.unitPrice"]).toBe("errors.field.money")
  })

  test("rejects zero and negative item quantity with errors.field.range", () => {
    const zeroErrors = fieldErrorsOf(() =>
      normalizePurchase(
        {
          supplierId,
          orderedAt: "2026-10-13",
          items: [
            {
              materialId: matSoil,
              qty: "0",
              entryUnit: "kg",
              unitPrice: "50",
            },
          ],
        },
        materials
      )
    )
    expect(zeroErrors["items.0.qty"]).toBe("errors.field.range")

    const negErrors = fieldErrorsOf(() =>
      normalizePurchase(
        {
          supplierId,
          orderedAt: "2026-10-13",
          items: [
            {
              materialId: matSoil,
              qty: "-1",
              entryUnit: "kg",
              unitPrice: "50",
            },
          ],
        },
        materials
      )
    )
    expect(negErrors["items.0.qty"]).toBe("errors.field.range")
  })
})
