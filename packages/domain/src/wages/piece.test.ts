import { describe, expect, test } from "vitest"

import { ValidationError } from "../errors.ts"
import {
  computePieceAmount,
  dailyTopUps,
  normalizeLaborInput,
  periodBounds,
  pieceBalance,
  sourceDefaultQuantities,
  splitTeam,
} from "./piece.ts"

describe("piece-rate wages & labour", () => {
  const worker1 = "11111111-1111-4111-8111-111111111111"
  const worker2 = "22222222-2222-4222-8222-222222222222"
  const worker3 = "33333333-3333-4333-8333-333333333333"

  const employeeMap = new Map([
    [worker1, { payType: "piece", active: true }],
    [worker2, { payType: "piece", active: true }],
    [worker3, { payType: "monthly", active: true }],
  ])

  describe("computePieceAmount", () => {
    test("sieving 12 t (12 000 000 milli-kg) × rate 40 000 centimes/t → 480 000 centimes (4 800 DZD)", () => {
      // Worked example 1
      const amount = computePieceAmount(
        {
          basis: "per_ton",
          rateCentimes: 40_000n, // 400 DZD/t
          payOn: "produced",
        },
        12_000_000n // 12 t in milli-kg
      )
      expect(amount).toBe(480_000n) // 4 800 DZD
    })

    test("filling produced 1 250, accepted 1 200, rate 200 centimes, payOn accepted → 240 000 (2 400 DZD)", () => {
      // Worked example 2
      const amount = computePieceAmount(
        {
          basis: "per_bag",
          rateCentimes: 200n, // 2 DZD per sachet
          payOn: "accepted",
        },
        1_250_000n, // produced 1250 in milli
        1_200_000n // accepted 1200 in milli
      )
      expect(amount).toBe(240_000n) // 2 400 DZD
    })

    test("filling with payOn produced pays for total produced", () => {
      const amount = computePieceAmount(
        {
          basis: "per_bag",
          rateCentimes: 200n,
          payOn: "produced",
        },
        1_250_000n,
        1_200_000n
      )
      expect(amount).toBe(250_000n) // 2 500 DZD
    })

    test("irrigation per_hour 4 h each × 15 000 → 60 000 each (600 DZD)", () => {
      // Worked example 3
      const amount = computePieceAmount(
        {
          basis: "per_hour",
          rateCentimes: 15_000n, // 150 DZD/h
          payOn: "produced",
        },
        4_000n // 4 h in milli
      )
      expect(amount).toBe(60_000n) // 600 DZD
    })

    test("adds manual bonus to piece amount", () => {
      const amount = computePieceAmount(
        {
          basis: "per_task",
          rateCentimes: 50_000n, // 500 DZD
          payOn: "produced",
        },
        1_000n, // 1 task in milli
        null,
        10_000n // 100 DZD bonus
      )
      expect(amount).toBe(60_000n) // 600 DZD
    })
  })

  describe("splitTeam", () => {
    test("splits 1 000 / 3 → [334, 333, 333]", () => {
      // Worked example
      const shares = splitTeam(1000n, 3)
      expect(shares).toEqual([334n, 333n, 333n])
      expect(shares.reduce((a, b) => a + b, 0n)).toBe(1000n)
    })

    test("splits 1 001 / 3 → [334, 334, 333]", () => {
      const shares = splitTeam(1001n, 3)
      expect(shares).toEqual([334n, 334n, 333n])
      expect(shares.reduce((a, b) => a + b, 0n)).toBe(1001n)
    })

    test("handles n = 1 and exact divisions", () => {
      expect(splitTeam(1000n, 1)).toEqual([1000n])
      expect(splitTeam(1000n, 2)).toEqual([500n, 500n])
      expect(splitTeam(0n, 3)).toEqual([0n, 0n, 0n])
    })

    test("validates input arguments", () => {
      expect(() => splitTeam(1000n, 0)).toThrow(RangeError)
      expect(() => splitTeam(1000n, -1)).toThrow(RangeError)
      expect(() => splitTeam(1000n, 1.5)).toThrow(RangeError)
      expect(() => splitTeam(-100n, 2)).toThrow(RangeError)
    })
  })

  describe("dailyTopUps", () => {
    test("top-up: min 100 000 with 60 000 earned → 40 000 (worked number)", () => {
      const entries = [
        {
          workDate: "2026-10-14",
          amount: 60_000n, // 600 DZD
          minDaily: 100_000n, // 1 000 DZD
          status: "approved",
        },
      ]
      const topUps = dailyTopUps(entries)
      expect(topUps.length).toBe(1)
      const day = topUps[0]
      expect(day?.topUpCentimes).toBe(40_000n) // 400 DZD
      expect(day?.topUp).toBe(40_000n)
      expect(day?.earnedCentimes).toBe(60_000n)
      expect(day?.minDailyCentimes).toBe(100_000n)
      expect(topUps.get("2026-10-14")).toBe(40_000n)
      expect(topUps.total).toBe(40_000n)
    })

    test("1 200 earned, min 1 000 → 0 top-up", () => {
      const entries = [
        {
          workDate: "2026-10-14",
          amount: 120_000n, // 1 200 DZD
          minDaily: 100_000n, // 1 000 DZD
          status: "approved",
        },
      ]
      const topUps = dailyTopUps(entries)
      expect(topUps[0]?.topUpCentimes).toBe(0n)
      expect(topUps.get("2026-10-14")).toBe(0n)
      expect(topUps.total).toBe(0n)
    })

    test("draft and cancelled entries are ignored", () => {
      const entries = [
        {
          workDate: "2026-10-14",
          amount: 60_000n,
          minDaily: 100_000n,
          status: "draft", // ignored
        },
        {
          workDate: "2026-10-14",
          amount: 50_000n,
          minDaily: 100_000n,
          status: "cancelled", // ignored
        },
      ]
      const topUps = dailyTopUps(entries)
      expect(topUps.length).toBe(0)
      expect(topUps.get("2026-10-14")).toBe(0n)
      expect(topUps.total).toBe(0n)
    })

    test("sums multiple approved entries for the same day and takes highest minDaily", () => {
      const entries = [
        {
          workDate: "2026-10-14",
          amount: 25_000n, // 250 DZD
          minDaily: 80_000n, // 800 DZD
          status: "approved",
        },
        {
          workDate: "2026-10-14",
          amount: 35_000n, // 350 DZD (total = 600 DZD)
          minDaily: 100_000n, // 1 000 DZD (highest)
          status: "approved",
        },
        {
          workDate: "2026-10-14",
          amount: 10_000n,
          minDaily: null,
          status: "draft", // ignored
        },
      ]
      const topUps = dailyTopUps(entries)
      expect(topUps.length).toBe(1)
      expect(topUps[0]?.earnedCentimes).toBe(60_000n)
      expect(topUps[0]?.minDailyCentimes).toBe(100_000n)
      expect(topUps[0]?.topUpCentimes).toBe(40_000n)
    })

    test("computes top-up per day across multiple days", () => {
      const entries = [
        // Day 1: earned 60 000, min 100 000 → top-up 40 000
        {
          workDate: "2026-10-14",
          amount: 60_000n,
          minDaily: 100_000n,
          status: "approved",
        },
        // Day 2: earned 120 000, min 100 000 → top-up 0
        {
          workDate: "2026-10-15",
          amount: 120_000n,
          minDaily: 100_000n,
          status: "approved",
        },
      ]
      const topUps = dailyTopUps(entries)
      expect(topUps.length).toBe(2)
      expect(topUps.get("2026-10-14")).toBe(40_000n)
      expect(topUps.get("2026-10-15")).toBe(0n)
      expect(topUps.total).toBe(40_000n)
    })
  })

  describe("pieceBalance", () => {
    test("calculates balance: earnings + topUps − advances − payments", () => {
      // Earnings: 120 000, top-up: 40 000, advance: 30 000, payments: 50 000
      const balance = pieceBalance({
        earnings: 120_000n,
        topUps: 40_000n,
        advances: 30_000n,
        payments: 50_000n,
      })
      // 120 000 + 40 000 - 30 000 - 50 000 = 80 000
      expect(balance).toBe(80_000n)
    })

    test("accepts dailyTopUps result directly in pieceBalance", () => {
      const entries = [
        {
          workDate: "2026-10-14",
          amount: 60_000n,
          minDaily: 100_000n,
          status: "approved",
        },
      ]
      const topUps = dailyTopUps(entries)
      const balance = pieceBalance({
        earnings: 60_000n,
        topUps,
        advances: 20_000n,
        payments: 0n,
      })
      // 60 000 + 40 000 - 20 000 = 80 000
      expect(balance).toBe(80_000n)
    })
  })

  describe("periodBounds", () => {
    test("weekly period bounds Mon-Sun encompassing date", () => {
      // 2026-10-14 is a Wednesday: Monday is 2026-10-12, Sunday is 2026-10-18
      const boundsWed = periodBounds("weekly", "2026-10-14")
      expect(boundsWed).toEqual({ from: "2026-10-12", to: "2026-10-18" })

      // Same bounds if date is Monday
      const boundsMon = periodBounds("weekly", "2026-10-12")
      expect(boundsMon).toEqual({ from: "2026-10-12", to: "2026-10-18" })

      // Same bounds if date is Sunday
      const boundsSun = periodBounds("weekly", "2026-10-18")
      expect(boundsSun).toEqual({ from: "2026-10-12", to: "2026-10-18" })
    })

    test("daily period bounds returns same day", () => {
      const bounds = periodBounds("daily", "2026-10-14")
      expect(bounds).toEqual({ from: "2026-10-14", to: "2026-10-14" })
    })

    test("monthly period bounds returns first and last day of month", () => {
      const bounds = periodBounds("monthly", "2026-10-14")
      expect(bounds).toEqual({ from: "2026-10-01", to: "2026-10-31" })

      const boundsFeb = periodBounds("monthly", "2027-02-10")
      expect(boundsFeb).toEqual({ from: "2027-02-01", to: "2027-02-28" })
    })

    test("throws RangeError on invalid date or policy", () => {
      expect(() => periodBounds("weekly", "invalid")).toThrow(RangeError)
      expect(() => periodBounds("quarterly", "2026-10-14")).toThrow(RangeError)
    })
  })

  describe("normalizeLaborInput", () => {
    test("normalizes valid team labor input and splits quantities equally", () => {
      const input = {
        mode: "team",
        employeeIds: [worker1, worker2],
        teamQty: "12", // 12 t or 12 units
        teamAccepted: "10",
      }

      const result = normalizeLaborInput(input, employeeMap)

      expect(result.mode).toBe("team")
      expect(result.employeeIds).toEqual([worker1, worker2])
      expect(result.teamQtyMilli).toBe(12_000n)
      expect(result.teamAcceptedMilli).toBe(10_000n)
      expect(result.workers.length).toBe(2)

      const w1 = result.workers[0]
      const w2 = result.workers[1]
      expect(w1?.employeeId).toBe(worker1)
      expect(w1?.qtyProducedMilli).toBe(6_000n)
      expect(w1?.qtyAcceptedMilli).toBe(5_000n)
      expect(w1?.bonusCentimes).toBe(0n)

      expect(w2?.employeeId).toBe(worker2)
      expect(w2?.qtyProducedMilli).toBe(6_000n)
      expect(w2?.qtyAcceptedMilli).toBe(5_000n)
      expect(w2?.bonusCentimes).toBe(0n)
    })

    test("team mode accepts teamBonus applied as bonus of each worker in the team", () => {
      const input = {
        mode: "team",
        employeeIds: [worker1, worker2],
        teamQty: "10",
        teamBonus: "50", // 50 DZD = 5000 centimes for EACH worker
      }

      const result = normalizeLaborInput(input, employeeMap)
      expect(result.workers).toHaveLength(2)
      expect(result.workers[0]?.bonusCentimes).toBe(5000n)
      expect(result.workers[1]?.bonusCentimes).toBe(5000n)
    })

    test("team mode rejects negative teamBonus", () => {
      try {
        normalizeLaborInput(
          {
            mode: "team",
            employeeIds: [worker1],
            teamQty: "10",
            teamBonus: "-500",
          },
          employeeMap
        )
        expect.unreachable("should have thrown")
      } catch (err) {
        expect(err).toBeInstanceOf(ValidationError)
        expect((err as ValidationError).fieldErrors).toMatchObject({
          teamBonus: "errors.field.money",
        })
      }
    })

    test("normalizes valid per-worker labor input with individual quantities and bonus", () => {
      const input = {
        perWorker: [
          {
            employeeId: worker1,
            qtyProduced: "1 250",
            qtyAccepted: "1 200",
            bonusDzd: "50",
          },
          {
            employeeId: worker2,
            qtyProduced: "1 000",
          },
        ],
      }

      const result = normalizeLaborInput(input, employeeMap)

      expect(result.mode).toBe("per_worker")
      expect(result.workers.length).toBe(2)

      const w1 = result.workers[0]
      expect(w1?.employeeId).toBe(worker1)
      expect(w1?.qtyProducedMilli).toBe(1_250_000n)
      expect(w1?.qtyAcceptedMilli).toBe(1_200_000n)
      expect(w1?.bonusCentimes).toBe(5_000n) // 50 DZD

      const w2 = result.workers[1]
      expect(w2?.employeeId).toBe(worker2)
      expect(w2?.qtyProducedMilli).toBe(1_000_000n)
      expect(w2?.qtyAcceptedMilli).toBeNull()
      expect(w2?.bonusCentimes).toBe(0n)
    })

    test("validates worker count (1..30 workers)", () => {
      expect(() =>
        normalizeLaborInput(
          { mode: "team", employeeIds: [], teamQty: "10" },
          employeeMap
        )
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ employeeIds: "errors.field.required" }),
        })
      )

      const thirtyOneWorkers = Array.from({ length: 31 }, (_, i) =>
        `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`
      )
      expect(() =>
        normalizeLaborInput(
          { mode: "team", employeeIds: thirtyOneWorkers, teamQty: "10" },
          employeeMap
        )
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ employeeIds: "errors.field.range" }),
        })
      )
    })

    test("refuses duplicate workers in team mode", () => {
      expect(() =>
        normalizeLaborInput(
          { mode: "team", employeeIds: [worker1, worker1], teamQty: "10" },
          employeeMap
        )
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ employeeIds: "errors.field.duplicate" }),
        })
      )
    })

    test("refuses duplicate workers in perWorker mode", () => {
      expect(() =>
        normalizeLaborInput(
          {
            perWorker: [
              { employeeId: worker1, qtyProduced: "100" },
              { employeeId: worker1, qtyProduced: "200" },
            ],
          },
          employeeMap
        )
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ perWorker: "errors.field.duplicate" }),
        })
      )
    })

    test("validates employee existence and active status", () => {
      const inactiveWorker = "44444444-4444-4444-8444-444444444444"
      const mapWithInactive = new Map(employeeMap)
      mapWithInactive.set(inactiveWorker, { payType: "piece", active: false })

      // Inactive employee refused
      expect(() =>
        normalizeLaborInput(
          { mode: "team", employeeIds: [inactiveWorker], teamQty: "10" },
          mapWithInactive
        )
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ "employeeIds.0": "errors.field.reference" }),
        })
      )

      // Unknown employee refused
      const unknownWorker = "55555555-5555-4555-8555-555555555555"
      expect(() =>
        normalizeLaborInput(
          { mode: "team", employeeIds: [unknownWorker], teamQty: "10" },
          employeeMap
        )
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ "employeeIds.0": "errors.field.reference" }),
        })
      )
    })

    test("rejects ambiguous user quantity format", () => {
      expect(() =>
        normalizeLaborInput(
          { mode: "team", employeeIds: [worker1], teamQty: "1.500" },
          employeeMap
        )
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ teamQty: "errors.field.ambiguousNumber" }),
        })
      )
    })

    test("rejects accepted quantity exceeding produced quantity", () => {
      expect(() =>
        normalizeLaborInput(
          {
            mode: "team",
            employeeIds: [worker1],
            teamQty: "10",
            teamAccepted: "12",
          },
          employeeMap
        )
      ).toThrowError(
        expect.objectContaining({
          fieldErrors: expect.objectContaining({ teamAccepted: "errors.field.range" }),
        })
      )
    })
  })

  describe("sourceDefaultQuantities", () => {
    test("sieving uses sum of input quantities", () => {
      const source = {
        inputs: [
          { qtyMilli: 8_000_000_000n }, // 8 t in milli-g from stock
          { qtyMilli: 4_000_000_000n }, // 4 t in milli-g from stock
        ],
      }
      const defaults = sourceDefaultQuantities("sieving", source)
      expect(defaults.qtyProducedMilli).toBe(12_000_000n) // 12 t in milli-kg
      expect(defaults.qtyAcceptedMilli).toBeNull()
      expect(defaults.produced).toBe(12_000_000n)
      expect(defaults.accepted).toBeNull()
    })

    test("sourceDefaultQuantities with a 12 t sieving input → 12 000 000 milli-kg → 4 800 DZD at 400/t", () => {
      const source = {
        inputs: [{ qtyMilli: 12_000_000_000n }], // 12 t in milli-g from stock
      }
      const defaults = sourceDefaultQuantities("sieving", source)
      expect(defaults.qtyProducedMilli).toBe(12_000_000n) // 12 000 000 milli-kg
      const wage = computePieceAmount(
        { basis: "per_ton", rateCentimes: 40_000n, payOn: "produced" },
        defaults.qtyProducedMilli
      )
      expect(wage).toBe(480_000n) // 4 800 DZD
    })

    test("mixing uses output quantity", () => {
      const source = {
        outputQtyMilli: 10_000_000_000n, // 10 t in milli-g from stock
      }
      const defaults = sourceDefaultQuantities("mixing", source)
      expect(defaults.qtyProducedMilli).toBe(10_000_000n) // 10 t in milli-kg
      expect(defaults.qtyAcceptedMilli).toBeNull()
    })

    test("filling uses good + damaged for produced and good for accepted", () => {
      const source = {
        goodSachets: 1200,
        damagedSachets: 50,
      }
      const defaults = sourceDefaultQuantities("filling", source)
      expect(defaults.qtyProducedMilli).toBe(1_250_000n) // 1250 sachets in milli
      expect(defaults.qtyAcceptedMilli).toBe(1_200_000n) // 1200 sachets in milli
      expect(defaults.produced).toBe(1_250_000n)
      expect(defaults.accepted).toBe(1_200_000n)
    })

    test("sowing uses sachets sown", () => {
      const source = {
        sachetsSown: 15000,
      }
      const defaults = sourceDefaultQuantities("sowing", source)
      expect(defaults.qtyProducedMilli).toBe(15_000_000n)
      expect(defaults.qtyAcceptedMilli).toBeNull()
    })
  })
})
