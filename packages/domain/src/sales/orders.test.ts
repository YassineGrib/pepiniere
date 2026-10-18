import { describe, expect, test } from "vitest"
import { ValidationError } from "../errors.ts"
import {
  canOrderTransition,
  deriveOrderStatus,
  lineRemaining,
  normalizeOrder,
  orderTotal,
  suggestFromOldest,
} from "./orders.ts"

describe("orders domain", () => {
  test("order transitions", () => {
    // draft→confirmed allowed
    expect(canOrderTransition("draft", "confirmed")).toBe(true)
    // confirmed→partially_delivered|delivered|cancelled allowed
    expect(canOrderTransition("confirmed", "partially_delivered")).toBe(true)
    expect(canOrderTransition("confirmed", "delivered")).toBe(true)
    expect(canOrderTransition("confirmed", "cancelled")).toBe(true)
    // partially_delivered→delivered allowed
    expect(canOrderTransition("partially_delivered", "delivered")).toBe(true)

    // partially_delivered→cancelled refused
    expect(canOrderTransition("partially_delivered", "cancelled")).toBe(false)
    // delivered→* refused
    expect(canOrderTransition("delivered", "draft")).toBe(false)
    expect(canOrderTransition("delivered", "confirmed")).toBe(false)
    expect(canOrderTransition("delivered", "partially_delivered")).toBe(false)
    expect(canOrderTransition("delivered", "cancelled")).toBe(false)
    // cancelled→* refused
    expect(canOrderTransition("cancelled", "draft")).toBe(false)
    expect(canOrderTransition("cancelled", "confirmed")).toBe(false)
    expect(canOrderTransition("cancelled", "partially_delivered")).toBe(false)
    expect(canOrderTransition("cancelled", "delivered")).toBe(false)
  })

  test("one line per batch", () => {
    const today = "2026-10-18"
    const customerId = "00000000-0000-0000-0000-000000000001"
    const batchId = "11111111-1111-1111-1111-111111111111"

    try {
      normalizeOrder(
        {
          customerId,
          orderDate: "2026-10-18",
          lines: [
            { batchId, qty: 100 },
            { batchId, qty: 200 },
          ],
        },
        today,
      )
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors["lines.1.batchId"]).toBe(
        "errors.sales.duplicateBatch",
      )
    }
  })

  test("future order date refused", () => {
    const today = "2026-10-18"
    const customerId = "00000000-0000-0000-0000-000000000001"
    const batchId = "11111111-1111-1111-1111-111111111111"

    try {
      normalizeOrder(
        {
          customerId,
          orderDate: "2026-10-19",
          lines: [{ batchId, qty: 100 }],
        },
        today,
      )
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors.orderDate).toBe(
        "errors.field.range",
      )
    }
  })

  test("order total", () => {
    const total = orderTotal([
      {
        qty: 4_000,
        unitPrice: 4_500n,
      },
    ])
    expect(total).toBe(18_000_000n)
  })

  test("remaining after partial dispatch", () => {
    expect(
      lineRemaining({
        qty: 4_000,
        dispatched: 2_500,
        pendingOther: 0,
      }),
    ).toBe(1_500)

    expect(
      lineRemaining({
        qty: 4_000,
        dispatched: 2_500,
        pendingOther: 1_500,
      }),
    ).toBe(0)
  })

  test("status derived from dispatched quantities", () => {
    expect(
      deriveOrderStatus([{ qty: 4_000, dispatched: 2_500 }]),
    ).toBe("partially_delivered")

    expect(
      deriveOrderStatus([{ qty: 4_000, dispatched: 4_000 }]),
    ).toBe("delivered")

    expect(
      deriveOrderStatus([{ qty: 4_000, dispatched: 0 }]),
    ).toBe("confirmed")

    expect(
      deriveOrderStatus([
        { qty: 100, dispatched: 100 },
        { qty: 50, dispatched: 0 },
      ]),
    ).toBe("partially_delivered")
  })

  test("fill from the oldest ready batches", () => {
    const batches = [
      {
        batchId: "batch-y",
        number: "NUR-2026-00002",
        firstReadyDate: "2026-11-15",
        available: 1_000,
      },
      {
        batchId: "batch-x",
        number: "NUR-2026-00001",
        firstReadyDate: "2026-11-01",
        available: 800,
      },
    ]

    const result1500 = suggestFromOldest(batches, 1_500)
    expect(result1500).toEqual({
      lines: [
        { batchId: "batch-x", qty: 800 },
        { batchId: "batch-y", qty: 700 },
      ],
      shortfall: 0,
    })

    const result2000 = suggestFromOldest(batches, 2_000)
    expect(result2000).toEqual({
      lines: [
        { batchId: "batch-x", qty: 800 },
        { batchId: "batch-y", qty: 1_000 },
      ],
      shortfall: 200,
    })
  })
})
