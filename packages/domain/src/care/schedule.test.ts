import { describe, expect, test } from "vitest"
import {
  CARE_TASK_ACTIONS,
  CARE_TASK_STATUSES,
  canTaskTransition,
  generateOccurrences,
  isLate,
  nextTaskStatus,
} from "./schedule.ts"
import { todayInAlgeria } from "../wages/monthly.ts"

describe("care schedule domain rules", () => {
  describe("CARE_TASK_STATUSES & CARE_TASK_ACTIONS", () => {
    test("defines the 5 standard task statuses", () => {
      expect(CARE_TASK_STATUSES).toEqual([
        "due",
        "done",
        "skipped",
        "postponed",
        "cancelled",
      ])
    })

    test("defines the 5 task transition actions", () => {
      expect(CARE_TASK_ACTIONS).toEqual([
        "done",
        "skip",
        "postpone",
        "cancel",
        "reopen",
      ])
    })
  })

  describe("canTaskTransition & nextTaskStatus", () => {
    test("from 'due': allows done, skip, postpone, cancel; forbids reopen", () => {
      expect(canTaskTransition("due", "done")).toBe(true)
      expect(canTaskTransition("due", "skip")).toBe(true)
      expect(canTaskTransition("due", "postpone")).toBe(true)
      expect(canTaskTransition("due", "cancel")).toBe(true)
      expect(canTaskTransition("due", "reopen")).toBe(false)
      expect(canTaskTransition("due", "unknown")).toBe(false)

      expect(nextTaskStatus("due", "done")).toBe("done")
      expect(nextTaskStatus("due", "skip")).toBe("skipped")
      expect(nextTaskStatus("due", "postpone")).toBe("postponed")
      expect(nextTaskStatus("due", "cancel")).toBe("cancelled")
      expect(() => nextTaskStatus("due", "reopen")).toThrow(RangeError)
    })

    test("from 'postponed': allows done, skip, postpone, cancel; forbids reopen", () => {
      expect(canTaskTransition("postponed", "done")).toBe(true)
      expect(canTaskTransition("postponed", "skip")).toBe(true)
      expect(canTaskTransition("postponed", "postpone")).toBe(true)
      expect(canTaskTransition("postponed", "cancel")).toBe(true)
      expect(canTaskTransition("postponed", "reopen")).toBe(false)

      expect(nextTaskStatus("postponed", "done")).toBe("done")
      expect(nextTaskStatus("postponed", "skip")).toBe("skipped")
      expect(nextTaskStatus("postponed", "postpone")).toBe("postponed")
      expect(nextTaskStatus("postponed", "cancel")).toBe("cancelled")
    })

    test("from 'done': allows reopen only (restoring to 'due')", () => {
      expect(canTaskTransition("done", "reopen")).toBe(true)
      expect(canTaskTransition("done", "done")).toBe(false)
      expect(canTaskTransition("done", "skip")).toBe(false)
      expect(canTaskTransition("done", "postpone")).toBe(false)
      expect(canTaskTransition("done", "cancel")).toBe(false)

      expect(nextTaskStatus("done", "reopen")).toBe("due")
      expect(() => nextTaskStatus("done", "done")).toThrow(RangeError)
    })

    test("from 'skipped' and 'cancelled': terminal states (no transitions)", () => {
      for (const action of CARE_TASK_ACTIONS) {
        expect(canTaskTransition("skipped", action)).toBe(false)
        expect(canTaskTransition("cancelled", action)).toBe(false)
        expect(() => nextTaskStatus("skipped", action)).toThrow(RangeError)
        expect(() => nextTaskStatus("cancelled", action)).toThrow(RangeError)
      }
    })
  })

  describe("generateOccurrences", () => {
    test("Review Focus 1: startDay 0, endDay 60, everyDays 2 → 31 dates, first = sowing date, last = sowing + 60", () => {
      const dates = generateOccurrences(
        { startDay: 0, endDay: 60, everyDays: 2 },
        "2026-10-15"
      )
      expect(dates).toHaveLength(31)
      expect(dates[0]).toBe("2026-10-15")
      // October has 31 days. 15th + 16 days = Oct 31; Nov has 30 days (+30 = 46); Dec + 14 days = 60.
      expect(dates[30]).toBe("2026-12-14")

      // Check step spacing: every day is 2 days apart
      for (let i = 1; i < dates.length; i++) {
        const prev = dates[i - 1]
        const curr = dates[i]
        if (!prev || !curr) continue
        const d1 = new Date(prev).getTime()
        const d2 = new Date(curr).getTime()
        const diffDays = Math.round((d2 - d1) / (24 * 60 * 60 * 1000))
        expect(diffDays).toBe(2)
      }
    })

    test("one-off step at day 30 (everyDays null) → 1 date", () => {
      const dates = generateOccurrences(
        { startDay: 30, endDay: null, everyDays: null },
        "2026-10-15"
      )
      expect(dates).toEqual(["2026-11-14"])
    })

    test("one-off step at day 0 → sowing date", () => {
      const dates = generateOccurrences(
        { startDay: 0, endDay: null, everyDays: null },
        "2026-10-15"
      )
      expect(dates).toEqual(["2026-10-15"])
    })

    test("step with endDay but everyDays null → one occurrence at startDay", () => {
      const dates = generateOccurrences(
        { startDay: 10, endDay: 40, everyDays: null },
        "2026-10-15"
      )
      expect(dates).toEqual(["2026-10-25"])
    })

    test("step where everyDays does not cleanly divide the interval", () => {
      // 0, 4, 8, 12 (16 is > 15)
      const dates = generateOccurrences(
        { startDay: 0, endDay: 15, everyDays: 4 },
        "2026-05-01"
      )
      expect(dates).toEqual([
        "2026-05-01",
        "2026-05-05",
        "2026-05-09",
        "2026-05-13",
      ])
    })

    test("handles leap years correctly without timezone shifts", () => {
      // 2024 is a leap year (February has 29 days)
      const leapDates = generateOccurrences(
        { startDay: 2, endDay: null, everyDays: null },
        "2024-02-27"
      )
      expect(leapDates).toEqual(["2024-02-29"])

      // 2025 is not a leap year (February has 28 days)
      const nonLeapDates = generateOccurrences(
        { startDay: 2, endDay: null, everyDays: null },
        "2025-02-27"
      )
      expect(nonLeapDates).toEqual(["2025-03-01"])
    })

    test("handles year boundaries correctly", () => {
      const dates = generateOccurrences(
        { startDay: 10, endDay: null, everyDays: null },
        "2026-12-25"
      )
      expect(dates).toEqual(["2027-01-04"])
    })

    test("returns empty array if endDay < startDay", () => {
      const dates = generateOccurrences(
        { startDay: 20, endDay: 10, everyDays: 2 },
        "2026-10-15"
      )
      expect(dates).toEqual([])
    })

    test("throws RangeError on invalid sowingDate or startDay", () => {
      expect(() =>
        generateOccurrences({ startDay: 0 }, "not-a-date")
      ).toThrow(RangeError)
      expect(() =>
        generateOccurrences({ startDay: 0 }, "2026-02-30")
      ).toThrow(RangeError)
      expect(() =>
        generateOccurrences({ startDay: -1 }, "2026-10-15")
      ).toThrow(RangeError)
      expect(() =>
        generateOccurrences({ startDay: 1.5 }, "2026-10-15")
      ).toThrow(RangeError)
    })
  })

  describe("isLate", () => {
    test("Review Focus 2: a task due yesterday in Algeria is late at 00:30 Algeria time (23:30 UTC)", () => {
      // At 23:30 UTC on 2026-10-14, it is 00:30 on 2026-10-15 in Algeria (UTC+1)
      const utcNight = new Date("2026-10-14T23:30:00Z")
      const algeriaToday = todayInAlgeria(utcNight)
      expect(algeriaToday).toBe("2026-10-15")

      const taskDueYesterday = { status: "due", dueDate: "2026-10-14" }
      expect(isLate(taskDueYesterday, algeriaToday)).toBe(true)

      const taskDueToday = { status: "due", dueDate: "2026-10-15" }
      expect(isLate(taskDueToday, algeriaToday)).toBe(false)
    })

    test("identifies late tasks for 'due' and 'postponed' statuses", () => {
      expect(
        isLate({ status: "due", dueDate: "2026-10-10" }, "2026-10-15")
      ).toBe(true)
      expect(
        isLate({ status: "postponed", dueDate: "2026-10-10" }, "2026-10-15")
      ).toBe(true)
    })

    test("returns false when task is due today or in the future", () => {
      expect(
        isLate({ status: "due", dueDate: "2026-10-15" }, "2026-10-15")
      ).toBe(false)
      expect(
        isLate({ status: "postponed", dueDate: "2026-10-16" }, "2026-10-15")
      ).toBe(false)
    })

    test("returns false when task is already done, skipped, or cancelled even if dueDate < today", () => {
      expect(
        isLate({ status: "done", dueDate: "2026-10-10" }, "2026-10-15")
      ).toBe(false)
      expect(
        isLate({ status: "skipped", dueDate: "2026-10-10" }, "2026-10-15")
      ).toBe(false)
      expect(
        isLate({ status: "cancelled", dueDate: "2026-10-10" }, "2026-10-15")
      ).toBe(false)
    })
  })
})
