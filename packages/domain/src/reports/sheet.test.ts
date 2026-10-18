import { describe, expect, test } from "vitest"

import {
  type SheetColumn,
  sheetFileName,
  toSheetRows,
} from "./sheet.ts"

describe("sheet", () => {
  test("money becomes a number with two decimals", () => {
    // "6668000" → 66 680, #,##0.00; 6 668 000n same
    const columns: SheetColumn[] = [
      { key: "cost", header: "Coût", kind: "money" },
    ]
    const rows = toSheetRows(columns, [
      { cost: "6668000" },
      { cost: 6_668_000n },
    ])

    expect(rows[0]).toEqual([
      { type: "string", value: "Coût", bold: true },
    ])
    expect(rows[1]).toEqual([
      { type: "number", value: 66_680, format: "#,##0.00" },
    ])
    expect(rows[2]).toEqual([
      { type: "number", value: 66_680, format: "#,##0.00" },
    ])
  })

  test("rates become percentages", () => {
    // 8 667 → 0.8667, 0.00%
    const columns: SheetColumn[] = [
      { key: "yield", header: "Rendement", kind: "rate" },
    ]
    const rows = toSheetRows(columns, [{ yield: 8_667 }])
    expect(rows[1]).toEqual([
      { type: "number", value: 0.8667, format: "0.00%" },
    ])
  })

  test("dates become dates", () => {
    // "2026-10-05" → Date.UTC(2026, 9, 5)
    const columns: SheetColumn[] = [
      { key: "opDate", header: "Date", kind: "date" },
    ]
    const rows = toSheetRows(columns, [{ opDate: "2026-10-05" }])
    expect(rows[1]).toEqual([
      {
        type: "date",
        value: new Date(Date.UTC(2026, 9, 5)),
        format: "dd/mm/yyyy",
      },
    ])
  })

  test("headers come first and empty values stay empty", () => {
    // header bold, null → null, "" → null
    const columns: SheetColumn[] = [
      { key: "note", header: "Note", kind: "text" },
    ]
    const rows = toSheetRows(columns, [
      { note: null },
      { note: "" },
      { note: undefined },
    ])

    expect(rows[0]).toEqual([
      { type: "string", value: "Note", bold: true },
    ])
    expect(rows[1]).toEqual([null])
    expect(rows[2]).toEqual([null])
    expect(rows[3]).toEqual([null])
  })

  test("quantities", () => {
    // int 6 000 → 6000 #,##0; decimal "1234.5" → 1234.5 #,##0.###
    const columns: SheetColumn[] = [
      { key: "count", header: "Nombre", kind: "int" },
      { key: "qty", header: "Quantité", kind: "decimal" },
    ]
    const rows = toSheetRows(columns, [
      { count: 6_000, qty: "1234.5" },
      { count: "6 000", qty: 1234.5 },
    ])

    expect(rows[1]).toEqual([
      { type: "number", value: 6000, format: "#,##0" },
      { type: "number", value: 1234.5, format: "#,##0.###" },
    ])
    expect(rows[2]).toEqual([
      { type: "number", value: 6000, format: "#,##0" },
      { type: "number", value: 1234.5, format: "#,##0.###" },
    ])
  })

  test("huge money is refused", () => {
    const columns: SheetColumn[] = [
      { key: "cost", header: "Coût", kind: "money" },
    ]
    expect(() =>
      toSheetRows(columns, [{ cost: 10n ** 20n }]),
    ).toThrow(RangeError)
  })

  test("file names are ASCII", () => {
    expect(
      sheetFileName("production", "batches", "2026-10-01", "2026-11-30"),
    ).toBe("production-batches-2026-10-01_2026-11-30.xlsx")

    expect(
      sheetFileName("finance", "Coûts lots", "2026-10-01", "2026-11-30"),
    ).toBe("finance-co-ts-lots-2026-10-01_2026-11-30.xlsx")
  })
})
