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
      add_operation: true,
      resow: false,
      cancel_operation: true,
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
      add_operation: true,
      resow: false,
      cancel_operation: true,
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
      add_operation: true,
      resow: true,
      cancel_operation: true,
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
      add_operation: false,
      resow: true,
      cancel_operation: true,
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
      add_operation: false,
      resow: false,
      cancel_operation: false,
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
      add_operation: false,
      resow: false,
      cancel_operation: false,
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
      add_operation: false,
      resow: false,
      cancel_operation: false,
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
      add_operation: false,
      resow: false,
      cancel_operation: false,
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

  test("approve_quality allowed from quality_review or ready", () => {
    expect(canBatchTransition("quality_review", "approve_quality")).toBe(true)
    expect(canBatchTransition("ready", "approve_quality")).toBe(true)
    expect(canBatchTransition("growing", "approve_quality")).toBe(false)
    expect(canBatchTransition("draft", "approve_quality")).toBe(false)
    expect(canBatchTransition("planned", "approve_quality")).toBe(false)
    expect(canBatchTransition("closed", "approve_quality")).toBe(false)
    expect(canBatchTransition("cancelled", "approve_quality")).toBe(false)
  })

  test("close transitions only from ready", () => {
    expect(canBatchTransition("ready", "close")).toBe(true)
    expect(canBatchTransition("growing", "close")).toBe(false)
    expect(canBatchTransition("quality_review", "close")).toBe(false)
    expect(canBatchTransition("closed", "close")).toBe(false)
    expect(canBatchTransition("draft", "close")).toBe(false)
  })

  test("add_operation allowed only from draft, planned, in_production", () => {
    expect(canBatchTransition("draft", "add_operation")).toBe(true)
    expect(canBatchTransition("planned", "add_operation")).toBe(true)
    expect(canBatchTransition("in_production", "add_operation")).toBe(true)
    expect(canBatchTransition("growing", "add_operation")).toBe(false)
    expect(canBatchTransition("quality_review", "add_operation")).toBe(false)
    expect(canBatchTransition("ready", "add_operation")).toBe(false)
    expect(canBatchTransition("closed", "add_operation")).toBe(false)
    expect(canBatchTransition("cancelled", "add_operation")).toBe(false)
  })

  test("resow allowed only from in_production and growing", () => {
    expect(canBatchTransition("in_production", "resow")).toBe(true)
    expect(canBatchTransition("growing", "resow")).toBe(true)
    expect(canBatchTransition("draft", "resow")).toBe(false)
    expect(canBatchTransition("planned", "resow")).toBe(false)
    expect(canBatchTransition("quality_review", "resow")).toBe(false)
    expect(canBatchTransition("ready", "resow")).toBe(false)
    expect(canBatchTransition("closed", "resow")).toBe(false)
    expect(canBatchTransition("cancelled", "resow")).toBe(false)
  })

  test("cancel_operation refused on quality_review, ready, closed, cancelled", () => {
    expect(canBatchTransition("draft", "cancel_operation")).toBe(true)
    expect(canBatchTransition("planned", "cancel_operation")).toBe(true)
    expect(canBatchTransition("in_production", "cancel_operation")).toBe(true)
    expect(canBatchTransition("growing", "cancel_operation")).toBe(true)
    expect(canBatchTransition("quality_review", "cancel_operation")).toBe(false)
    expect(canBatchTransition("ready", "cancel_operation")).toBe(false)
    expect(canBatchTransition("closed", "cancel_operation")).toBe(false)
    expect(canBatchTransition("cancelled", "cancel_operation")).toBe(false)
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
