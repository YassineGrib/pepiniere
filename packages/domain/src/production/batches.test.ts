import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import {
  availabilityNeeds,
  BATCH_ACTIONS,
  BATCH_STATUSES,
  canBatchTransition,
  normalizeBatch,
  type BatchAction,
  type BatchStatus,
} from "./batches.ts"

function fieldErrorsOf(fn: () => unknown): Record<string, string> {
  try {
    fn()
  } catch (error) {
    if (error instanceof ValidationError) return error.fieldErrors
    throw error
  }
  throw new Error("expected ValidationError")
}

const SPECIES_UUID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
const SACHET_UUID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
const RECIPE_UUID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
const LOC_UUID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd"

describe("canBatchTransition", () => {
  // Expected transition matrix: status x action -> boolean (default without healthy context)
  const expectedMatrix: Record<BatchStatus, Record<BatchAction, boolean>> = {
    draft: {
      plan: true,
      start: true,
      finish: false,
      cancel: true,
      edit: true,
      start_quality: false,
      approve_quality: false,
      close: false,
    },
    planned: {
      plan: false,
      start: true,
      finish: false,
      cancel: true,
      edit: true,
      start_quality: false,
      approve_quality: false,
      close: false,
    },
    in_production: {
      plan: false,
      start: false,
      finish: true,
      cancel: true,
      edit: false,
      start_quality: false,
      approve_quality: false,
      close: false,
    },
    growing: {
      plan: false,
      start: false,
      finish: false,
      cancel: true,
      edit: false,
      start_quality: true,
      approve_quality: false,
      close: false,
    },
    quality_review: {
      plan: false,
      start: false,
      finish: false,
      cancel: false,
      edit: false,
      start_quality: false,
      approve_quality: true,
      close: false,
    },
    ready: {
      plan: false,
      start: false,
      finish: false,
      cancel: false,
      edit: false,
      start_quality: false,
      approve_quality: true,
      close: true,
    },
    closed: {
      plan: false,
      start: false,
      finish: false,
      cancel: false,
      edit: false,
      start_quality: false,
      approve_quality: false,
      close: false,
    },
    cancelled: {
      plan: false,
      start: false,
      finish: false,
      cancel: false,
      edit: false,
      start_quality: false,
      approve_quality: false,
      close: false,
    },
  }

  test.each(
    BATCH_STATUSES.flatMap((status) =>
      BATCH_ACTIONS.map((action) => ({
        status,
        action,
        expected: expectedMatrix[status][action],
      }))
    )
  )(
    "transition from $status with action $action -> $expected",
    ({ status, action, expected }) => {
      expect(canBatchTransition(status, action)).toBe(expected)
    }
  )

  test("approve_quality distinguishes healthy > 0 vs healthy = 0", () => {
    // quality_review: healthy > 0 -> ready; healthy = 0 -> returns to growing
    expect(canBatchTransition("quality_review", "approve_quality", { healthy: 100 })).toBe(true)
    expect(canBatchTransition("quality_review", "approve_quality", { healthy: 0 })).toBe(true)
    expect(canBatchTransition("quality_review", "approve_quality", 50)).toBe(true)
    expect(canBatchTransition("quality_review", "approve_quality", 0)).toBe(true)

    // ready: healthy > 0 -> remains ready; healthy = 0 -> not permitted (batch stays ready)
    expect(canBatchTransition("ready", "approve_quality", { healthy: 100 })).toBe(true)
    expect(canBatchTransition("ready", "approve_quality", { healthy: 0 })).toBe(false)
    expect(canBatchTransition("ready", "approve_quality", 50)).toBe(true)
    expect(canBatchTransition("ready", "approve_quality", 0)).toBe(false)

    // other statuses cannot approve_quality regardless of healthy
    expect(canBatchTransition("growing", "approve_quality", { healthy: 100 })).toBe(false)
    expect(canBatchTransition("growing", "approve_quality", { healthy: 0 })).toBe(false)
    expect(canBatchTransition("closed", "approve_quality", { healthy: 100 })).toBe(false)
  })

  test("close transitions only from ready", () => {
    expect(canBatchTransition("ready", "close")).toBe(true)
    expect(canBatchTransition("growing", "close")).toBe(false)
    expect(canBatchTransition("quality_review", "close")).toBe(false)
    expect(canBatchTransition("closed", "close")).toBe(false)
    expect(canBatchTransition("draft", "close")).toBe(false)
  })
})

describe("normalizeBatch", () => {
  test("normalizes valid batch", () => {
    const input = {
      speciesId: SPECIES_UUID,
      sachetTypeId: SACHET_UUID,
      recipeId: RECIPE_UUID,
      plannedSachets: 5000,
      locationId: LOC_UUID,
      expectedReadyDate: "2027-03-15",
      notes: "Lot 2026 automne",
    }

    const res = normalizeBatch(input)
    expect(res).toEqual({
      speciesId: SPECIES_UUID,
      sachetTypeId: SACHET_UUID,
      recipeId: RECIPE_UUID,
      plannedSachets: 5000,
      locationId: LOC_UUID,
      expectedReadyDate: "2027-03-15",
      notes: "Lot 2026 automne",
    })
  })

  test("allows null optional fields and trims uppercase UUIDs", () => {
    const input = {
      speciesId: SPECIES_UUID.toUpperCase(),
      sachetTypeId: SACHET_UUID.toUpperCase(),
      plannedSachets: "1000",
    }

    const res = normalizeBatch(input)
    expect(res.speciesId).toBe(SPECIES_UUID)
    expect(res.sachetTypeId).toBe(SACHET_UUID)
    expect(res.plannedSachets).toBe(1000)
    expect(res.recipeId).toBeNull()
    expect(res.locationId).toBeNull()
    expect(res.expectedReadyDate).toBeNull()
    expect(res.notes).toBeNull()
  })

  test("validates required fields and formats", () => {
    const errors = fieldErrorsOf(() =>
      normalizeBatch({
        speciesId: "bad-uuid",
        sachetTypeId: "",
        recipeId: "bad-uuid",
        plannedSachets: -10,
        expectedReadyDate: "not-a-date",
        notes: "x".repeat(501),
      })
    )

    expect(errors.speciesId).toBe("errors.field.reference")
    expect(errors.sachetTypeId).toBe("errors.field.required")
    expect(errors.recipeId).toBe("errors.field.reference")
    expect(errors.plannedSachets).toBe("errors.field.range")
    expect(errors.expectedReadyDate).toBe("errors.field.date")
    expect(errors.notes).toBe("errors.field.range")
  })

  test("rejects non-integer planned sachets", () => {
    const errors = fieldErrorsOf(() =>
      normalizeBatch({
        speciesId: SPECIES_UUID,
        sachetTypeId: SACHET_UUID,
        plannedSachets: "123.45",
      })
    )
    expect(errors.plannedSachets).toBe("errors.field.number")
  })
})

describe("availabilityNeeds", () => {
  test("computes substrate, sachets, and seed weight with worked numbers", () => {
    // 1 000 sachets, 1 500 g fill weight, 2 seeds/sachet, 12 000 seeds/kg
    const res = availabilityNeeds({
      plannedSachets: 1000,
      fillWeightG: 1500,
      seedsPerSachet: 2,
      seedsPerKg: 12000,
    })

    // Substrate: 1000 * 1500 * 1000 = 1 500 000 000 milli
    expect(res.substrateMilli).toBe(1_500_000_000n)
    expect(res.sachets).toBe(1000)
    // Seeds: 2000 seeds * 1 000 000 / 12 000 = 166 667 milli
    expect(res.seedMilli).toBe(166_667n)
  })

  test("handles missing seedsPerKg or fillWeight gracefully", () => {
    const res = availabilityNeeds({
      plannedSachets: 500,
      fillWeightG: null,
      seedsPerSachet: 1,
      seedsPerKg: null,
    })

    expect(res.substrateMilli).toBe(0n)
    expect(res.sachets).toBe(500)
    expect(res.seedMilli).toBeNull()
  })
})
