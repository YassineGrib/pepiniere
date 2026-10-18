import { describe, expect, test } from "vitest"
import { ValidationError } from "../errors.ts"
import {
  checkReturnQty,
  normalizeReturn,
  releaseSplit,
  returnCredit,
  returnRouting,
} from "./returns.ts"

describe("returns domain", () => {
  test("closed batch forces discard", () => {
    expect(returnRouting("stock", "closed")).toBe("discard")
    expect(returnRouting("quality_review", "closed")).toBe("discard")
  })

  test("policy routing", () => {
    expect(returnRouting("stock", "ready")).toBe("stock")
    expect(returnRouting("quality_review", "ready")).toBe("quality_review")
  })

  test("return limited to what is left", () => {
    // delivered 2 500, returned 100 → max 2 400; 2 401 refused
    expect(() => checkReturnQty(2_400, 2_500, 100, 0)).not.toThrow()

    try {
      checkReturnQty(2_401, 2_500, 100, 0)
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const v = err as ValidationError
      expect(v.fieldErrors["items.0.qty"]).toBe("errors.delivery.returnExceeds")
      expect(v.params?.max).toBe(2_400)
    }
  })

  test("default credit is the selling value", () => {
    const items = [{ qty: 100, unitPrice: 4_500n }]

    // default credit is 100 * 4 500 = 450 000n
    expect(returnCredit(items, null)).toBe(450_000n)

    // 0n accepted
    expect(returnCredit(items, 0n)).toBe(0n)

    // requested 450 001n → errors.delivery.creditExceeds max 450 000
    try {
      returnCredit(items, 450_001n)
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      const v = err as ValidationError
      expect(v.fieldErrors.creditAmount).toBe("errors.delivery.creditExceeds")
      expect(v.params?.max).toBe(450_000)
    }
  })

  test("release split", () => {
    // 100, 80 → healthy 80, loss 20
    const split = releaseSplit(100, 80)
    expect(split).toEqual({ healthy: 80, loss: 20 })

    // 101 refused
    try {
      releaseSplit(100, 101)
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors.healthy).toBe(
        "errors.field.range",
      )
    }

    // negative healthy refused
    try {
      releaseSplit(100, -1)
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors.healthy).toBe(
        "errors.field.range",
      )
    }
  })
  test("a return cannot list the same delivery line twice", () => {
    const id = "11111111-1111-4111-8111-111111111111"
    try {
      normalizeReturn(
        {
          deliveryId: "22222222-2222-4222-8222-222222222222",
          returnDate: "2026-12-02",
          reason: "Doublon",
          items: [
            { deliveryItemId: id, qty: 10 },
            { deliveryItemId: id.toUpperCase(), qty: 5 },
          ],
        },
        "2026-12-15",
      )
      expect.fail("Should have thrown ValidationError")
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError)
      expect((err as ValidationError).fieldErrors["items.1.deliveryItemId"]).toBe(
        "errors.field.duplicate",
      )
    }
  })
})
