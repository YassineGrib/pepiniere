import { describe, expect, test } from "vitest"
import { ValidationError } from "../errors.ts"
import {
  CARE_WAGE_TASK_MAP,
  careWageTask,
  normalizeCareRecord,
  splitShares,
  type CareRecordRefs,
} from "./records.ts"

const BATCH_1 = "11111111-1111-4111-8111-111111111111"
const BATCH_2 = "22222222-2222-4222-8222-222222222222"
const BATCH_3 = "33333333-3333-4333-8333-333333333333"

const TASK_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const TASK_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

const MAT_FERT = "ffffffff-ffff-4fff-8fff-ffffffffffff"
const MAT_TREAT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const LOC_A = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"

function fieldErrorsOf(input: unknown, refs?: CareRecordRefs): Record<string, string> {
  try {
    normalizeCareRecord(input, refs)
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected a ValidationError")
}

describe("care records domain rules", () => {
  describe("splitShares", () => {
    test("Review Focus 3 & prompt example: [600, 400] → [600000n, 400000n]", () => {
      const shares = splitShares([
        { batchId: BATCH_1, sachets: 600 },
        { batchId: BATCH_2, sachets: 400 },
      ])
      expect(shares).toEqual([
        { batchId: BATCH_1, shareMicro: 600000n },
        { batchId: BATCH_2, shareMicro: 400000n },
      ])
      const total = shares.reduce((acc, s) => acc + s.shareMicro, 0n)
      expect(total).toBe(1000000n)
    })

    test("prompt example: [1, 1, 1] → [333334n, 333333n, 333333n] (ties broken earlier)", () => {
      const shares = splitShares([
        { batchId: BATCH_1, sachets: 1 },
        { batchId: BATCH_2, sachets: 1 },
        { batchId: BATCH_3, sachets: 1 },
      ])
      expect(shares).toEqual([
        { batchId: BATCH_1, shareMicro: 333334n },
        { batchId: BATCH_2, shareMicro: 333333n },
        { batchId: BATCH_3, shareMicro: 333333n },
      ])
      const total = shares.reduce((acc, s) => acc + s.shareMicro, 0n)
      expect(total).toBe(1000000n)
    })

    test("all zero sachets → equal split among batches", () => {
      const shares3 = splitShares([
        { batchId: BATCH_1, sachets: 0 },
        { batchId: BATCH_2, sachets: 0 },
        { batchId: BATCH_3, sachets: 0 },
      ])
      expect(shares3).toEqual([
        { batchId: BATCH_1, shareMicro: 333334n },
        { batchId: BATCH_2, shareMicro: 333333n },
        { batchId: BATCH_3, shareMicro: 333333n },
      ])
      expect(shares3.reduce((acc, s) => acc + s.shareMicro, 0n)).toBe(1000000n)

      const shares2 = splitShares([
        { batchId: BATCH_1, sachets: 0 },
        { batchId: BATCH_2, sachets: 0 },
      ])
      expect(shares2).toEqual([
        { batchId: BATCH_1, shareMicro: 500000n },
        { batchId: BATCH_2, shareMicro: 500000n },
      ])
    })

    test("single batch gets 1 000 000 micro shares", () => {
      expect(splitShares([{ batchId: BATCH_1, sachets: 500 }])).toEqual([
        { batchId: BATCH_1, shareMicro: 1000000n },
      ])
      expect(splitShares([{ batchId: BATCH_1, sachets: 0 }])).toEqual([
        { batchId: BATCH_1, shareMicro: 1000000n },
      ])
    })

    test("empty list returns empty array", () => {
      expect(splitShares([])).toEqual([])
    })

    test("arbitrary batch counts always sum to exactly 1 000 000", () => {
      const counts = [13, 29, 71, 105, 4, 88, 3]
      const input = counts.map((sachets, i) => ({
        batchId: `batch-${i}`,
        sachets,
      }))
      const shares = splitShares(input)
      expect(shares).toHaveLength(7)
      const sum = shares.reduce((acc, s) => acc + s.shareMicro, 0n)
      expect(sum).toBe(1000000n)
    })
  })

  describe("careWageTask", () => {
    test("maps all 5 care step types correctly", () => {
      expect(CARE_WAGE_TASK_MAP).toEqual({
        irrigation: "irrigation",
        fertilization: "treatment",
        treatment: "treatment",
        weeding: "weeding",
        root_pruning: "misc",
      })

      expect(careWageTask("irrigation")).toBe("irrigation")
      expect(careWageTask("fertilization")).toBe("treatment")
      expect(careWageTask("treatment")).toBe("treatment")
      expect(careWageTask("weeding")).toBe("weeding")
      expect(careWageTask("root_pruning")).toBe("misc")
    })

    test("throws RangeError on unknown step type", () => {
      expect(() => careWageTask("unknown")).toThrow(RangeError)
    })
  })

  describe("normalizeCareRecord", () => {
    const validRefs: CareRecordRefs = {
      materials: new Map([
        [MAT_FERT, { baseUnit: "g", tracksLots: true }],
        [MAT_TREAT, { baseUnit: "ml", tracksLots: false }],
      ]),
    }

    test("normalizes a full valid record", () => {
      const input = {
        recordDate: "2026-10-15",
        type: "fertilization",
        batchIds: [BATCH_1, BATCH_2],
        taskIds: [TASK_1, TASK_2],
        waterLitres: "125,5",
        materials: [
          {
            materialId: MAT_FERT,
            locationId: LOC_A,
            lotId: "99999999-9999-4999-8999-999999999999",
            qty: "10,25",
            unit: "kg",
          },
        ],
        labor: { mode: "team", teamQty: 10 },
        notes: "Irrigation et engrais foliaire",
        idempotencyKey: "idemp-001",
      }

      const res = normalizeCareRecord(input, validRefs)
      expect(res.recordDate).toBe("2026-10-15")
      expect(res.type).toBe("fertilization")
      expect(res.batchIds).toEqual([BATCH_1, BATCH_2])
      expect(res.taskIds).toEqual([TASK_1, TASK_2])
      // 125,5 litres = 125 500 milli-litres
      expect(res.waterLitresMilli).toBe(125500n)
      // 10,25 kg = 10 250 g = 10 250 000 milli-g
      expect(res.materials).toEqual([
        {
          materialId: MAT_FERT,
          locationId: LOC_A,
          lotId: "99999999-9999-4999-8999-999999999999",
          qtyMilli: 10250000n,
          unit: "kg",
        },
      ])
      expect(res.labor).toEqual({ mode: "team", teamQty: 10 })
      expect(res.notes).toBe("Irrigation et engrais foliaire")
      expect(res.idempotencyKey).toBe("idemp-001")
    })

    test("normalizes minimal valid record with empty materials and no optional fields", () => {
      const input = {
        recordDate: "2026-10-15",
        type: "weeding",
        batchIds: [BATCH_1],
        idempotencyKey: "idemp-min",
      }

      const res = normalizeCareRecord(input)
      expect(res.recordDate).toBe("2026-10-15")
      expect(res.type).toBe("weeding")
      expect(res.batchIds).toEqual([BATCH_1])
      expect(res.taskIds).toEqual([])
      expect(res.waterLitresMilli).toBeNull()
      expect(res.materials).toEqual([])
      expect(res.labor).toBeNull()
      expect(res.notes).toBeNull()
      expect(res.idempotencyKey).toBe("idemp-min")
    })

    test("accepts waterLitres 0 and 0n", () => {
      const res0 = normalizeCareRecord({
        recordDate: "2026-10-15",
        type: "irrigation",
        batchIds: [BATCH_1],
        waterLitres: "0",
        idempotencyKey: "k0",
      })
      expect(res0.waterLitresMilli).toBe(0n)

      const res0Num = normalizeCareRecord({
        recordDate: "2026-10-15",
        type: "irrigation",
        batchIds: [BATCH_1],
        waterLitres: 0,
        idempotencyKey: "k0n",
      })
      expect(res0Num.waterLitresMilli).toBe(0n)
    })

    test("rejects invalid input type", () => {
      expect(() => normalizeCareRecord(null)).toThrow(ValidationError)
      expect(() => normalizeCareRecord("not an object")).toThrow(ValidationError)
      expect(() => normalizeCareRecord([])).toThrow(ValidationError)
    })

    test("validates recordDate: required ISO", () => {
      expect(
        fieldErrorsOf({
          type: "irrigation",
          batchIds: [BATCH_1],
          idempotencyKey: "k",
        }).recordDate
      ).toBe("errors.field.required")

      expect(
        fieldErrorsOf({
          recordDate: "2026-02-30",
          type: "irrigation",
          batchIds: [BATCH_1],
          idempotencyKey: "k",
        }).recordDate
      ).toBe("errors.field.date")
    })

    test("validates type: required CARE_STEP_TYPES", () => {
      expect(
        fieldErrorsOf({
          recordDate: "2026-10-15",
          batchIds: [BATCH_1],
          idempotencyKey: "k",
        }).type
      ).toBe("errors.field.required")

      expect(
        fieldErrorsOf({
          recordDate: "2026-10-15",
          type: "pruning", // invalid choice
          batchIds: [BATCH_1],
          idempotencyKey: "k",
        }).type
      ).toBe("errors.field.choice")
    })

    test("validates batchIds: 1..200 unique UUIDs", () => {
      expect(
        fieldErrorsOf({
          recordDate: "2026-10-15",
          type: "irrigation",
          batchIds: [],
          idempotencyKey: "k",
        }).batchIds
      ).toBe("errors.field.required")

      expect(
        fieldErrorsOf({
          recordDate: "2026-10-15",
          type: "irrigation",
          batchIds: ["invalid-uuid"],
          idempotencyKey: "k",
        })["batchIds.0"]
      ).toBe("errors.field.reference")

      // Duplicate batchIds
      const dupeErrors = fieldErrorsOf({
        recordDate: "2026-10-15",
        type: "irrigation",
        batchIds: [BATCH_1, BATCH_1],
        idempotencyKey: "k",
      })
      expect(dupeErrors.batchIds).toBe("errors.field.duplicate")
      expect(dupeErrors["batchIds.1"]).toBe("errors.field.duplicate")

      // Exceeds 200 batches
      const tooManyBatches = Array.from({ length: 201 }, (_, i) =>
        `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`
      )
      expect(
        fieldErrorsOf({
          recordDate: "2026-10-15",
          type: "irrigation",
          batchIds: tooManyBatches,
          idempotencyKey: "k",
        }).batchIds
      ).toBe("errors.field.range")
    })

    test("validates taskIds: unique UUIDs when provided", () => {
      const errors = fieldErrorsOf({
        recordDate: "2026-10-15",
        type: "irrigation",
        batchIds: [BATCH_1],
        taskIds: [TASK_1, "invalid", TASK_1],
        idempotencyKey: "k",
      })
      expect(errors["taskIds.1"]).toBe("errors.field.reference")
      expect(errors["taskIds.2"]).toBe("errors.field.duplicate")
      expect(errors.taskIds).toBe("errors.field.duplicate")
    })

    test("validates waterLitres numeric formats", () => {
      expect(
        fieldErrorsOf({
          recordDate: "2026-10-15",
          type: "irrigation",
          batchIds: [BATCH_1],
          waterLitres: "-5",
          idempotencyKey: "k",
        }).waterLitres
      ).toBe("errors.field.range")

      expect(
        fieldErrorsOf({
          recordDate: "2026-10-15",
          type: "irrigation",
          batchIds: [BATCH_1],
          waterLitres: "1.500", // ambiguous 3 digits dot separator
          idempotencyKey: "k",
        }).waterLitres
      ).toBe("errors.field.ambiguousNumber")

      expect(
        fieldErrorsOf({
          recordDate: "2026-10-15",
          type: "irrigation",
          batchIds: [BATCH_1],
          waterLitres: "10.1234", // 4 decimals
          idempotencyKey: "k",
        }).waterLitres
      ).toBe("errors.field.decimals")

      expect(
        fieldErrorsOf({
          recordDate: "2026-10-15",
          type: "irrigation",
          batchIds: [BATCH_1],
          waterLitres: "abc",
          idempotencyKey: "k",
        }).waterLitres
      ).toBe("errors.field.number")
    })

    test("validates materials lines: materialId, locationId, lotId, unit, qty", () => {
      const errors = fieldErrorsOf(
        {
          recordDate: "2026-10-15",
          type: "treatment",
          batchIds: [BATCH_1],
          materials: [
            {
              // missing materialId & locationId & unit & qty
            },
            {
              materialId: MAT_FERT, // tracksLots is true in refs
              locationId: LOC_A,
              qty: "10",
              unit: "kg",
              // lotId missing
            },
            {
              materialId: MAT_TREAT, // baseUnit is ml (volume)
              locationId: LOC_A,
              qty: "5",
              unit: "kg", // unit mismatch (mass vs volume)
            },
            {
              materialId: MAT_FERT, // baseUnit is g (mass)
              locationId: LOC_A,
              lotId: "99999999-9999-4999-8999-999999999999",
              qty: "-1",
              unit: "kg", // valid dimension, but negative qty
            },
          ],
          idempotencyKey: "k",
        },
        validRefs
      )

      expect(errors["materials.0.materialId"]).toBe("errors.field.required")
      expect(errors["materials.0.locationId"]).toBe("errors.field.required")
      expect(errors["materials.0.unit"]).toBe("errors.field.required")
      expect(errors["materials.0.qty"]).toBe("errors.field.required")

      expect(errors["materials.1.lotId"]).toBe("errors.stock.lotRequired")

      expect(errors["materials.2.unit"]).toBe("errors.stock.unitMismatch")
      expect(errors["materials.2.qty"]).toBe("errors.stock.unitMismatch")
      expect(errors["materials.3.qty"]).toBe("errors.field.range")
    })

    test("validates notes length ≤ 500", () => {
      const longNotes = "x".repeat(501)
      expect(
        fieldErrorsOf({
          recordDate: "2026-10-15",
          type: "irrigation",
          batchIds: [BATCH_1],
          notes: longNotes,
          idempotencyKey: "k",
        }).notes
      ).toBe("errors.field.range")
    })

    test("validates idempotencyKey: required, ≤ 100", () => {
      expect(
        fieldErrorsOf({
          recordDate: "2026-10-15",
          type: "irrigation",
          batchIds: [BATCH_1],
        }).idempotencyKey
      ).toBe("errors.field.required")

      expect(
        fieldErrorsOf({
          recordDate: "2026-10-15",
          type: "irrigation",
          batchIds: [BATCH_1],
          idempotencyKey: "   ",
        }).idempotencyKey
      ).toBe("errors.field.required")

      expect(
        fieldErrorsOf({
          recordDate: "2026-10-15",
          type: "irrigation",
          batchIds: [BATCH_1],
          idempotencyKey: "k".repeat(101),
        }).idempotencyKey
      ).toBe("errors.field.range")
    })
  })
})
