import { describe, expect, test } from "vitest"
import { ValidationError } from "../errors.ts"
import {
  checkNurseryStock,
  normalizeNurseryLine,
  NURSERY_LOSS_REASONS,
  NURSERY_MOVEMENT_TYPES,
  splitReady,
} from "./stock.ts"

function fieldErrorsOf(fn: () => unknown): Record<string, string> {
  try {
    fn()
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected ValidationError")
}

const BATCH_UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const LOC_A = "11111111-1111-4111-8111-111111111111"
const LOC_B = "22222222-2222-4222-8222-222222222222"
const LOC_C = "33333333-3333-4333-8333-333333333333"

describe("nursery stock domain rules", () => {
  describe("splitReady", () => {
    test("Review Focus 2: 850 healthy split 500 @ Planche A + 350 @ Planche B", () => {
      const split = [
        { locationId: LOC_A, qty: 500 },
        { locationId: LOC_B, qty: 350 },
      ]
      const result = splitReady(850, split)
      expect(result).toEqual([
        { locationId: LOC_A, qty: 500 },
        { locationId: LOC_B, qty: 350 },
      ])
    })

    test("refuses split where sum does not equal healthy count", () => {
      const split = [
        { locationId: LOC_A, qty: 500 },
        { locationId: LOC_B, qty: 300 }, // sum 800 != 850
      ]
      const errors = fieldErrorsOf(() => splitReady(850, split))
      expect(errors.split).toBe("errors.quality.splitMismatch")
    })

    test("refuses empty split or non-array", () => {
      expect(fieldErrorsOf(() => splitReady(100, [])).split).toBe(
        "errors.quality.splitMismatch"
      )
      expect(fieldErrorsOf(() => splitReady(100, null)).split).toBe(
        "errors.quality.splitMismatch"
      )
    })

    test("refuses more than 10 location rows", () => {
      const elevenRows = Array.from({ length: 11 }, (_, i) => ({
        locationId: `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
        qty: 10,
      }))
      const errors = fieldErrorsOf(() => splitReady(110, elevenRows))
      expect(errors.split).toBe("errors.field.range")
    })

    test("refuses duplicate locations in split", () => {
      const split = [
        { locationId: LOC_A, qty: 50 },
        { locationId: LOC_A, qty: 50 },
      ]
      const errors = fieldErrorsOf(() => splitReady(100, split))
      expect(errors["split.1.locationId"]).toBe("errors.field.duplicate")
      expect(errors.split).toBe("errors.field.duplicate")
    })

    test("refuses non-positive or non-integer quantities in split", () => {
      const split = [
        { locationId: LOC_A, qty: 0 },
        { locationId: LOC_B, qty: -10 },
        { locationId: LOC_C, qty: 10.5 },
      ]
      const errors = fieldErrorsOf(() => splitReady(100, split))
      expect(errors["split.0.qty"]).toBe("errors.field.range")
      expect(errors["split.1.qty"]).toBe("errors.field.range")
      expect(errors["split.2.qty"]).toBe("errors.field.number")
    })

    test("refuses invalid location UUID in split", () => {
      const split = [{ locationId: "not-a-uuid", qty: 100 }]
      const errors = fieldErrorsOf(() => splitReady(100, split))
      expect(errors["split.0.locationId"]).toBe("errors.field.reference")
    })
  })

  describe("normalizeNurseryLine", () => {
    describe("transfer", () => {
      test("normalizes valid transfer line", () => {
        const input = {
          batchId: BATCH_UUID,
          locationId: LOC_A,
          toLocationId: LOC_B,
          qty: 200,
          reason: "Déplacement vers zone d'endurcissement",
        }
        const result = normalizeNurseryLine("transfer", input)
        expect(result).toEqual({
          batchId: BATCH_UUID,
          locationId: LOC_A,
          toLocationId: LOC_B,
          qty: 200,
          reason: "Déplacement vers zone d'endurcissement",
        })
      })

      test("refuses transfer to same location", () => {
        const input = {
          batchId: BATCH_UUID,
          locationId: LOC_A,
          toLocationId: LOC_A,
          qty: 100,
        }
        const errors = fieldErrorsOf(() => normalizeNurseryLine("transfer", input))
        expect(errors.toLocationId).toBe("errors.stock.sameLocation")
      })

      test("requires toLocationId for transfer", () => {
        const input = {
          batchId: BATCH_UUID,
          locationId: LOC_A,
          qty: 100,
        }
        const errors = fieldErrorsOf(() => normalizeNurseryLine("transfer", input))
        expect(errors.toLocationId).toBe("errors.field.required")
      })

      test("requires positive integer quantity for transfer", () => {
        const errors = fieldErrorsOf(() =>
          normalizeNurseryLine("transfer", {
            batchId: BATCH_UUID,
            locationId: LOC_A,
            toLocationId: LOC_B,
            qty: -10,
          })
        )
        expect(errors.qty).toBe("errors.field.range")
      })
    })

    describe("loss", () => {
      test("normalizes valid loss line with cause", () => {
        const input = {
          batchId: BATCH_UUID,
          locationId: LOC_A,
          qty: 15,
          reason: "drought",
        }
        const result = normalizeNurseryLine("loss", input)
        expect(result).toEqual({
          batchId: BATCH_UUID,
          locationId: LOC_A,
          toLocationId: null,
          qty: 15,
          reason: "drought",
        })
      })

      test("requires reason from NURSERY_LOSS_REASONS for loss", () => {
        const missingErrors = fieldErrorsOf(() =>
          normalizeNurseryLine("loss", {
            batchId: BATCH_UUID,
            locationId: LOC_A,
            qty: 15,
          })
        )
        expect(missingErrors.reason).toBe("errors.field.required")

        const invalidErrors = fieldErrorsOf(() =>
          normalizeNurseryLine("loss", {
            batchId: BATCH_UUID,
            locationId: LOC_A,
            qty: 15,
            reason: "alien_invasion",
          })
        )
        expect(invalidErrors.reason).toBe("errors.field.choice")
      })

      test("supports all standard loss reasons including closing", () => {
        for (const reason of NURSERY_LOSS_REASONS) {
          const result = normalizeNurseryLine("loss", {
            batchId: BATCH_UUID,
            locationId: LOC_A,
            qty: 5,
            reason,
          })
          expect(result.reason).toBe(reason)
        }
      })
    })

    describe("adjustment", () => {
      test("normalizes positive and negative adjustments with explanation", () => {
        const pos = normalizeNurseryLine("adjustment", {
          batchId: BATCH_UUID,
          locationId: LOC_A,
          qty: 25,
          reason: "Inventaire physique: 25 plants retrouvés",
        })
        expect(pos.qty).toBe(25)
        expect(pos.toLocationId).toBeNull()

        const neg = normalizeNurseryLine("adjustment", {
          batchId: BATCH_UUID,
          locationId: LOC_A,
          qty: -10,
          reason: "Erreur de saisie précédente",
        })
        expect(neg.qty).toBe(-10)
      })

      test("refuses adjustment of zero", () => {
        const errors = fieldErrorsOf(() =>
          normalizeNurseryLine("adjustment", {
            batchId: BATCH_UUID,
            locationId: LOC_A,
            qty: 0,
            reason: "Aucun changement",
          })
        )
        expect(errors.qty).toBe("errors.field.range")
      })

      test("requires reason text for adjustment", () => {
        const errors = fieldErrorsOf(() =>
          normalizeNurseryLine("adjustment", {
            batchId: BATCH_UUID,
            locationId: LOC_A,
            qty: 10,
          })
        )
        expect(errors.reason).toBe("errors.field.required")
      })
    })
  })

  describe("checkNurseryStock", () => {
    test("Review Focus 4: loss of 600 on a 500 balance refused with available 500", () => {
      try {
        checkNurseryStock(500, 600)
        expect.unreachable("expected ValidationError")
      } catch (error) {
        expect(error).toBeInstanceOf(ValidationError)
        const err = error as ValidationError
        expect(err.fieldErrors.qty).toBe("errors.nurseryStock.insufficient")
        expect(err.params).toEqual({ available: 500 })
      }
    })

    test("passes when balance is sufficient", () => {
      expect(() => checkNurseryStock(500, 500)).not.toThrow()
      expect(() => checkNurseryStock(500, 300)).not.toThrow()
    })
  })

  describe("NURSERY_MOVEMENT_TYPES", () => {
    test("defines the 6 nursery stock movement types", () => {
      expect(NURSERY_MOVEMENT_TYPES).toEqual([
        "ready_in",
        "transfer_out",
        "transfer_in",
        "loss",
        "adjustment",
        "reversal",
      ])
    })
  })
})
