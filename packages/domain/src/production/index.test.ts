import { describe, expect, test } from "vitest"

import * as production from "./index.ts"

describe("production module exports", () => {
  test("re-exports all runs, batches, and operations symbols", () => {
    // Runs
    expect(production.RUN_TYPES).toBeDefined()
    expect(production.RUN_STATUSES).toBeDefined()
    expect(typeof production.runOutputCostMicro).toBe("function")
    expect(typeof production.expectedIngredients).toBe("function")
    expect(typeof production.isOverConsumption).toBe("function")
    expect(typeof production.normalizeSievingRun).toBe("function")
    expect(typeof production.normalizeMixingRun).toBe("function")

    // Batches
    expect(production.BATCH_STATUSES).toBeDefined()
    expect(production.BATCH_ACTIONS).toBeDefined()
    expect(typeof production.canBatchTransition).toBe("function")
    expect(typeof production.normalizeBatch).toBe("function")
    expect(typeof production.availabilityNeeds).toBe("function")

    // Operations
    expect(production.OPERATION_TYPES).toBeDefined()
    expect(production.OPERATION_STATUSES).toBeDefined()
    expect(typeof production.normalizeFilling).toBe("function")
    expect(typeof production.normalizeSowing).toBe("function")
    expect(typeof production.checkSowingLimit).toBe("function")
  })
})
