import { describe, expect, test } from "vitest"

import {
  ATTENDANCE_STATUSES,
  PAY_TYPES,
  PAYMENT_KINDS,
  PAYMENT_METHODS,
  PAYMENT_TARGETS,
  absentHalfDaysFrom,
  divisorFor,
  monthBounds,
  monthlySalary,
  normalizeEmployee,
  normalizePayment,
  normalizeTerms,
  settlement,
  termsOn,
} from "./index.ts"

describe("wages domain exports", () => {
  test("constants are exported and defined", () => {
    expect(PAY_TYPES).toEqual(["monthly", "contract", "piece"])
    expect(ATTENDANCE_STATUSES).toEqual(["present", "absent", "half_absent"])
    expect(PAYMENT_KINDS).toEqual(["advance", "payment"])
    expect(PAYMENT_METHODS).toEqual(["cash", "bank", "other"])
    expect(PAYMENT_TARGETS).toEqual(["month", "contract", "piece"])
  })

  test("functions are callable via index", () => {
    expect(typeof monthlySalary).toBe("function")
    expect(typeof divisorFor).toBe("function")
    expect(typeof absentHalfDaysFrom).toBe("function")
    expect(typeof monthBounds).toBe("function")
    expect(typeof settlement).toBe("function")
    expect(typeof termsOn).toBe("function")
    expect(typeof normalizeEmployee).toBe("function")
    expect(typeof normalizeTerms).toBe("function")
    expect(typeof normalizePayment).toBe("function")
  })
})
