import { describe, expect, test } from "vitest"
import { ValidationError } from "../errors.ts"
import {
  canBatchQualityTransition,
  canQualityTransition,
  estimateHealthy,
  LOSS_CAUSES,
  normalizeQualityCheck,
  QUALITY_CRITERIA_KEYS,
  QUALITY_STATUSES,
  type QualityCriteriaSnapshot,
} from "./checks.ts"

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
const SPECIES_UUID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"

describe("quality checks domain rules", () => {
  const sampleCriteria: QualityCriteriaSnapshot = {
    speciesId: SPECIES_UUID,
    minAgeDays: 90,
    minHeightCm: 25,
    minStemMm: 4.5,
    rootCriteria: "Pivot bien développé",
    hardeningDays: 14,
  }

  describe("normalizeQualityCheck", () => {
    test("normalizes a valid quality check with criteria checklist and losses", () => {
      const input = {
        date: "2026-11-01",
        method: "sample",
        samplePct: 10,
        inspected: 100,
        healthy: 85,
        weak: 10,
        rejected: 5,
        losses: [
          { cause: "disease", count: 3 },
          { cause: "pests", count: 2 },
        ],
        criteriaChecklist: {
          minAgeDays: true,
          minHeightCm: true,
          minStemMm: true,
          rootCriteria: true,
          hardeningDays: false,
        },
        notes: "Contrôle pré-livraison",
        batchId: BATCH_UUID,
      }

      const result = normalizeQualityCheck(input, sampleCriteria)
      expect(result.date).toBe("2026-11-01")
      expect(result.method).toBe("sample")
      expect(result.samplePct).toBe(10)
      expect(result.inspected).toBe(100)
      expect(result.healthy).toBe(85)
      expect(result.weak).toBe(10)
      expect(result.rejected).toBe(5)
      expect(result.losses).toEqual([
        { cause: "disease", count: 3 },
        { cause: "pests", count: 2 },
      ])
      expect(result.criteriaChecklist).toEqual({
        minAgeDays: true,
        minHeightCm: true,
        minStemMm: true,
        rootCriteria: true,
        hardeningDays: false,
      })
      expect(result.notes).toBe("Contrôle pré-livraison")
      expect(result.batchId).toBe(BATCH_UUID)
    })

    test("refuses counts mismatch: healthy + weak + rejected != inspected", () => {
      // 80 + 10 + 5 = 95 != 100
      const errors = fieldErrorsOf(() =>
        normalizeQualityCheck(
          {
            date: "2026-11-01",
            inspected: 100,
            healthy: 80,
            weak: 10,
            rejected: 5,
          },
          null
        )
      )
      expect(errors.inspected).toBe("errors.quality.countsMismatch")
    })

    test("refuses losses sum exceeding rejected count", () => {
      // rejected is 5, but losses sum to 4 + 2 = 6
      const errors = fieldErrorsOf(() =>
        normalizeQualityCheck(
          {
            date: "2026-11-01",
            inspected: 100,
            healthy: 85,
            weak: 10,
            rejected: 5,
            losses: [
              { cause: "disease", count: 4 },
              { cause: "drought", count: 2 },
            ],
          },
          null
        )
      )
      expect(errors.losses).toBe("errors.quality.lossesExceedRejected")
    })

    test("allows losses sum strictly less than or equal to rejected", () => {
      const result = normalizeQualityCheck(
        {
          date: "2026-11-01",
          inspected: 100,
          healthy: 85,
          weak: 10,
          rejected: 5,
          losses: [{ cause: "disease", count: 2 }],
        },
        null
      )
      expect(result.rejected).toBe(5)
      expect(result.losses).toHaveLength(1)
    })

    test("extracts checklist booleans only for criteria present in snapshot", () => {
      const partialCriteria: QualityCriteriaSnapshot = {
        speciesId: SPECIES_UUID,
        minHeightCm: 20,
        rootCriteria: "Racines saines",
        minAgeDays: null,
      }

      const input = {
        date: "2026-11-01",
        inspected: 50,
        healthy: 50,
        weak: 0,
        rejected: 0,
        criteriaChecklist: {
          minHeightCm: true,
          rootCriteria: false,
          minAgeDays: true, // Should be ignored because minAgeDays is null in snapshot
          unrelatedField: true, // Should be ignored
        },
      }

      const result = normalizeQualityCheck(input, partialCriteria)
      expect(result.criteriaChecklist).toEqual({
        minHeightCm: true,
        rootCriteria: false,
      })
    })

    test("handles null criteria snapshot gracefully", () => {
      const input = {
        date: "2026-11-01",
        inspected: 50,
        healthy: 50,
        weak: 0,
        rejected: 0,
      }
      const result = normalizeQualityCheck(input, null)
      expect(result.criteriaSnapshot).toBeNull()
      expect(result.criteriaChecklist).toEqual({})
    })

    test("validates required fields and numerical constraints", () => {
      const errors = fieldErrorsOf(() => normalizeQualityCheck({}, null))
      expect(errors.date).toBe("errors.field.required")
      expect(errors.inspected).toBe("errors.field.required")
      expect(errors.healthy).toBe("errors.field.required")
      expect(errors.weak).toBe("errors.field.required")
      expect(errors.rejected).toBe("errors.field.required")
    })

    test("validates loss causes and line counts", () => {
      const errors = fieldErrorsOf(() =>
        normalizeQualityCheck(
          {
            date: "2026-11-01",
            inspected: 10,
            healthy: 8,
            weak: 1,
            rejected: 1,
            losses: [
              { cause: "alien_invasion", count: 1 },
              { cause: "disease", count: -1 },
            ],
          },
          null
        )
      )
      expect(errors["losses.0.cause"]).toBe("errors.field.choice")
      expect(errors["losses.1.count"]).toBe("errors.field.range")
    })
  })

  describe("estimateHealthy", () => {
    test("Review Focus 1 & spec: 100 inspected, 85 healthy, available 920 -> 782", () => {
      const result = estimateHealthy({
        method: "sample",
        inspected: 100,
        healthy: 85,
        availableSachets: 920,
      })
      expect(result).toBe(782)
    })

    test("full count returns healthy directly", () => {
      const result = estimateHealthy({
        method: "full",
        inspected: 500,
        healthy: 420,
        availableSachets: 500,
      })
      expect(result).toBe(420)
    })

    test("sample count rounds half away from zero", () => {
      // 85 * 921 / 100 = 78285 / 100 = 782.85 -> 783
      expect(
        estimateHealthy({
          method: "sample",
          inspected: 100,
          healthy: 85,
          availableSachets: 921,
        })
      ).toBe(783)
    })

    test("throws RangeError on non-positive inspected or negative numbers", () => {
      expect(() =>
        estimateHealthy({
          method: "sample",
          inspected: 0,
          healthy: 10,
          availableSachets: 100,
        })
      ).toThrow(RangeError)

      expect(() =>
        estimateHealthy({
          method: "sample",
          inspected: 10,
          healthy: -1,
          availableSachets: 100,
        })
      ).toThrow(RangeError)
    })
  })

  describe("canQualityTransition", () => {
    test("supports draft -> approved and draft -> cancelled", () => {
      expect(QUALITY_STATUSES).toEqual(["draft", "approved", "cancelled"])
      expect(canQualityTransition("draft", "approved")).toBe(true)
      expect(canQualityTransition("draft", "approve")).toBe(true)
      expect(canQualityTransition("draft", "cancelled")).toBe(true)
      expect(canQualityTransition("draft", "cancel")).toBe(true)
      expect(canQualityTransition("approved", "cancelled")).toBe(false)
      expect(canQualityTransition("cancelled", "approved")).toBe(false)
    })
  })

  describe("canBatchQualityTransition", () => {
    test("growing -> quality_review on start_quality", () => {
      expect(canBatchQualityTransition("growing", "start_quality")).toBe(true)
      expect(canBatchQualityTransition("growing", "quality_review")).toBe(true)
      expect(canBatchQualityTransition("ready", "start_quality")).toBe(false)
      expect(canBatchQualityTransition("draft", "start_quality")).toBe(false)
    })

    test("quality_review -> ready when healthy > 0", () => {
      expect(
        canBatchQualityTransition("quality_review", "approve_quality", { healthy: 85 })
      ).toBe(true)
      expect(
        canBatchQualityTransition("quality_review", "ready", { healthy: 85 })
      ).toBe(true)
    })

    test("quality_review -> growing when healthy = 0", () => {
      expect(
        canBatchQualityTransition("quality_review", "approve_quality", { healthy: 0 })
      ).toBe(true)
      expect(
        canBatchQualityTransition("quality_review", "growing", { healthy: 0 })
      ).toBe(true)
      expect(
        canBatchQualityTransition("quality_review", "ready", { healthy: 0 })
      ).toBe(false)
    })

    test("ready -> ready on later checks with healthy > 0", () => {
      expect(
        canBatchQualityTransition("ready", "approve_quality", { healthy: 50 })
      ).toBe(true)
      expect(
        canBatchQualityTransition("ready", "approve_quality", { healthy: 0 })
      ).toBe(false)
    })

    test("ready -> closed on close", () => {
      expect(canBatchQualityTransition("ready", "close")).toBe(true)
      expect(canBatchQualityTransition("ready", "closed")).toBe(true)
      expect(canBatchQualityTransition("growing", "close")).toBe(false)
      expect(canBatchQualityTransition("quality_review", "close")).toBe(false)
    })
  })

  describe("constants", () => {
    test("defines LOSS_CAUSES and QUALITY_CRITERIA_KEYS", () => {
      expect(LOSS_CAUSES).toEqual([
        "disease",
        "drought",
        "pests",
        "damage",
        "other",
      ])
      expect(QUALITY_CRITERIA_KEYS).toEqual([
        "minAgeDays",
        "minHeightCm",
        "minStemMm",
        "rootCriteria",
        "hardeningDays",
      ])
    })
  })
})
