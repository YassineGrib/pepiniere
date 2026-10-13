import { describe, expect, test } from "vitest"

import {
  checkNegative,
  normalizeStockLine,
  type MaterialStockPolicy,
} from "./requests.ts"
import { fieldErrorsOf } from "./test-helpers.ts"

const MAT_UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const LOC_UUID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const LOC2_UUID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const LOT_UUID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
const SUPPLIER_UUID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"

describe("checkNegative", () => {
  test("checkNegative: false policy blocks < 0; with_permission blocks without permission and allows with it; 0 is always fine", () => {
    // 0 is always fine
    expect(() => checkNegative(0n, false, false)).not.toThrow()
    expect(() => checkNegative(0n, "with_permission", false)).not.toThrow()
    expect(() => checkNegative(100n, false, false)).not.toThrow()

    // false policy blocks < 0 even if canGoNegative is true
    expect(fieldErrorsOf(() => checkNegative(-1n, false, true))).toEqual({
      qty: "errors.stock.insufficient",
    })
    expect(fieldErrorsOf(() => checkNegative(-1n, false, false))).toEqual({
      qty: "errors.stock.insufficient",
    })

    // with_permission blocks without permission
    expect(fieldErrorsOf(() => checkNegative(-1n, "with_permission", false))).toEqual({
      qty: "errors.stock.insufficient",
    })

    // with_permission allows with permission
    expect(() => checkNegative(-1n, "with_permission", true)).not.toThrow()
  })
})

describe("normalizeStockLine", () => {
  const trackedMaterial: MaterialStockPolicy = {
    baseUnit: "g",
    tracksLots: true,
    tracksExpiry: true,
  }

  const untrackedMaterial: MaterialStockPolicy = {
    baseUnit: "g",
    tracksLots: false,
    tracksExpiry: false,
  }

  test("rejects invalid non-object input", () => {
    expect(fieldErrorsOf(() => normalizeStockLine("issue", null, trackedMaterial))).toEqual({
      form: "errors.validation",
    })
    expect(fieldErrorsOf(() => normalizeStockLine("issue", "str", trackedMaterial))).toEqual({
      form: "errors.validation",
    })
  })

  test("UUID validation on materialId, locationId, lotId", () => {
    const errors = fieldErrorsOf(() =>
      normalizeStockLine(
        "issue",
        {
          materialId: "invalid-uuid",
          locationId: "invalid-uuid",
          lotId: "invalid-uuid",
          qty: "100",
        },
        trackedMaterial
      )
    )
    expect(errors.materialId).toBe("errors.field.reference")
    expect(errors.locationId).toBe("errors.field.reference")
    expect(errors.lotId).toBe("errors.field.reference")
  })

  test("opening requires cost and new lot (lot code when tracksLots, expiry when tracksExpiry)", () => {
    const errors = fieldErrorsOf(() =>
      normalizeStockLine(
        "opening",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qty: "100",
          // missing cost (unitPrice/costMicro), lotCode, expiryDate
        },
        trackedMaterial
      )
    )
    expect(errors.unitPrice).toBe("errors.stock.costRequired")
    expect(errors.lotCode).toBe("errors.field.required")
    expect(errors.expiryDate).toBe("errors.stock.expiryRequired")
  })

  test("opening succeeds with valid unitPrice and new lot fields", () => {
    const res = normalizeStockLine(
      "opening",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qty: "1,5",
        unit: "kg",
        unitPrice: "500", // 500 DZD per kg
        newLot: {
          lotCode: "LOT-2026-01",
          expiryDate: "2026-12-31",
          germinationPct: 95,
        },
      },
      trackedMaterial
    )
    expect(res.materialId).toBe(MAT_UUID)
    expect(res.locationId).toBe(LOC_UUID)
    expect(res.qtyMilli).toBe(1_500_000n) // 1.5 kg = 1500 g = 1_500_000 milli-g
    expect(res.newLot).toEqual({
      lotCode: "LOT-2026-01",
      expiryDate: "2026-12-31",
      germinationPct: 95,
      supplierId: null,
    })
    expect(res.costMicro).toBe(50_000_000n) // 500 DZD/kg = 50 000 centimes / 1000 g = 50 centimes/g = 50_000_000 costMicro
  })

  test("opening succeeds with costMicro from internal callers", () => {
    const res = normalizeStockLine(
      "opening",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qty: "100",
        costMicro: 5_000_000n,
        newLot: {
          lotCode: "LOT-INTERNAL",
          expiryDate: "2026-12-31",
        },
      },
      trackedMaterial
    )
    expect(res.costMicro).toBe(5_000_000n)
  })

  test("transfer requires a different toLocationId → errors.stock.sameLocation", () => {
    const errors = fieldErrorsOf(() =>
      normalizeStockLine(
        "transfer",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          toLocationId: LOC_UUID, // same as locationId!
          qty: "50",
          lotId: LOT_UUID,
        },
        trackedMaterial
      )
    )
    expect(errors.toLocationId).toBe("errors.stock.sameLocation")
  })

  test("transfer succeeds with different toLocationId", () => {
    const res = normalizeStockLine(
      "transfer",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        toLocationId: LOC2_UUID,
        qty: "50",
        lotId: LOT_UUID,
      },
      trackedMaterial
    )
    expect(res.toLocationId).toBe(LOC2_UUID)
    expect(res.qtyMilli).toBe(-50_000n) // positive input is stored negative
  })

  test("scrap reason enum damaged|expired|other → errors.field.choice", () => {
    const errChoice = fieldErrorsOf(() =>
      normalizeStockLine(
        "scrap",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qty: "10",
          lotId: LOT_UUID,
          reason: "stolen", // invalid choice
        },
        trackedMaterial
      )
    )
    expect(errChoice.reason).toBe("errors.field.choice")

    const errRequired = fieldErrorsOf(() =>
      normalizeStockLine(
        "scrap",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qty: "10",
          lotId: LOT_UUID,
          reason: "", // missing reason
        },
        trackedMaterial
      )
    )
    expect(errRequired.reason).toBe("errors.field.required")
  })

  test("scrap succeeds with valid reason and stores negative quantity", () => {
    const res = normalizeStockLine(
      "scrap",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qty: "10",
        lotId: LOT_UUID,
        reason: "damaged",
      },
      trackedMaterial
    )
    expect(res.qtyMilli).toBe(-10_000n)
    expect(res.reason).toBe("damaged")
  })

  test("adjustment reason required and signed qty ≠ 0", () => {
    const errors = fieldErrorsOf(() =>
      normalizeStockLine(
        "adjustment",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qty: "0",
          reason: "",
        },
        untrackedMaterial
      )
    )
    expect(errors.qty).toBe("errors.field.range")
    expect(errors.reason).toBe("errors.field.required")
  })

  test("adjustment succeeds with signed qty and reason", () => {
    const negRes = normalizeStockLine(
      "adjustment",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qty: "-5",
        reason: "inventaire annuel",
      },
      untrackedMaterial
    )
    expect(negRes.qtyMilli).toBe(-5_000n)
    expect(negRes.reason).toBe("inventaire annuel")

    const posRes = normalizeStockLine(
      "adjustment",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qty: "+5",
        lotId: LOT_UUID,
        reason: "trouvé en rayon",
      },
      untrackedMaterial
    )
    expect(posRes.qtyMilli).toBe(5_000n)
  })

  test("issue/transfer/scrap of a tracksLots material without lotId → errors.stock.lotRequired", () => {
    for (const kind of ["issue", "transfer", "scrap"] as const) {
      const errors = fieldErrorsOf(() =>
        normalizeStockLine(
          kind,
          {
            materialId: MAT_UUID,
            locationId: LOC_UUID,
            toLocationId: LOC2_UUID,
            qty: "10",
            reason: kind === "scrap" ? "other" : undefined,
            // no lotId!
          },
          trackedMaterial
        )
      )
      expect(errors.lotId).toBe("errors.stock.lotRequired")
    }
  })

  test("positive adjustment without lotId → errors.stock.lotRequired", () => {
    const errors = fieldErrorsOf(() =>
      normalizeStockLine(
        "adjustment",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qty: "10",
          reason: "retrouvé",
          // no lotId!
        },
        untrackedMaterial
      )
    )
    expect(errors.lotId).toBe("errors.stock.lotRequired")
  })

  test("collects all errors and throws one ValidationError", () => {
    const errors = fieldErrorsOf(() =>
      normalizeStockLine(
        "opening",
        {
          materialId: "bad",
          locationId: "bad",
          qty: "",
          // missing cost, lotCode, expiryDate
        },
        trackedMaterial
      )
    )
    const keys = Object.keys(errors)
    expect(keys.length).toBeGreaterThanOrEqual(4)
  })

  test("tracked adjustment requires a lot", () => {
    const posErrors = fieldErrorsOf(() =>
      normalizeStockLine(
        "adjustment",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qty: "10",
          reason: "retrouvé",
        },
        trackedMaterial
      )
    )
    expect(posErrors.lotId).toBe("errors.stock.lotRequired")

    const negErrors = fieldErrorsOf(() =>
      normalizeStockLine(
        "adjustment",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qty: "-10",
          reason: "perte",
        },
        trackedMaterial
      )
    )
    expect(negErrors.lotId).toBe("errors.stock.lotRequired")
  })

  test("negative adjustment without lot uses fifo", () => {
    const res = normalizeStockLine(
      "adjustment",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qty: "-10",
        reason: "inventaire annuel",
      },
      untrackedMaterial
    )
    expect(res.qtyMilli).toBe(-10_000n)
    expect(res.lotId).toBeNull()
  })

  test("lotCode on untracked material is rejected with errors.stock.lotCodeNotAllowed", () => {
    const errors = fieldErrorsOf(() =>
      normalizeStockLine(
        "opening",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qty: "10",
          unitPrice: "100",
          lotCode: "UNTRACKED-CODE",
        },
        untrackedMaterial
      )
    )
    expect(errors.lotCode).toBe("errors.stock.lotCodeNotAllowed")
  })

  test("expiryDate on untracked material is accepted and stored", () => {
    const res = normalizeStockLine(
      "opening",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qty: "10",
        unitPrice: "100",
        expiryDate: "2027-01-01",
      },
      untrackedMaterial
    )
    expect(res.newLot?.expiryDate).toBe("2027-01-01")
    expect(res.newLot?.lotCode).toBeNull()
  })

  test("adjustment with qtyMilli -5_000_000n succeeds and bypasses text parsing", () => {
    const res = normalizeStockLine(
      "adjustment",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qtyMilli: -5_000_000n,
        reason: "inventaire annuel",
      },
      untrackedMaterial
    )
    expect(res.qtyMilli).toBe(-5_000_000n)
    expect(res.lotId).toBeNull()
  })

  test("opening with qtyMilli succeeds and bypasses text parsing", () => {
    const res = normalizeStockLine(
      "opening",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qtyMilli: 10_000_000n,
        costMicro: 5_000_000n,
      },
      untrackedMaterial
    )
    expect(res.qtyMilli).toBe(10_000_000n)
    expect(res.costMicro).toBe(5_000_000n)
  })

  test("qtyMilli 0 rejected with errors.field.range", () => {
    const adjErrors = fieldErrorsOf(() =>
      normalizeStockLine(
        "adjustment",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qtyMilli: 0n,
          reason: "zero delta",
        },
        untrackedMaterial
      )
    )
    expect(adjErrors.qty).toBe("errors.field.range")

    const openErrors = fieldErrorsOf(() =>
      normalizeStockLine(
        "opening",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qtyMilli: 0n,
          costMicro: 1_000_000n,
        },
        untrackedMaterial
      )
    )
    expect(openErrors.qty).toBe("errors.field.range")
  })

  test("qtyMilli as integer string and positive issue stored negative", () => {
    const resIssue = normalizeStockLine(
      "issue",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qtyMilli: "5000000",
      },
      untrackedMaterial
    )
    expect(resIssue.qtyMilli).toBe(-5_000_000n)

    const resAdjStr = normalizeStockLine(
      "adjustment",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qtyMilli: "-5000000",
        reason: "string delta",
      },
      untrackedMaterial
    )
    expect(resAdjStr.qtyMilli).toBe(-5_000_000n)
  })

  test("receipt accepts supplierId on newLot, ignores on opening, rejects invalid UUID", () => {
    // 1. Valid supplierId on receipt
    const resReceipt = normalizeStockLine(
      "receipt",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qty: "10",
        supplierId: SUPPLIER_UUID,
      },
      untrackedMaterial
    )
    expect(resReceipt.newLot?.supplierId).toBe(SUPPLIER_UUID)

    // 2. supplierId rejected on non-receipt kinds (e.g. opening, issue)
    const errOpening = fieldErrorsOf(() =>
      normalizeStockLine(
        "opening",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qty: "10",
          costMicro: 1_000_000n,
          supplierId: SUPPLIER_UUID,
        },
        untrackedMaterial
      )
    )
    expect(errOpening.supplierId).toBe("errors.field.reference")

    const errIssue = fieldErrorsOf(() =>
      normalizeStockLine(
        "issue",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qty: "10",
          supplierId: SUPPLIER_UUID,
        },
        untrackedMaterial
      )
    )
    expect(errIssue.supplierId).toBe("errors.field.reference")

    // 3. Invalid supplierId UUID rejected on receipt
    const err = fieldErrorsOf(() =>
      normalizeStockLine(
        "receipt",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qty: "10",
          supplierId: "not-a-uuid",
        },
        untrackedMaterial
      )
    )
    expect(err.supplierId).toBe("errors.field.reference")
  })

  test("production_out: same rules as issue (positive qty stored negative, lot optional for untracked, required for tracked)", () => {
    // Untracked allows null lotId (FIFO) and stores negative qtyMilli
    const resUntracked = normalizeStockLine(
      "production_out",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qtyMilli: 50_000n,
      },
      untrackedMaterial
    )
    expect(resUntracked.qtyMilli).toBe(-50_000n)
    expect(resUntracked.lotId).toBeNull()

    // Tracked requires lotId
    const errTrackedNoLot = fieldErrorsOf(() =>
      normalizeStockLine(
        "production_out",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qtyMilli: 50_000n,
        },
        trackedMaterial
      )
    )
    expect(errTrackedNoLot.lotId).toBe("errors.stock.lotRequired")

    // Tracked with lotId succeeds
    const resTracked = normalizeStockLine(
      "production_out",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        lotId: LOT_UUID,
        qtyMilli: 50_000n,
      },
      trackedMaterial
    )
    expect(resTracked.qtyMilli).toBe(-50_000n)
    expect(resTracked.lotId).toBe(LOT_UUID)

    // Negative or zero quantity rejected
    const errZero = fieldErrorsOf(() =>
      normalizeStockLine(
        "production_out",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qtyMilli: 0n,
        },
        untrackedMaterial
      )
    )
    expect(errZero.qty).toBe("errors.field.range")

    const errNeg = fieldErrorsOf(() =>
      normalizeStockLine(
        "production_out",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qtyMilli: -100n,
        },
        untrackedMaterial
      )
    )
    expect(errNeg.qty).toBe("errors.field.range")
  })

  test("production_in: requires costMicro, new lot like receipt (auto for untracked, lotCode for tracked, expiry when tracksExpiry)", () => {
    // Missing costMicro throws costRequired
    const errNoCost = fieldErrorsOf(() =>
      normalizeStockLine(
        "production_in",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qtyMilli: 100_000n,
        },
        untrackedMaterial
      )
    )
    expect(errNoCost.costMicro).toBe("errors.stock.costRequired")

    // Negative costMicro throws range
    const errNegCost = fieldErrorsOf(() =>
      normalizeStockLine(
        "production_in",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qtyMilli: 100_000n,
          costMicro: -10n,
        },
        untrackedMaterial
      )
    )
    expect(errNegCost.costMicro).toBe("errors.field.range")

    // Untracked succeeds with auto lot (no lotCode needed)
    const resUntracked = normalizeStockLine(
      "production_in",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qtyMilli: 100_000n,
        costMicro: 588_235n,
      },
      untrackedMaterial
    )
    expect(resUntracked.qtyMilli).toBe(100_000n)
    expect(resUntracked.costMicro).toBe(588_235n)
    expect(resUntracked.newLot?.lotCode).toBeNull()

    // Untracked rejects lotCode
    const errUntrackedLotCode = fieldErrorsOf(() =>
      normalizeStockLine(
        "production_in",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qtyMilli: 100_000n,
          costMicro: 588_235n,
          lotCode: "LOT-123",
        },
        untrackedMaterial
      )
    )
    expect(errUntrackedLotCode.lotCode).toBe("errors.stock.lotCodeNotAllowed")

    // R3: For production_in, lotCode and expiryDate are never required even when material tracks lots & expiry
    const resTrackedAuto = normalizeStockLine(
      "production_in",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qtyMilli: 100_000n,
        costMicro: 588_235n,
      },
      trackedMaterial
    )
    expect(resTrackedAuto.qtyMilli).toBe(100_000n)
    expect(resTrackedAuto.costMicro).toBe(588_235n)
    expect(resTrackedAuto.newLot?.lotCode).toBeNull()
    expect(resTrackedAuto.newLot?.expiryDate).toBeNull()

    // expiryDate is optional, but if provided, must be a valid ISO date
    const resTrackedWithExpiry = normalizeStockLine(
      "production_in",
      {
        materialId: MAT_UUID,
        locationId: LOC_UUID,
        qtyMilli: 100_000n,
        costMicro: 588_235n,
        expiryDate: "2027-12-31",
      },
      trackedMaterial
    )
    expect(resTrackedWithExpiry.qtyMilli).toBe(100_000n)
    expect(resTrackedWithExpiry.costMicro).toBe(588_235n)
    expect(resTrackedWithExpiry.newLot?.expiryDate).toBe("2027-12-31")

    const errBadExpiry = fieldErrorsOf(() =>
      normalizeStockLine(
        "production_in",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qtyMilli: 100_000n,
          costMicro: 588_235n,
          expiryDate: "not-a-date",
        },
        trackedMaterial
      )
    )
    expect(errBadExpiry.expiryDate).toBe("errors.field.date")

    // Supplier ID is rejected on production_in
    const errSupplier = fieldErrorsOf(() =>
      normalizeStockLine(
        "production_in",
        {
          materialId: MAT_UUID,
          locationId: LOC_UUID,
          qtyMilli: 100_000n,
          costMicro: 588_235n,
          supplierId: SUPPLIER_UUID,
        },
        untrackedMaterial
      )
    )
    expect(errSupplier.supplierId).toBe("errors.field.reference")
  })
})

