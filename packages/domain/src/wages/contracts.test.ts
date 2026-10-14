import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import {
  canContractTransition,
  contractSettlement,
  isOverdue,
  normalizeContract,
  normalizeContractUpdate,
} from "./contracts.ts"

describe("wage contracts", () => {
  const validEmployeeId = "a1b2c3d4-e5f6-4a1b-8c2d-3e4f5a6b7c8d"
  const validRunId = "b1c2d3e4-f5a6-4b1c-8d2e-3f4a5b6c7d8e"
  const validBatchId = "c1d2e3f4-a5b6-4c1d-8e2f-3a4b5c6d7e8f"

  describe("normalizeContract", () => {
    test("validates a complete valid contract", () => {
      const contract = normalizeContract({
        employeeId: validEmployeeId,
        description: "Taille des haies et désherbage parcelle C",
        agreedAmountDzd: "4 800",
        startDate: "2026-10-15",
        deadline: "2026-10-25",
        link: { runId: validRunId },
        note: "Forfait convenu avec le chef de culture",
      })

      expect(contract).toEqual({
        employeeId: validEmployeeId,
        description: "Taille des haies et désherbage parcelle C",
        agreedAmountCentimes: 480_000n,
        startDate: "2026-10-15",
        deadline: "2026-10-25",
        runId: validRunId,
        batchId: null,
        link: { runId: validRunId },
        note: "Forfait convenu avec le chef de culture",
      })
    })

    test("accepts minimal contract without link or note", () => {
      const contract = normalizeContract({
        employeeId: validEmployeeId,
        description: "Réparation système irrigation",
        agreedAmount: 35000,
        startDate: "2026-10-15",
        deadline: "2026-10-15",
      })

      expect(contract.agreedAmountCentimes).toBe(3_500_000n)
      expect(contract.runId).toBeNull()
      expect(contract.batchId).toBeNull()
      expect(contract.link).toBeNull()
      expect(contract.note).toBeNull()
    })

    test("accepts agreedAmount as bigint or number", () => {
      const fromBigInt = normalizeContract({
        employeeId: validEmployeeId,
        description: "Labour parcelle A",
        agreedAmount: 480_000n,
        startDate: "2026-10-15",
        deadline: "2026-10-20",
      })
      expect(fromBigInt.agreedAmountCentimes).toBe(480_000n)

      const fromNumber = normalizeContract({
        employeeId: validEmployeeId,
        description: "Labour parcelle A",
        agreedAmount: 4800,
        startDate: "2026-10-15",
        deadline: "2026-10-20",
      })
      expect(fromNumber.agreedAmountCentimes).toBe(480_000n)
    })

    test("accepts link provided as top-level runId or batchId", () => {
      const withBatch = normalizeContract({
        employeeId: validEmployeeId,
        description: "Remplissage lot spécifique",
        agreedAmount: "2 500",
        startDate: "2026-10-15",
        deadline: "2026-10-20",
        batchId: validBatchId,
      })
      expect(withBatch.batchId).toBe(validBatchId)
      expect(withBatch.runId).toBeNull()
      expect(withBatch.link).toEqual({ batchId: validBatchId })
    })

    test("validates employeeId is required and must be a UUID", () => {
      expect(() =>
        normalizeContract({
          employeeId: "",
          description: "Test",
          agreedAmount: "1000",
          startDate: "2026-10-15",
          deadline: "2026-10-20",
        })
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ employeeId: "errors.field.required" }),
        })
      )

      expect(() =>
        normalizeContract({
          employeeId: "not-a-uuid",
          description: "Test",
          agreedAmount: "1000",
          startDate: "2026-10-15",
          deadline: "2026-10-20",
        })
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ employeeId: "errors.field.reference" }),
        })
      )
    })

    test("validates description length (1..200)", () => {
      expect(() =>
        normalizeContract({
          employeeId: validEmployeeId,
          description: "   ",
          agreedAmount: "1000",
          startDate: "2026-10-15",
          deadline: "2026-10-20",
        })
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ description: "errors.field.required" }),
        })
      )

      expect(() =>
        normalizeContract({
          employeeId: validEmployeeId,
          description: "D".repeat(201),
          agreedAmount: "1000",
          startDate: "2026-10-15",
          deadline: "2026-10-20",
        })
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ description: "errors.field.range" }),
        })
      )
    })

    test("validates agreedAmount must be > 0", () => {
      expect(() =>
        normalizeContract({
          employeeId: validEmployeeId,
          description: "Test",
          agreedAmount: "0",
          startDate: "2026-10-15",
          deadline: "2026-10-20",
        })
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ agreedAmount: "errors.field.range" }),
        })
      )

      expect(() =>
        normalizeContract({
          employeeId: validEmployeeId,
          description: "Test",
          agreedAmount: -100,
          startDate: "2026-10-15",
          deadline: "2026-10-20",
        })
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ agreedAmount: "errors.field.range" }),
        })
      )

      expect(() =>
        normalizeContract({
          employeeId: validEmployeeId,
          description: "Test",
          agreedAmount: "invalid-money",
          startDate: "2026-10-15",
          deadline: "2026-10-20",
        })
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ agreedAmount: "errors.field.money" }),
        })
      )
    })

    test("validates startDate and deadline format and range", () => {
      expect(() =>
        normalizeContract({
          employeeId: validEmployeeId,
          description: "Test",
          agreedAmount: "1000",
          startDate: "2026-02-30", // Invalid date
          deadline: "2026-10-20",
        })
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ startDate: "errors.field.date" }),
        })
      )

      // Deadline earlier than startDate
      expect(() =>
        normalizeContract({
          employeeId: validEmployeeId,
          description: "Test",
          agreedAmount: "1000",
          startDate: "2026-10-20",
          deadline: "2026-10-15",
        })
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ deadline: "errors.field.range" }),
        })
      )
    })

    test("refuses link with both runId and batchId (at most one)", () => {
      expect(() =>
        normalizeContract({
          employeeId: validEmployeeId,
          description: "Test",
          agreedAmount: "1000",
          startDate: "2026-10-15",
          deadline: "2026-10-20",
          link: {
            runId: validRunId,
            batchId: validBatchId,
          },
        })
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ link: "errors.field.range" }),
        })
      )
    })

    test("validates link UUIDs", () => {
      expect(() =>
        normalizeContract({
          employeeId: validEmployeeId,
          description: "Test",
          agreedAmount: "1000",
          startDate: "2026-10-15",
          deadline: "2026-10-20",
          runId: "invalid-uuid",
        })
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ runId: "errors.field.reference" }),
        })
      )
    })

    test("validates note length ≤ 200", () => {
      expect(() =>
        normalizeContract({
          employeeId: validEmployeeId,
          description: "Test",
          agreedAmount: "1000",
          startDate: "2026-10-15",
          deadline: "2026-10-20",
          note: "N".repeat(201),
        })
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ note: "errors.field.range" }),
        })
      )
    })

    test("throws ValidationError on non-object input", () => {
      expect(() => normalizeContract(null)).toThrow(ValidationError)
      expect(() => normalizeContract("invalid")).toThrow(ValidationError)
    })
  })

  describe("normalizeContractUpdate", () => {
    test("requires note when agreed amount changes", () => {
      const currentAmount = 480_000n

      // Changed without note -> error
      expect(() =>
        normalizeContractUpdate(
          {
            employeeId: validEmployeeId,
            description: "Mise à jour montant",
            agreedAmount: "5 000",
            startDate: "2026-10-15",
            deadline: "2026-10-25",
          },
          currentAmount
        )
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ note: "errors.field.required" }),
        })
      )

      // Changed with note -> succeeds
      const updated = normalizeContractUpdate(
        {
          employeeId: validEmployeeId,
          description: "Mise à jour montant",
          agreedAmount: "5 000",
          startDate: "2026-10-15",
          deadline: "2026-10-25",
          note: "Avenant pour surface supplémentaire",
        },
        currentAmount
      )
      expect(updated.agreedAmountCentimes).toBe(500_000n)
      expect(updated.note).toBe("Avenant pour surface supplémentaire")

      // Unchanged amount without note -> succeeds
      const unchanged = normalizeContractUpdate(
        {
          employeeId: validEmployeeId,
          description: "Mise à jour description",
          agreedAmount: "4 800",
          startDate: "2026-10-15",
          deadline: "2026-10-25",
        },
        currentAmount
      )
      expect(unchanged.agreedAmountCentimes).toBe(480_000n)
    })
  })

  describe("canContractTransition", () => {
    test("transitions from open", () => {
      expect(canContractTransition("open", "edit", false)).toBe(true)
      expect(canContractTransition("open", "complete", false)).toBe(true)
      expect(canContractTransition("open", "settle", false)).toBe(false)
      expect(canContractTransition("open", "cancel", false)).toBe(true)
      expect(canContractTransition("open", "cancel", true)).toBe(false)
    })

    test("transitions from completed", () => {
      expect(canContractTransition("completed", "edit", false)).toBe(false)
      expect(canContractTransition("completed", "complete", false)).toBe(false)
      expect(canContractTransition("completed", "settle", false)).toBe(true)
      expect(canContractTransition("completed", "cancel", false)).toBe(true)
      expect(canContractTransition("completed", "cancel", true)).toBe(false)
    })

    test("transitions from settled and cancelled are refused", () => {
      expect(canContractTransition("settled", "edit", false)).toBe(false)
      expect(canContractTransition("settled", "complete", false)).toBe(false)
      expect(canContractTransition("settled", "settle", false)).toBe(false)
      expect(canContractTransition("settled", "cancel", false)).toBe(false)

      expect(canContractTransition("cancelled", "edit", false)).toBe(false)
      expect(canContractTransition("cancelled", "cancel", false)).toBe(false)
    })
  })

  describe("isOverdue", () => {
    test("returns true only for open contracts past deadline", () => {
      const today = "2026-10-14"

      // Deadline yesterday -> overdue
      expect(isOverdue({ status: "open", deadline: "2026-10-13" }, today)).toBe(true)

      // Deadline today -> not overdue yet
      expect(isOverdue({ status: "open", deadline: "2026-10-14" }, today)).toBe(false)

      // Deadline tomorrow -> not overdue
      expect(isOverdue({ status: "open", deadline: "2026-10-15" }, today)).toBe(false)

      // Closed/completed contract past deadline -> not overdue
      expect(isOverdue({ status: "completed", deadline: "2026-10-13" }, today)).toBe(false)
      expect(isOverdue({ status: "settled", deadline: "2026-10-13" }, today)).toBe(false)
      expect(isOverdue({ status: "cancelled", deadline: "2026-10-13" }, today)).toBe(false)
    })
  })

  describe("contractSettlement", () => {
    test("calculates settlement net of advances and payments (worked numbers)", () => {
      // Contract 480 000 centimes (4 800 DZD), 200 000 advance (2 000 DZD) → net 280 000
      const initial = contractSettlement(480_000n, 200_000n)
      expect(initial.net).toBe(280_000n)
      expect(initial.remaining).toBe(280_000n)
      expect(initial.settled).toBe(false)

      // After partial payment of 100 000
      const partial = contractSettlement(480_000n, 200_000n, 100_000n)
      expect(partial.net).toBe(280_000n)
      expect(partial.remaining).toBe(180_000n)
      expect(partial.settled).toBe(false)

      // After full payment of 280 000 → settled
      const full = contractSettlement(480_000n, 200_000n, 280_000n)
      expect(full.net).toBe(280_000n)
      expect(full.remaining).toBe(0n)
      expect(full.settled).toBe(true)

      // If advances exceed agreed amount, settled immediately (net <= 0)
      const overAdvanced = contractSettlement(200_000n, 250_000n, 0n)
      expect(overAdvanced.net).toBe(-50_000n)
      expect(overAdvanced.remaining).toBe(-50_000n)
      expect(overAdvanced.settled).toBe(true)
    })
  })
})
