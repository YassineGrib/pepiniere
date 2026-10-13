import { describe, expect, test } from "vitest"

import * as purchasing from "./index.ts"

describe("purchasing module exports", () => {
  test("exports all required purchasing functions and constants", () => {
    expect(purchasing.PURCHASE_STATUSES).toBeDefined()
    expect(purchasing.canTransition).toBeDefined()
    expect(purchasing.formatDocumentNumber).toBeDefined()
    expect(purchasing.allocateTransport).toBeDefined()
    expect(purchasing.normalizePurchase).toBeDefined()
  })
})
