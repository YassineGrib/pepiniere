import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import { normalizePayment, settlement } from "./payments.ts"

describe("payments", () => {
  const validUuid = "a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d"
  const validReqId = "f1e2d3c4-b5a6-4f1e-8d2c-3b4a5f6e7d8c"

  test("normalizePayment validates a complete valid payment", () => {
    const payment = normalizePayment({
      employeeId: validUuid,
      requestId: validReqId,
      payDate: "2026-10-15",
      kind: "advance",
      method: "cash",
      amountDzd: "2 000",
      targetType: "month",
      targetRef: "2026-10",
      note: "Avance mi-mois",
    })

    expect(payment).toEqual({
      employeeId: validUuid,
      requestId: validReqId,
      payDate: "2026-10-15",
      kind: "advance",
      method: "cash",
      amountCentimes: 200_000n,
      targetType: "month",
      targetRef: "2026-10",
      note: "Avance mi-mois",
    })
  })

  test("normalizePayment accepts amount as number or bigint", () => {
    const paymentNum = normalizePayment({
      employeeId: validUuid,
      requestId: validReqId,
      payDate: "2026-10-31",
      kind: "payment",
      method: "bank",
      amount: 23000,
      targetType: "month",
      targetRef: "2026-10",
    })
    expect(paymentNum.amountCentimes).toBe(2_300_000n)
    expect(paymentNum.note).toBeNull()

    const paymentBigInt = normalizePayment({
      employeeId: validUuid,
      requestId: validReqId,
      payDate: "2026-10-31",
      kind: "payment",
      method: "other",
      amount: 500_000n,
      targetType: "contract",
      targetRef: "CTR-001",
    })
    expect(paymentBigInt.amountCentimes).toBe(500_000n)
    expect(paymentBigInt.targetRef).toBe("CTR-001")
  })

  test("normalizePayment validates employeeId as uuid", () => {
    expect(() =>
      normalizePayment({
        employeeId: "not-a-uuid",
        requestId: validReqId,
        payDate: "2026-10-15",
        kind: "advance",
        method: "cash",
        amount: "1000",
        targetType: "month",
        targetRef: "2026-10",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ employeeId: "errors.field.reference" }),
      })
    )

    expect(() =>
      normalizePayment({
        employeeId: "",
        requestId: validReqId,
        payDate: "2026-10-15",
        kind: "advance",
        method: "cash",
        amount: "1000",
        targetType: "month",
        targetRef: "2026-10",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ employeeId: "errors.field.required" }),
      })
    )
  })

  test("normalizePayment validates requestId as uuid", () => {
    expect(() =>
      normalizePayment({
        employeeId: validUuid,
        payDate: "2026-10-15",
        kind: "advance",
        method: "cash",
        amount: "1000",
        targetType: "month",
        targetRef: "2026-10",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ requestId: "errors.field.required" }),
      })
    )

    expect(() =>
      normalizePayment({
        employeeId: validUuid,
        requestId: "invalid-uuid",
        payDate: "2026-10-15",
        kind: "advance",
        method: "cash",
        amount: "1000",
        targetType: "month",
        targetRef: "2026-10",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ requestId: "errors.field.reference" }),
      })
    )
  })

  test("normalizePayment validates payDate ISO date", () => {
    expect(() =>
      normalizePayment({
        employeeId: validUuid,
        requestId: validReqId,
        payDate: "invalid-date",
        kind: "advance",
        method: "cash",
        amount: "1000",
        targetType: "month",
        targetRef: "2026-10",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ payDate: "errors.field.date" }),
      })
    )
  })

  test("normalizePayment validates amount > 0", () => {
    expect(() =>
      normalizePayment({
        employeeId: validUuid,
        requestId: validReqId,
        payDate: "2026-10-15",
        kind: "advance",
        method: "cash",
        amount: "0",
        targetType: "month",
        targetRef: "2026-10",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ amount: "errors.field.range" }),
      })
    )

    expect(() =>
      normalizePayment({
        employeeId: validUuid,
        requestId: validReqId,
        payDate: "2026-10-15",
        kind: "advance",
        method: "cash",
        amount: "-500",
        targetType: "month",
        targetRef: "2026-10",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ amount: "errors.field.money" }),
      })
    )

    expect(() =>
      normalizePayment({
        employeeId: validUuid,
        requestId: validReqId,
        payDate: "2026-10-15",
        kind: "advance",
        method: "cash",
        amount: "invalid",
        targetType: "month",
        targetRef: "2026-10",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ amount: "errors.field.money" }),
      })
    )
  })

  test("normalizePayment validates targetRef format for month target", () => {
    // Missing targetRef on month target
    expect(() =>
      normalizePayment({
        employeeId: validUuid,
        requestId: validReqId,
        payDate: "2026-10-15",
        kind: "advance",
        method: "cash",
        amount: "1000",
        targetType: "month",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ targetRef: "errors.field.required" }),
      })
    )

    // Malformed month
    expect(() =>
      normalizePayment({
        employeeId: validUuid,
        requestId: validReqId,
        payDate: "2026-10-15",
        kind: "advance",
        method: "cash",
        amount: "1000",
        targetType: "month",
        targetRef: "2026-1",
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ targetRef: "errors.field.date" }),
      })
    )
  })

  test("normalizePayment validates note length ≤ 200", () => {
    expect(() =>
      normalizePayment({
        employeeId: validUuid,
        requestId: validReqId,
        payDate: "2026-10-15",
        kind: "advance",
        method: "cash",
        amount: "1000",
        targetType: "contract",
        note: "N".repeat(201),
      })
    ).toThrowError(
      expect.objectContaining({
        fieldErrors: expect.objectContaining({ note: "errors.field.range" }),
      })
    )
  })

  test("settlement computes net correctly", () => {
    expect(settlement(2_800_000n, 500_000n)).toBe(2_300_000n)
    expect(settlement(1_000_000n, 1_500_000n)).toBe(-500_000n)
  })

  test("throws ValidationError on non-object input", () => {
    expect(() => normalizePayment(null)).toThrow(ValidationError)
    expect(() => normalizePayment("string")).toThrow(ValidationError)
  })
})
