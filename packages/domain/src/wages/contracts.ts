import { isValidIsoDate } from "../dates.ts"
import { ValidationError } from "../errors.ts"
import { parseDZD } from "../money.ts"
import { todayInAlgeria } from "./monthly.ts"

export const CONTRACT_STATUSES = ["open", "completed", "settled", "cancelled"] as const
export type ContractStatus = (typeof CONTRACT_STATUSES)[number]

export const CONTRACT_ACTIONS = ["edit", "complete", "settle", "cancel"] as const
export type ContractAction = (typeof CONTRACT_ACTIONS)[number]

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

export type ContractLink = {
  runId?: string
  batchId?: string
}

export type ContractInput = {
  employeeId?: unknown
  description?: unknown
  agreedAmount?: unknown
  agreedAmountDzd?: unknown
  startDate?: unknown
  deadline?: unknown
  link?: unknown
  runId?: unknown
  batchId?: unknown
  note?: unknown
}

export type NormalizedContract = {
  employeeId: string
  description: string
  agreedAmountCentimes: bigint
  startDate: string
  deadline: string
  runId: string | null
  batchId: string | null
  link: ContractLink | null
  note: string | null
}

export type NormalizeContractOptions = {
  requireNoteOnAmountChange?: boolean
  currentAmountCentimes?: bigint
}

/**
 * Normalizes and validates contract input:
 * - employeeId: required UUID
 * - description: string 1..200 characters
 * - agreedAmount / agreedAmountDzd: DZD > 0 (parsed via parseDZD → centimes)
 * - startDate / deadline: valid ISO dates YYYY-MM-DD
 * - deadline ≥ startDate (errors.field.range on deadline)
 * - optional link { runId?: uuid; batchId?: uuid } (at most one)
 * - note: optional string ≤ 200 (required when amount changes during update)
 */
export function normalizeContract(
  input: unknown,
  options?: NormalizeContractOptions
): NormalizedContract {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  // 1. employeeId: required UUID
  let employeeId = ""
  if (isBlank(source.employeeId)) {
    fieldErrors.employeeId = "errors.field.required"
  } else {
    const str = String(source.employeeId).trim()
    if (!UUID.test(str)) {
      fieldErrors.employeeId = "errors.field.reference"
    } else {
      employeeId = str.toLowerCase()
    }
  }

  // 2. description: required 1..200 characters
  let description = ""
  if (isBlank(source.description)) {
    fieldErrors.description = "errors.field.required"
  } else {
    const str = String(source.description).trim()
    if (str.length === 0) {
      fieldErrors.description = "errors.field.required"
    } else if (str.length > 200) {
      fieldErrors.description = "errors.field.range"
    } else {
      description = str
    }
  }

  // 3. agreedAmount / agreedAmountDzd: DZD > 0
  const amountField =
    "agreedAmountDzd" in source
      ? "agreedAmountDzd"
      : "agreedAmount" in source
        ? "agreedAmount"
        : "agreedAmountDzd"
  const rawAmount = source[amountField]
  let agreedAmountCentimes = 0n

  if (isBlank(rawAmount)) {
    fieldErrors[amountField] = "errors.field.required"
  } else if (typeof rawAmount === "bigint") {
    if (rawAmount <= 0n) {
      fieldErrors[amountField] = "errors.field.range"
    } else {
      agreedAmountCentimes = rawAmount
    }
  } else if (typeof rawAmount === "number") {
    if (rawAmount <= 0 || !Number.isFinite(rawAmount)) {
      fieldErrors[amountField] = "errors.field.range"
    } else {
      try {
        agreedAmountCentimes = parseDZD(String(rawAmount))
      } catch {
        fieldErrors[amountField] = "errors.field.money"
      }
    }
  } else {
    try {
      const centimes = parseDZD(String(rawAmount).trim())
      if (centimes <= 0n) {
        fieldErrors[amountField] = "errors.field.range"
      } else {
        agreedAmountCentimes = centimes
      }
    } catch {
      fieldErrors[amountField] = "errors.field.money"
    }
  }

  // 4. startDate: valid ISO date
  let startDate = ""
  if (isBlank(source.startDate)) {
    fieldErrors.startDate = "errors.field.required"
  } else {
    const str = String(source.startDate).trim()
    if (!isValidIsoDate(str)) {
      fieldErrors.startDate = "errors.field.date"
    } else {
      startDate = str
    }
  }

  // 5. deadline: valid ISO date
  let deadline = ""
  if (isBlank(source.deadline)) {
    fieldErrors.deadline = "errors.field.required"
  } else {
    const str = String(source.deadline).trim()
    if (!isValidIsoDate(str)) {
      fieldErrors.deadline = "errors.field.date"
    } else {
      deadline = str
    }
  }

  // Cross-field validation: deadline ≥ startDate
  if (startDate && deadline && deadline < startDate) {
    fieldErrors.deadline = "errors.field.range"
  }

  // 6. optional link: { runId?: uuid; batchId?: uuid } (at most one)
  let rawRunId: unknown
  let rawBatchId: unknown
  if (typeof source.link === "object" && source.link !== null && !Array.isArray(source.link)) {
    const linkObj = source.link as Record<string, unknown>
    rawRunId = linkObj.runId
    rawBatchId = linkObj.batchId
  }
  if (rawRunId === undefined && source.runId !== undefined) {
    rawRunId = source.runId
  }
  if (rawBatchId === undefined && source.batchId !== undefined) {
    rawBatchId = source.batchId
  }

  const hasRunId = !isBlank(rawRunId)
  const hasBatchId = !isBlank(rawBatchId)

  let runId: string | null = null
  let batchId: string | null = null

  if (hasRunId && hasBatchId) {
    fieldErrors.link = "errors.field.range"
    fieldErrors.batchId = "errors.field.range"
  }

  if (hasRunId) {
    const str = String(rawRunId).trim()
    if (!UUID.test(str)) {
      fieldErrors.runId = "errors.field.reference"
    } else {
      runId = str.toLowerCase()
    }
  }

  if (hasBatchId) {
    const str = String(rawBatchId).trim()
    if (!UUID.test(str)) {
      fieldErrors.batchId = "errors.field.reference"
    } else {
      batchId = str.toLowerCase()
    }
  }

  const link: ContractLink | null =
    runId || batchId
      ? {
          ...(runId ? { runId } : {}),
          ...(batchId ? { batchId } : {}),
        }
      : null

  // 7. note: optional string ≤ 200
  let note: string | null = null
  if (!isBlank(source.note)) {
    const str = String(source.note).trim()
    if (str.length > 200) {
      fieldErrors.note = "errors.field.range"
    } else if (str.length > 0) {
      note = str
    }
  }

  // If updating and agreed amount changes, note is required
  if (options?.requireNoteOnAmountChange && options.currentAmountCentimes !== undefined) {
    if (agreedAmountCentimes !== options.currentAmountCentimes && (note === null || note.length === 0)) {
      fieldErrors.note = "errors.field.required"
    }
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    employeeId,
    description,
    agreedAmountCentimes,
    startDate,
    deadline,
    runId,
    batchId,
    link,
    note,
  }
}

/**
 * Normalizes contract update input.
 * When the agreed amount differs from currentAmountCentimes, note is mandatory.
 */
export function normalizeContractUpdate(
  input: unknown,
  currentAmountCentimes?: bigint
): NormalizedContract {
  return normalizeContract(input, {
    requireNoteOnAmountChange: true,
    currentAmountCentimes,
  })
}

/**
 * Validates contract status transitions:
 * - edit: from "open" only
 * - complete: from "open" only
 * - settle: from "completed" only
 * - cancel: from "open" or "completed" only when !hasPayments
 */
export function canContractTransition(
  from: ContractStatus | string,
  action: ContractAction | string,
  hasPayments: boolean
): boolean {
  switch (action) {
    case "edit":
    case "complete":
      return from === "open"
    case "settle":
      return from === "completed"
    case "cancel":
      return (from === "open" || from === "completed") && !hasPayments
    default:
      return false
  }
}

/**
 * Contract is overdue if status is "open" and deadline < today (Algeria date).
 */
export function isOverdue(
  contract: { status: ContractStatus | string; deadline: string },
  today: string = todayInAlgeria()
): boolean {
  return contract.status === "open" && contract.deadline < today
}

export type ContractSettlement = {
  net: bigint
  remaining: bigint
  settled: boolean
}

/**
 * Calculates contract settlement:
 * - net: agreed − advances
 * - remaining: net − paid
 * - settled: net − paid ≤ 0
 */
export function contractSettlement(
  agreedCentimes: bigint,
  advancesCentimes: bigint,
  paidCentimes: bigint = 0n
): ContractSettlement {
  const net = agreedCentimes - advancesCentimes
  const remaining = net - paidCentimes
  const settled = remaining <= 0n
  return { net, remaining, settled }
}
