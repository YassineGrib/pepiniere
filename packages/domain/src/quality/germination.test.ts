import { describe, expect, test } from "vitest"
import { ValidationError } from "../errors.ts"
import {
  canGerminationTransition,
  estimateGerminated,
  GERMINATION_STATUSES,
  germinationRate,
  normalizeGerminationCount,
} from "./germination.ts"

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

describe("germination domain rules", () => {
  describe("normalizeGerminationCount", () => {
    test("normalizes a valid full count", () => {
      const input = {
        date: "2026-10-20",
        method: "full",
        inspected: 1000,
        germinated: 920,
        notes: "Comptage complet 10 jours après semis",
        batchId: BATCH_UUID,
      }
      const result = normalizeGerminationCount(input)
      expect(result).toEqual({
        date: "2026-10-20",
        method: "full",
        samplePct: null,
        inspected: 1000,
        germinated: 920,
        notes: "Comptage complet 10 jours après semis",
        batchId: BATCH_UUID,
      })
    })

    test("defaults method and samplePct from policy", () => {
      const policy = { method: "sample" as const, samplePct: 10 }
      const input = {
        date: "2026-10-20",
        inspected: 100,
        germinated: 92,
      }
      const result = normalizeGerminationCount(input, policy)
      expect(result.method).toBe("sample")
      expect(result.samplePct).toBe(10)
      expect(result.inspected).toBe(100)
      expect(result.germinated).toBe(92)
    })

    test("defaults from full policies record with quality.count_method key", () => {
      const policies = {
        "quality.count_method": { method: "sample" as const, samplePct: 15 },
      }
      const input = {
        countDate: "2026-10-20",
        inspected: 150,
        germinated: 140,
      }
      const result = normalizeGerminationCount(input, policies)
      expect(result.date).toBe("2026-10-20")
      expect(result.method).toBe("sample")
      expect(result.samplePct).toBe(15)
    })

    test("allows overriding policy method and samplePct", () => {
      const policy = { method: "full" as const }
      const input = {
        date: "2026-10-20",
        method: "sample",
        samplePct: 20,
        inspected: 200,
        germinated: 185,
      }
      const result = normalizeGerminationCount(input, policy)
      expect(result.method).toBe("sample")
      expect(result.samplePct).toBe(20)
    })

    test("validates required fields", () => {
      const errors = fieldErrorsOf(() =>
        normalizeGerminationCount({})
      )
      expect(errors.date).toBe("errors.field.required")
      expect(errors.inspected).toBe("errors.field.required")
      expect(errors.germinated).toBe("errors.field.required")
    })

    test("validates date format", () => {
      const errors = fieldErrorsOf(() =>
        normalizeGerminationCount({
          date: "not-a-date",
          inspected: 100,
          germinated: 90,
        })
      )
      expect(errors.date).toBe("errors.field.date")
    })

    test("validates method choices", () => {
      const errors = fieldErrorsOf(() =>
        normalizeGerminationCount({
          date: "2026-10-20",
          method: "unsupported",
          inspected: 100,
          germinated: 90,
        })
      )
      expect(errors.method).toBe("errors.field.choice")
    })

    test("validates samplePct constraints (1..100 integer)", () => {
      const missingPctErrors = fieldErrorsOf(() =>
        normalizeGerminationCount({
          date: "2026-10-20",
          method: "sample",
          inspected: 100,
          germinated: 90,
        })
      )
      expect(missingPctErrors.samplePct).toBe("errors.field.required")

      const rangeErrors = fieldErrorsOf(() =>
        normalizeGerminationCount({
          date: "2026-10-20",
          method: "sample",
          samplePct: 105,
          inspected: 100,
          germinated: 90,
        })
      )
      expect(rangeErrors.samplePct).toBe("errors.field.range")

      const nonIntErrors = fieldErrorsOf(() =>
        normalizeGerminationCount({
          date: "2026-10-20",
          method: "sample",
          samplePct: 10.5,
          inspected: 100,
          germinated: 90,
        })
      )
      expect(nonIntErrors.samplePct).toBe("errors.field.number")
    })

    test("validates inspected must be positive integer", () => {
      const zeroErrors = fieldErrorsOf(() =>
        normalizeGerminationCount({
          date: "2026-10-20",
          inspected: 0,
          germinated: 0,
        })
      )
      expect(zeroErrors.inspected).toBe("errors.field.range")

      const nonIntErrors = fieldErrorsOf(() =>
        normalizeGerminationCount({
          date: "2026-10-20",
          inspected: "50.5",
          germinated: 10,
        })
      )
      expect(nonIntErrors.inspected).toBe("errors.field.number")
    })

    test("validates germinated must be integer between 0 and inspected", () => {
      const negativeErrors = fieldErrorsOf(() =>
        normalizeGerminationCount({
          date: "2026-10-20",
          inspected: 100,
          germinated: -5,
        })
      )
      expect(negativeErrors.germinated).toBe("errors.field.range")

      const exceedErrors = fieldErrorsOf(() =>
        normalizeGerminationCount({
          date: "2026-10-20",
          inspected: 100,
          germinated: 105,
        })
      )
      expect(exceedErrors.germinated).toBe("errors.field.range")
    })

    test("validates notes <= 500 chars", () => {
      const errors = fieldErrorsOf(() =>
        normalizeGerminationCount({
          date: "2026-10-20",
          inspected: 100,
          germinated: 90,
          notes: "x".repeat(501),
        })
      )
      expect(errors.notes).toBe("errors.field.range")
    })

    test("validates batchId UUID format", () => {
      const errors = fieldErrorsOf(() =>
        normalizeGerminationCount({
          date: "2026-10-20",
          inspected: 100,
          germinated: 90,
          batchId: "bad-uuid",
        })
      )
      expect(errors.batchId).toBe("errors.field.reference")
    })
  })

  describe("estimateGerminated", () => {
    test("Review Focus 1 & spec: 1 000 sown, 100 inspected, 92 germinated -> 920", () => {
      const result = estimateGerminated({
        method: "sample",
        inspected: 100,
        germinated: 92,
        sownSachets: 1000,
      })
      expect(result).toBe(920)
    })

    test("full method returns germinated count directly", () => {
      const result = estimateGerminated({
        method: "full",
        inspected: 500,
        germinated: 480,
        sownSachets: 500,
      })
      expect(result).toBe(480)
    })

    test("rounds half away from zero", () => {
      // 3 sown, 2 inspected, 1 germinated: 1 * 3 / 2 = 1.5 -> 2
      expect(
        estimateGerminated({
          method: "sample",
          inspected: 2,
          germinated: 1,
          sownSachets: 3,
        })
      ).toBe(2)

      // 950 sown, 100 inspected, 91 germinated: 91 * 950 / 100 = 86450 / 100 = 864.5 -> 865
      expect(
        estimateGerminated({
          method: "sample",
          inspected: 100,
          germinated: 91,
          sownSachets: 950,
        })
      ).toBe(865)
    })

    test("throws RangeError on non-positive inspected or negative counts", () => {
      expect(() =>
        estimateGerminated({
          method: "sample",
          inspected: 0,
          germinated: 0,
          sownSachets: 100,
        })
      ).toThrow(RangeError)

      expect(() =>
        estimateGerminated({
          method: "sample",
          inspected: 10,
          germinated: -1,
          sownSachets: 100,
        })
      ).toThrow(RangeError)
    })
  })

  describe("germinationRate", () => {
    test("calculates decimal ratio germinated / inspected", () => {
      expect(germinationRate(92, 100)).toBe(0.92)
      expect(germinationRate(0, 100)).toBe(0)
      expect(germinationRate(10, 0)).toBe(0)
    })
  })

  describe("canGerminationTransition", () => {
    test("draft transitions to approved", () => {
      expect(GERMINATION_STATUSES).toEqual(["draft", "approved"])
      expect(canGerminationTransition("draft", "approved")).toBe(true)
      expect(canGerminationTransition("draft", "approve")).toBe(true)
      expect(canGerminationTransition("draft", "cancelled")).toBe(false)
      expect(canGerminationTransition("approved", "draft")).toBe(false)
      expect(canGerminationTransition("approved", "approved")).toBe(false)
    })
  })
})
