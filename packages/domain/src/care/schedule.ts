import { isValidIsoDate } from "../dates.ts"
import { todayInAlgeria } from "../wages/monthly.ts"

export const CARE_TASK_STATUSES = [
  "due",
  "done",
  "skipped",
  "postponed",
  "cancelled",
] as const

export type CareTaskStatus = (typeof CARE_TASK_STATUSES)[number]

export const CARE_TASK_ACTIONS = [
  "done",
  "skip",
  "postpone",
  "cancel",
  "reopen",
] as const

export type CareTaskAction = (typeof CARE_TASK_ACTIONS)[number]

/**
 * Checks whether a care task status transition is allowed.
 * - done, skip, postpone, cancel: valid from "due" or "postponed"
 * - reopen (record cancelled): valid from "done" (restoring to "due")
 */
export function canTaskTransition(
  from: CareTaskStatus | string,
  action: CareTaskAction | string
): boolean {
  if (
    action === "done" ||
    action === "skip" ||
    action === "postpone" ||
    action === "cancel"
  ) {
    return from === "due" || from === "postponed"
  }
  if (action === "reopen") {
    return from === "done"
  }
  return false
}

/**
 * Returns the next task status for a valid transition.
 * Throws RangeError if transition is not permitted.
 */
export function nextTaskStatus(
  from: CareTaskStatus,
  action: CareTaskAction
): CareTaskStatus {
  if (!canTaskTransition(from, action)) {
    throw new RangeError(
      `Cannot transition care task from status "${from}" with action "${action}"`
    )
  }
  switch (action) {
    case "done":
      return "done"
    case "skip":
      return "skipped"
    case "postpone":
      return "postponed"
    case "cancel":
      return "cancelled"
    case "reopen":
      return "due"
  }
}

export type CareStepOccurrenceInput = {
  id?: string
  startDay: number
  endDay?: number | null
  everyDays?: number | null
}

/**
 * Generates ISO calendar due dates (YYYY-MM-DD) for a care step starting from sowingDate.
 * Uses UTC date arithmetic to avoid daylight saving and timezone anomalies.
 *
 * Rules:
 * - everyDays is null / undefined / <= 0: one-off occurrence at startDay
 * - everyDays is a positive integer: startDay, startDay + everyDays, ... <= endDay (where endDay = step.endDay ?? step.startDay)
 */
export function generateOccurrences(
  step: CareStepOccurrenceInput,
  sowingDate: string
): string[] {
  if (!isValidIsoDate(sowingDate)) {
    throw new RangeError(`Invalid sowing date "${sowingDate}", expected YYYY-MM-DD`)
  }
  if (!Number.isInteger(step.startDay) || step.startDay < 0) {
    throw new RangeError(`Invalid startDay ${step.startDay}, expected non-negative integer`)
  }

  const parts = sowingDate.split("-")
  const yStr = parts[0]
  const mStr = parts[1]
  const dStr = parts[2]
  if (!yStr || !mStr || !dStr) {
    throw new RangeError(`Invalid sowing date "${sowingDate}"`)
  }

  const baseYear = Number(yStr)
  const baseMonth = Number(mStr)
  const baseDay = Number(dStr)

  const addDaysIso = (days: number): string => {
    const d = new Date(Date.UTC(baseYear, baseMonth - 1, baseDay + days))
    const y = String(d.getUTCFullYear()).padStart(4, "0")
    const m = String(d.getUTCMonth() + 1).padStart(2, "0")
    const day = String(d.getUTCDate()).padStart(2, "0")
    return `${y}-${m}-${day}`
  }

  const everyDays = step.everyDays
  if (everyDays === null || everyDays === undefined || everyDays <= 0) {
    return [addDaysIso(step.startDay)]
  }

  const endDay = step.endDay ?? step.startDay
  if (endDay < step.startDay) {
    return []
  }

  const occurrences: string[] = []
  for (let day = step.startDay; day <= endDay; day += everyDays) {
    occurrences.push(addDaysIso(day))
  }
  return occurrences
}

export type CareTaskLike = {
  status: CareTaskStatus | string
  dueDate: string
}

/**
 * A care task is late if its status is "due" or "postponed" and its dueDate < today (defaults to Algeria date).
 */
export function isLate(
  task: CareTaskLike,
  today: string = todayInAlgeria()
): boolean {
  return (
    (task.status === "due" || task.status === "postponed") &&
    task.dueDate < today
  )
}
