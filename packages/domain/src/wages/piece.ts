import { isValidIsoDate } from "../dates.ts"
import { ValidationError } from "../errors.ts"
import { parseDZD } from "../money.ts"
import {
  AmbiguousNumberError,
  parseUserQuantity,
  roundHalfAwayFromZero,
} from "../stock/scaled.ts"
import { monthBounds } from "./monthly.ts"

export const LABOR_STATUSES = ["draft", "approved", "cancelled"] as const
export type LaborStatus = (typeof LABOR_STATUSES)[number]

export type WageRuleSnapshot = {
  basis: "per_ton" | "per_bag" | "per_hour" | "per_day" | "per_task" | "per_seedling" | string
  rate?: bigint
  rateCentimes?: bigint
  payOn: "produced" | "accepted" | string
  dailyTarget?: number | null
  minDaily?: bigint | null
  minDailyCentimes?: bigint | null
  bonusRule?: string | null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  )
}

/**
 * Computes piece-rate wage amount:
 * - qty: payOn "accepted" ? (accepted ?? produced) : produced
 * - per_ton: roundHalfAwayFromZero(qtyMilli × rate, 1_000_000) (qty in milli-kg, rate per ton)
 * - other bases: roundHalfAwayFromZero(qtyMilli × rate, 1000)
 * - + bonus
 */
export function computePieceAmount(
  snapshot: WageRuleSnapshot,
  qtyProducedMilli: bigint,
  qtyAcceptedMilli: bigint | null = null,
  bonus: bigint = 0n
): bigint {
  const qtyMilli =
    snapshot.payOn === "accepted"
      ? (qtyAcceptedMilli ?? qtyProducedMilli)
      : qtyProducedMilli

  const rate = snapshot.rateCentimes ?? snapshot.rate ?? 0n

  let baseAmount: bigint
  if (snapshot.basis === "per_ton") {
    baseAmount = roundHalfAwayFromZero(qtyMilli * rate, 1_000_000n)
  } else {
    baseAmount = roundHalfAwayFromZero(qtyMilli * rate, 1000n)
  }

  return baseAmount + bonus
}

/**
 * Splits a total quantity (in milli) among n workers equally with largest remainder.
 * Ties go to earlier indices. Sum of returned shares equals totalMilli exactly.
 * Example: splitTeam(1000n, 3) → [334n, 333n, 333n].
 */
export function splitTeam(totalMilli: bigint, n: number): bigint[] {
  if (!Number.isInteger(n) || n <= 0) {
    throw new RangeError("Number of workers must be a positive integer")
  }
  if (totalMilli < 0n) {
    throw new RangeError("Total quantity cannot be negative")
  }

  const count = BigInt(n)
  const base = totalMilli / count
  const remainder = Number(totalMilli % count)

  const result: bigint[] = new Array(n)
  for (let i = 0; i < n; i++) {
    result[i] = i < remainder ? base + 1n : base
  }
  return result
}

export type LaborEntryLike = {
  workDate: string
  amount?: bigint
  amountCentimes?: bigint
  minDaily?: bigint | null
  minDailyCentimes?: bigint | null
  status: LaborStatus | string
}

export type DailyTopUp = {
  workDate: string
  topUpCentimes: bigint
  topUp: bigint
  earnedCentimes: bigint
  minDailyCentimes: bigint
}

export interface DailyTopUpsResult extends Array<DailyTopUp> {
  get(workDate: string): bigint
  readonly total: bigint
}

/**
 * Calculates daily minimum wage top-ups for piece workers:
 * - Only approved entries are considered (draft / cancelled entries ignored).
 * - Per work date: topUp = max(0, max(minDaily of approved entries) − Σ approved amounts).
 */
export function dailyTopUps(entries: ReadonlyArray<LaborEntryLike>): DailyTopUpsResult {
  const approved = entries.filter((e) => e.status === "approved")

  const byDate = new Map<string, { totalEarned: bigint; maxMinDaily: bigint }>()

  for (const entry of approved) {
    const date = entry.workDate
    const existing = byDate.get(date) ?? { totalEarned: 0n, maxMinDaily: 0n }
    const amount = entry.amountCentimes ?? entry.amount ?? 0n
    const minDaily = entry.minDailyCentimes ?? entry.minDaily ?? null

    existing.totalEarned += amount
    if (minDaily !== null && minDaily > existing.maxMinDaily) {
      existing.maxMinDaily = minDaily
    }
    byDate.set(date, existing)
  }

  const sortedDates = Array.from(byDate.keys()).sort()
  const resultList: DailyTopUp[] = []
  const topUpMap = new Map<string, bigint>()
  let totalTopUps = 0n

  for (const workDate of sortedDates) {
    const data = byDate.get(workDate)
    const earned = data?.totalEarned ?? 0n
    const minDaily = data?.maxMinDaily ?? 0n
    const diff = minDaily - earned
    const topUp = diff > 0n ? diff : 0n

    topUpMap.set(workDate, topUp)
    totalTopUps += topUp

    resultList.push({
      workDate,
      topUpCentimes: topUp,
      topUp,
      earnedCentimes: earned,
      minDailyCentimes: minDaily,
    })
  }

  const result = Object.assign(resultList, {
    get(workDate: string): bigint {
      return topUpMap.get(workDate) ?? 0n
    },
    get total(): bigint {
      return totalTopUps
    },
  })

  return result
}

export type PieceBalanceInput = {
  earnings?: bigint
  topUps?: bigint | ReadonlyArray<{ topUpCentimes?: bigint; topUp?: bigint }>
  advances?: bigint
  payments?: bigint
}

/**
 * Piece balance: earnings + topUps − advances − payments.
 */
export function pieceBalance(input: PieceBalanceInput): bigint {
  const earnings = input.earnings ?? 0n
  let topUps = 0n
  if (typeof input.topUps === "bigint") {
    topUps = input.topUps
  } else if (Array.isArray(input.topUps)) {
    for (const item of input.topUps) {
      topUps += item.topUpCentimes ?? item.topUp ?? 0n
    }
  }
  const advances = input.advances ?? 0n
  const payments = input.payments ?? 0n
  return earnings + topUps - advances - payments
}

export type PayPeriodPolicy = "weekly" | "daily" | "monthly"

/**
 * Returns date bounds { from, to } for a pay period:
 * - "daily": same day { from: date, to: date }
 * - "weekly": Monday to Sunday encompassing date
 * - "monthly": 1st of month to last calendar day of month
 */
export function periodBounds(
  policy: PayPeriodPolicy | string,
  date: string
): { from: string; to: string } {
  if (!isValidIsoDate(date)) {
    throw new RangeError(`Invalid date format "${date}", expected YYYY-MM-DD`)
  }

  if (policy === "daily") {
    return { from: date, to: date }
  }

  if (policy === "monthly") {
    return monthBounds(date.slice(0, 7))
  }

  if (policy === "weekly") {
    const parts = date.split("-")
    const yearStr = parts[0]
    const monthStr = parts[1]
    const dayStr = parts[2]
    if (!yearStr || !monthStr || !dayStr) {
      throw new RangeError(`Invalid date format "${date}", expected YYYY-MM-DD`)
    }
    const year = Number(yearStr)
    const month = Number(monthStr)
    const day = Number(dayStr)

    const utcDate = new Date(Date.UTC(year, month - 1, day))
    const dayOfWeek = utcDate.getUTCDay() // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
    const daysSinceMonday = (dayOfWeek + 6) % 7

    const monday = new Date(Date.UTC(year, month - 1, day - daysSinceMonday))
    const sunday = new Date(Date.UTC(year, month - 1, day - daysSinceMonday + 6))

    const formatIso = (d: Date): string => {
      const y = d.getUTCFullYear()
      const m = String(d.getUTCMonth() + 1).padStart(2, "0")
      const dayNum = String(d.getUTCDate()).padStart(2, "0")
      return `${y}-${m}-${dayNum}`
    }

    return {
      from: formatIso(monday),
      to: formatIso(sunday),
    }
  }

  throw new RangeError(`Unknown pay period policy "${policy}", expected daily, weekly, or monthly`)
}

export type EmployeeLookup = {
  payType: string | null
  active: boolean
}

export type NormalizedLaborLine = {
  employeeId: string
  qtyProducedMilli: bigint
  qtyAcceptedMilli: bigint | null
  bonusCentimes: bigint
  payType: string | null
}

export type NormalizedLaborInput = {
  mode: "team" | "per_worker"
  employeeIds: string[]
  teamQtyMilli?: bigint
  teamAcceptedMilli?: bigint | null
  teamBonusCentimes?: bigint
  workers: NormalizedLaborLine[]
  lines: NormalizedLaborLine[]
  perWorker: NormalizedLaborLine[]
}

function parseQty(
  raw: unknown,
  field: string,
  fieldErrors: Record<string, string>,
  allowZero = false
): bigint | null {
  if (isBlank(raw)) return null
  const text = typeof raw === "number" ? String(raw) : String(raw).trim()
  try {
    const milli = parseUserQuantity(text, 3)
    if (allowZero ? milli < 0n : milli <= 0n) {
      fieldErrors[field] = "errors.field.range"
      return null
    }
    return milli
  } catch (err) {
    if (err instanceof AmbiguousNumberError) {
      fieldErrors[field] = "errors.field.ambiguousNumber"
    } else if (
      err instanceof RangeError &&
      err.message.startsWith("Too many decimal places")
    ) {
      fieldErrors[field] = "errors.field.decimals"
    } else {
      fieldErrors[field] = "errors.field.number"
    }
    return null
  }
}

function parseBonus(
  raw: unknown,
  field: string,
  fieldErrors: Record<string, string>
): bigint {
  if (isBlank(raw)) return 0n
  if (typeof raw === "bigint") {
    if (raw < 0n) {
      fieldErrors[field] = "errors.field.range"
      return 0n
    }
    return raw
  }
  if (typeof raw === "number") {
    if (raw < 0 || !Number.isFinite(raw)) {
      fieldErrors[field] = "errors.field.range"
      return 0n
    }
    try {
      return parseDZD(String(raw))
    } catch {
      fieldErrors[field] = "errors.field.money"
      return 0n
    }
  }
  try {
    const parsed = parseDZD(String(raw).trim())
    if (parsed < 0n) {
      fieldErrors[field] = "errors.field.range"
      return 0n
    }
    return parsed
  } catch {
    fieldErrors[field] = "errors.field.money"
    return 0n
  }
}

function findEmployee(
  employees: ReadonlyMap<string, EmployeeLookup>,
  id: string
): EmployeeLookup | undefined {
  return employees.get(id) ?? employees.get(id.toLowerCase())
}

/**
 * Normalizes production labor input:
 * - team mode: { employeeIds[], teamQty, teamAccepted? }
 * - per-worker mode: [{ employeeId, qtyProduced, qtyAccepted?, bonus? }] or { perWorker: [...] }
 * - 1..30 workers
 * - duplicates refused
 * - quantities typed by users via parseUserQuantity (scale 3)
 * - bonus DZD ≥ 0
 */
export function normalizeLaborInput(
  input: unknown,
  employees: ReadonlyMap<string, EmployeeLookup>
): NormalizedLaborInput {
  if (typeof input !== "object" || input === null) {
    throw new ValidationError({ form: "errors.validation" })
  }

  const source = input as Record<string, unknown>
  const fieldErrors: Record<string, string> = {}

  const isTeam =
    source.mode === "team" ||
    ("employeeIds" in source && !("perWorker" in source || "workers" in source))

  if (isTeam) {
    const rawEmployeeIds = source.employeeIds
    if (!Array.isArray(rawEmployeeIds) || rawEmployeeIds.length === 0) {
      fieldErrors.employeeIds = "errors.field.required"
      fieldErrors.workers = "errors.field.required"
    } else if (rawEmployeeIds.length > 30) {
      fieldErrors.employeeIds = "errors.field.range"
      fieldErrors.workers = "errors.field.range"
    }

    const seen = new Set<string>()
    let hasDuplicate = false
    const validEmployeeIds: string[] = []

    if (Array.isArray(rawEmployeeIds)) {
      for (let i = 0; i < rawEmployeeIds.length; i++) {
        const rawId = rawEmployeeIds[i]
        if (isBlank(rawId)) {
          fieldErrors[`employeeIds.${i}`] = "errors.field.required"
          continue
        }
        const str = String(rawId).trim()
        if (!UUID.test(str)) {
          fieldErrors[`employeeIds.${i}`] = "errors.field.reference"
          continue
        }
        const normalizedId = str.toLowerCase()
        if (seen.has(normalizedId)) {
          hasDuplicate = true
          fieldErrors[`employeeIds.${i}`] = "errors.field.duplicate"
        } else {
          seen.add(normalizedId)
        }
        const emp = findEmployee(employees, normalizedId)
        if (!emp || !emp.active) {
          fieldErrors[`employeeIds.${i}`] = "errors.field.reference"
        } else {
          validEmployeeIds.push(normalizedId)
        }
      }
    }

    if (hasDuplicate) {
      fieldErrors.employeeIds = "errors.field.duplicate"
      fieldErrors.workers = "errors.field.duplicate"
    }

    // teamQty
    let teamQtyMilli: bigint | null = null
    if (isBlank(source.teamQty)) {
      fieldErrors.teamQty = "errors.field.required"
    } else {
      teamQtyMilli = parseQty(source.teamQty, "teamQty", fieldErrors, false)
    }

    // teamAccepted
    let teamAcceptedMilli: bigint | null = null
    if (!isBlank(source.teamAccepted)) {
      teamAcceptedMilli = parseQty(source.teamAccepted, "teamAccepted", fieldErrors, true)
      if (teamAcceptedMilli !== null && teamQtyMilli !== null && teamAcceptedMilli > teamQtyMilli) {
        fieldErrors.teamAccepted = "errors.field.range"
      }
    }

    // teamBonus
    const rawTeamBonus = source.teamBonus ?? (source as Record<string, unknown>).teamBonusDzd
    const teamBonusCentimes = parseBonus(rawTeamBonus, "teamBonus", fieldErrors)

    if (Object.keys(fieldErrors).length > 0 || teamQtyMilli === null) {
      throw new ValidationError(fieldErrors)
    }

    const producedShares = splitTeam(teamQtyMilli, validEmployeeIds.length)
    const acceptedShares =
      teamAcceptedMilli !== null
        ? splitTeam(teamAcceptedMilli, validEmployeeIds.length)
        : null

    const workers: NormalizedLaborLine[] = []
    for (let i = 0; i < validEmployeeIds.length; i++) {
      const empId = validEmployeeIds[i]
      const produced = producedShares[i]
      if (!empId || produced === undefined) {
        continue
      }
      const accepted = acceptedShares ? (acceptedShares[i] ?? null) : null
      const emp = findEmployee(employees, empId)
      workers.push({
        employeeId: empId,
        qtyProducedMilli: produced,
        qtyAcceptedMilli: accepted,
        bonusCentimes: teamBonusCentimes,
        payType: emp?.payType ?? null,
      })
    }

    return {
      mode: "team",
      employeeIds: validEmployeeIds,
      teamQtyMilli,
      teamAcceptedMilli,
      teamBonusCentimes,
      workers,
      lines: workers,
      perWorker: workers,
    }
  }

  // Per-worker mode
  const rawList = Array.isArray(input)
    ? input
    : Array.isArray(source.perWorker)
      ? source.perWorker
      : Array.isArray(source.workers)
        ? source.workers
        : null

  const listKey = Array.isArray(source.perWorker) ? "perWorker" : "workers"

  if (!rawList || rawList.length === 0) {
    fieldErrors[listKey] = "errors.field.required"
    fieldErrors.workers = "errors.field.required"
  } else if (rawList.length > 30) {
    fieldErrors[listKey] = "errors.field.range"
    fieldErrors.workers = "errors.field.range"
  }

  const seen = new Set<string>()
  let hasDuplicate = false
  const workers: NormalizedLaborLine[] = []
  const employeeIds: string[] = []

  if (Array.isArray(rawList)) {
    for (let i = 0; i < rawList.length; i++) {
      const rawItem = rawList[i]
      if (typeof rawItem !== "object" || rawItem === null) {
        fieldErrors[`${listKey}.${i}.form`] = "errors.validation"
        continue
      }
      const item = rawItem as Record<string, unknown>

      // employeeId
      let empId = ""
      if (isBlank(item.employeeId)) {
        fieldErrors[`${listKey}.${i}.employeeId`] = "errors.field.required"
      } else {
        const str = String(item.employeeId).trim()
        if (!UUID.test(str)) {
          fieldErrors[`${listKey}.${i}.employeeId`] = "errors.field.reference"
        } else {
          const normalizedId = str.toLowerCase()
          if (seen.has(normalizedId)) {
            hasDuplicate = true
            fieldErrors[`${listKey}.${i}.employeeId`] = "errors.field.duplicate"
          } else {
            seen.add(normalizedId)
          }
          const emp = findEmployee(employees, normalizedId)
          if (!emp || !emp.active) {
            fieldErrors[`${listKey}.${i}.employeeId`] = "errors.field.reference"
          } else {
            empId = normalizedId
          }
        }
      }

      // qtyProduced
      let qtyProducedMilli: bigint | null = null
      if (isBlank(item.qtyProduced)) {
        fieldErrors[`${listKey}.${i}.qtyProduced`] = "errors.field.required"
      } else {
        qtyProducedMilli = parseQty(item.qtyProduced, `${listKey}.${i}.qtyProduced`, fieldErrors, false)
      }

      // qtyAccepted
      let qtyAcceptedMilli: bigint | null = null
      if (!isBlank(item.qtyAccepted)) {
        qtyAcceptedMilli = parseQty(item.qtyAccepted, `${listKey}.${i}.qtyAccepted`, fieldErrors, true)
        if (qtyAcceptedMilli !== null && qtyProducedMilli !== null && qtyAcceptedMilli > qtyProducedMilli) {
          fieldErrors[`${listKey}.${i}.qtyAccepted`] = "errors.field.range"
        }
      }

      // bonus / bonusDzd
      const bonusCentimes = parseBonus(item.bonusDzd ?? item.bonus, `${listKey}.${i}.bonus`, fieldErrors)

      if (empId && qtyProducedMilli !== null) {
        const emp = findEmployee(employees, empId)
        workers.push({
          employeeId: empId,
          qtyProducedMilli,
          qtyAcceptedMilli,
          bonusCentimes,
          payType: emp?.payType ?? null,
        })
        employeeIds.push(empId)
      }
    }
  }

  if (hasDuplicate) {
    fieldErrors[listKey] = "errors.field.duplicate"
    fieldErrors.workers = "errors.field.duplicate"
  }

  if (Object.keys(fieldErrors).length > 0) {
    throw new ValidationError(fieldErrors)
  }

  return {
    mode: "per_worker",
    employeeIds,
    workers,
    lines: workers,
    perWorker: workers,
  }
}

export type SourceDefaultQuantities = {
  qtyProducedMilli: bigint
  qtyAcceptedMilli: bigint | null
  produced: bigint
  accepted: bigint | null
}

/**
 * Returns default production quantities for labor from a source run or operation:
 * - sieving: Σ input kg (in milli-kg)
 * - mixing: output kg (in milli-kg)
 * - filling: { produced: good + damaged, accepted: good } (sachets × 1000 milli)
 * - sowing: sachets sown (sachets × 1000 milli)
 */
export function sourceDefaultQuantities(
  kind: "sieving" | "mixing" | "filling" | "sowing" | string,
  source: unknown
): SourceDefaultQuantities {
  if (typeof source !== "object" || source === null) {
    throw new RangeError("Invalid source document for sourceDefaultQuantities")
  }
  const src = source as Record<string, unknown>

  switch (kind) {
    case "sieving": {
      let sumMilliG = 0n
      if (Array.isArray(src.inputs)) {
        for (const input of src.inputs) {
          if (typeof input === "object" && input !== null) {
            const inp = input as Record<string, unknown>
            if (typeof inp.qtyMilli === "bigint") {
              sumMilliG += inp.qtyMilli
            } else if (typeof inp.qtyMilli === "number") {
              sumMilliG += BigInt(inp.qtyMilli)
            } else if (typeof inp.qtyKg === "number") {
              sumMilliG += BigInt(Math.round(inp.qtyKg * 1000 * 1000))
            } else if (typeof inp.qty === "number") {
              sumMilliG += BigInt(Math.round(inp.qty * 1000 * 1000))
            } else if (typeof inp.qty === "string") {
              try {
                sumMilliG += parseUserQuantity(inp.qty, 3) * 1000n
              } catch {
                // Ignore parse errors on source defaults
              }
            }
          }
        }
      } else if (typeof src.totalInputMilli === "bigint") {
        sumMilliG = src.totalInputMilli
      }
      const sumMilliKg = roundHalfAwayFromZero(sumMilliG, 1000n)
      return {
        qtyProducedMilli: sumMilliKg,
        qtyAcceptedMilli: null,
        produced: sumMilliKg,
        accepted: null,
      }
    }

    case "mixing": {
      let outMilliG = 0n
      if (typeof src.outputQtyMilli === "bigint") {
        outMilliG = src.outputQtyMilli
      } else if (typeof src.outputQtyMilli === "number") {
        outMilliG = BigInt(src.outputQtyMilli)
      } else if (typeof src.outputQtyKg === "number") {
        outMilliG = BigInt(Math.round(src.outputQtyKg * 1000 * 1000))
      } else if (typeof src.outputQty === "number") {
        outMilliG = BigInt(Math.round(src.outputQty * 1000 * 1000))
      } else if (typeof src.outputQty === "string") {
        try {
          outMilliG = parseUserQuantity(src.outputQty, 3) * 1000n
        } catch {
          // Ignore parse errors on source defaults
        }
      }
      const outMilliKg = roundHalfAwayFromZero(outMilliG, 1000n)
      return {
        qtyProducedMilli: outMilliKg,
        qtyAcceptedMilli: null,
        produced: outMilliKg,
        accepted: null,
      }
    }

    case "filling": {
      const good = BigInt(Math.round(Number(src.goodSachets ?? src.good ?? 0)))
      const damaged = BigInt(Math.round(Number(src.damagedSachets ?? src.damaged ?? 0)))
      const produced = (good + damaged) * 1000n
      const accepted = good * 1000n
      return {
        qtyProducedMilli: produced,
        qtyAcceptedMilli: accepted,
        produced,
        accepted,
      }
    }

    case "sowing": {
      const sown = BigInt(Math.round(Number(src.sachetsSown ?? src.sachets ?? 0)))
      const produced = sown * 1000n
      return {
        qtyProducedMilli: produced,
        qtyAcceptedMilli: null,
        produced,
        accepted: null,
      }
    }

    default:
      throw new RangeError(`Unknown source kind "${kind}"`)
  }
}
