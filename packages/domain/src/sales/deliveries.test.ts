import { describe, expect, test } from "vitest"
import { ValidationError } from "../errors.ts"
import {
  canDeliveryTransition,
  checkDeliveryRemaining,
  normalizeDelivery,
} from "./deliveries.ts"

describe("deliveries domain", () => {
  test("delivery transitions", () => {
    // draft→dispatched allowed
    expect(canDeliveryTransition("draft", "dispatched")).toBe(true)
    expect(canDeliveryTransition("draft", "prepared")).toBe(true)
    expect(canDeliveryTransition("draft", "cancelled")).toBe(true)
    expect(canDeliveryTransition("prepared", "dispatched")).toBe(true)
    expect(canDeliveryTransition("prepared", "cancelled")).toBe(true)
    expect(canDeliveryTransition("dispatched", "delivered")).toBe(true)

    // dispatched→cancelled refused
    expect(canDeliveryTransition("dispatched", "cancelled")).toBe(false)
    expect(canDeliveryTransition("dispatched", "draft")).toBe(false)
    expect(canDeliveryTransition("dispatched", "prepared")).toBe(false)

    // delivered terminal
    expect(canDeliveryTransition("delivered", "draft")).toBe(false)
    expect(canDeliveryTransition("delivered", "prepared")).toBe(false)
    expect(canDeliveryTransition("delivered", "dispatched")).toBe(false)
    expect(canDeliveryTransition("delivered", "cancelled")).toBe(false)
  })

  test("duplicate item and bed refused", () => {
    const today = "2026-10-18"
    const orderId = "00000000-0000-0000-0000-000000000001"
    const itemId = "11111111-1111-1111-1111-111111111111"
    const locationId = "22222222-2222-2222-2222-222222222222"

    try {
      normalizeDelivery(
        {
          orderId,
          deliveryDate: "2026-10-18",
          items: [
            { itemId, locationId, qty: 50 },
            { itemId, locationId, qty: 60 },
          ],
        },
        today,
      )
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors["items.1.locationId"]).toBe(
        "errors.field.duplicate",
      )
    }
  })

  test("remaining is checked per line", () => {
    const itemId = "11111111-1111-1111-1111-111111111111"
    const lines = new Map([
      [
        itemId,
        {
          qty: 4_000,
          dispatched: 2_500,
          pendingOther: 0,
        },
      ],
    ])

    const items = [
      { itemId, qty: 1_000 },
      { itemId, qty: 600 },
    ]

    try {
      checkDeliveryRemaining(items, lines)
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const v = err as ValidationError
      expect(v.fieldErrors["items.1.qty"]).toBe("errors.delivery.exceedsRemaining")
      expect(v.params?.remaining).toBe(1_500)
    }
  })
})
