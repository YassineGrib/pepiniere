import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import {
  netExpenseTotal,
  normalizeExpense,
  normalizeReason,
  totalsByCategory,
} from "./expenses.ts"

describe("expenses", () => {
  test("normalizes a French amount", () => {
    const res = normalizeExpense(
      {
        month: "2026-11",
        category: "water",
        amount: "1 200,00",
        label: "Facture SEAAL",
        notes: "Consommation pépinière",
      },
      "2026-11",
    )
    expect(res).toEqual({
      month: "2026-11",
      category: "water",
      amount: 120_000n,
      label: "Facture SEAAL",
      notes: "Consommation pépinière",
    })
  })

  test("future month refused", () => {
    try {
      normalizeExpense(
        {
          month: "2026-12",
          category: "water",
          amount: 120_000n,
          label: "Facture SEAAL",
        },
        "2026-11",
      )
      expect.unreachable("should have thrown")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const valErr = err as ValidationError
      expect(valErr.fieldErrors.month).toBe("errors.costs.futureMonth")
    }
  })

  test("unknown category refused", () => {
    try {
      normalizeExpense(
        {
          month: "2026-11",
          category: "invalid_category",
          amount: 10_000n,
          label: "Achat divers",
        },
        "2026-11",
      )
      expect.unreachable("should have thrown")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const valErr = err as ValidationError
      expect(valErr.fieldErrors.category).toBe("errors.field.reference")
    }
  })

  test("label too long refused", () => {
    try {
      normalizeExpense(
        {
          month: "2026-11",
          category: "water",
          amount: 10_000n,
          label: "a".repeat(121),
        },
        "2026-11",
      )
      expect.unreachable("should have thrown")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const valErr = err as ValidationError
      expect(valErr.fieldErrors.label).toBe("errors.field.range")
    }
  })

  test("net total ignores reversed rows", () => {
    const rows = [
      { id: "1", amount: 120_000n, reversesId: null },
      { id: "2", amount: 180_000n, reversesId: null },
      { id: "3", amount: 50_000n, reversesId: null }, // reversed by row 4
      { id: "4", amount: 50_000n, reversesId: "3" }, // reversal row
      { id: "5", amount: 60_000n, reversesId: null },
      { id: "6", amount: 850_000n, reversesId: null },
    ]
    expect(netExpenseTotal(rows)).toBe(1_210_000n)
  })

  test("totals by category", () => {
    const rows = [
      { id: "1", category: "water" as const, amount: 120_000n, reversesId: null },
      { id: "2", category: "energy" as const, amount: 180_000n, reversesId: null },
      { id: "3", category: "fuel" as const, amount: 50_000n, reversesId: null },
      { id: "4", category: "fuel" as const, amount: 50_000n, reversesId: "3" },
      { id: "5", category: "fuel" as const, amount: 60_000n, reversesId: null },
      { id: "6", category: "permanent_staff" as const, amount: 850_000n, reversesId: null },
    ]
    const totals = totalsByCategory(rows)
    expect(totals.fuel).toBe(60_000n)
    expect(totals.permanent_staff).toBe(850_000n)
    expect(totals.water).toBe(120_000n)
    expect(totals.energy).toBe(180_000n)
    expect(totals.equipment).toBe(0n)
    expect(totals.rent).toBe(0n)
    expect(totals.transport).toBe(0n)
    expect(totals.other).toBe(0n)
  })

  test("normalizeReason trims and validates length 1..200", () => {
    expect(normalizeReason("  Erreur de saisie  ")).toBe("Erreur de saisie")
    expect(() => normalizeReason("")).toThrow(ValidationError)
    expect(() => normalizeReason("   ")).toThrow(ValidationError)
    expect(() => normalizeReason("a".repeat(201))).toThrow(ValidationError)
    expect(normalizeReason({ reason: "Motif valide" })).toBe("Motif valide")
  })
})
