import {
  computePieceAmount,
  formatScaled,
  isValidIsoDate,
  normalizeLaborInput,
  parseScaled,
  parseUserQuantity,
  termsOn,
  ValidationError,
  type EmployeeLookup,
  type LaborStatus,
} from "@workspace/domain"
import { and, asc, desc, eq, gte, inArray, lte, ne } from "drizzle-orm"

import { writeAudit } from "../audit.ts"
import type { Db, Tx } from "../client.ts"
import { employeePayTerms, employees, laborEntries, wageRules } from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { readPolicies } from "../settings/policies.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import {
  canViewWagesMoney,
  checkWagesReadPermission,
  toTerms,
  UUID_REGEX,
  WagesAlreadyReversedError,
  WagesNoRuleError,
  WagesNotDraftError,
  WagesNotFoundError,
} from "./shared.ts"

const VALID_TASKS = [
  "sieving",
  "mixing",
  "filling",
  "sowing",
  "irrigation",
  "treatment",
  "weeding",
  "sorting",
  "misc",
] as const

export type CreateLaborEntriesParams = {
  task: string
  workDate: string
  sourceType: "run" | "operation" | "manual" | "care"
  sourceId: string | null
  requestId?: string | null
  labor: unknown
  defaultQuantities?: {
    qtyProducedMilli?: bigint
    qtyAcceptedMilli?: bigint | null
    produced?: bigint
    accepted?: bigint | null
  }
  forceDraft?: boolean
}

function formatDefaultQty(qtyMilli: bigint): string {
  const sign = qtyMilli < 0n ? "-" : ""
  const abs = qtyMilli < 0n ? -qtyMilli : qtyMilli
  const whole = abs / 1000n
  const rem = abs % 1000n
  if (rem === 0n) {
    return `${sign}${whole}`
  }
  const frac = rem.toString().padStart(3, "0").replace(/0+$/, "")
  return `${sign}${whole},${frac}`
}

export type LaborEntryDetail = {
  id: string
  employeeId: string
  employeeName: string
  requestId: string | null
  workDate: string
  task: string
  sourceType: string
  sourceId: string | null
  qtyProduced: string
  qtyAccepted: string | null
  basis: string | null
  rate: bigint | null
  payOn: string | null
  dailyTarget: string | null
  minDaily: bigint | null
  amount: bigint | null
  bonus: bigint | null
  paid: boolean
  status: LaborStatus
  approvedBy: string | null
  approvedAt: Date | null
  cancelReason: string | null
  notes: string | null
  createdAt: Date
  createdBy: string | null
}

export type ListLaborEntriesFilter = {
  employeeId?: string
  workDate?: string
  from?: string
  to?: string
  task?: string
  sourceType?: string
  sourceId?: string
  status?: LaborStatus
}

export type UpdateLaborEntryInput = {
  qtyProduced?: unknown
  qtyAccepted?: unknown
  bonus?: unknown
  bonusDzd?: unknown
  notes?: unknown
}

export async function createLaborEntries(
  tx: Tx,
  ctx: TenantContext,
  params: CreateLaborEntriesParams
): Promise<LaborEntryDetail[]> {
  if (!VALID_TASKS.includes(params.task as (typeof VALID_TASKS)[number])) {
    throw new ValidationError({ task: "errors.field.choice" })
  }
  if (!isValidIsoDate(params.workDate)) {
    throw new ValidationError({ workDate: "errors.field.date" })
  }

  // Support array of strings (e.g. ["uuid1", "uuid2"]) as team employeeIds
  let laborInput = params.labor
  if (
    Array.isArray(laborInput) &&
    laborInput.length > 0 &&
    typeof laborInput[0] === "string"
  ) {
    laborInput = {
      mode: "team",
      employeeIds: laborInput,
    }
  }

  // Extract raw employee IDs to load pay terms
  const rawIds = new Set<string>()
  if (typeof laborInput === "object" && laborInput !== null) {
    const src = laborInput as Record<string, unknown>
    if (Array.isArray(src.employeeIds)) {
      for (const id of src.employeeIds) {
        if (typeof id === "string" && UUID_REGEX.test(id.trim())) {
          rawIds.add(id.trim().toLowerCase())
        }
      }
    }
    const workerList = Array.isArray(laborInput)
      ? laborInput
      : Array.isArray(src.perWorker)
        ? src.perWorker
        : Array.isArray(src.workers)
          ? src.workers
          : null
    if (workerList) {
      for (const item of workerList) {
        if (typeof item === "object" && item !== null) {
          const it = item as Record<string, unknown>
          if (typeof it.employeeId === "string" && UUID_REGEX.test(it.employeeId.trim())) {
            rawIds.add(it.employeeId.trim().toLowerCase())
          }
        }
      }
    }
  }

  const employeeMap = new Map<string, EmployeeLookup>()
  if (rawIds.size > 0) {
    const empRows = await tx
      .select({ id: employees.id, active: employees.active })
      .from(employees)
      .where(and(eq(employees.tenantId, ctx.tenantId), inArray(employees.id, Array.from(rawIds))))

    const foundIds = empRows.map((e) => e.id)
    const termRows =
      foundIds.length > 0
        ? await tx
            .select()
            .from(employeePayTerms)
            .where(
              and(
                eq(employeePayTerms.tenantId, ctx.tenantId),
                inArray(employeePayTerms.employeeId, foundIds)
              )
            )
            .orderBy(asc(employeePayTerms.effectiveFrom))
        : []

    const termsByEmp = new Map<string, typeof termRows>()
    for (const t of termRows) {
      const list = termsByEmp.get(t.employeeId) ?? []
      list.push(t)
      termsByEmp.set(t.employeeId, list)
    }

    for (const emp of empRows) {
      const terms = termsByEmp.get(emp.id) ?? []
      const effectiveTerms = termsOn(terms.map(toTerms), params.workDate)
      employeeMap.set(emp.id, {
        payType: effectiveTerms?.payType ?? null,
        active: emp.active,
      })
    }
  }

  // Check if any worker is piece rate
  const hasPieceWorker = Array.from(employeeMap.values()).some((w) => w.payType === "piece")
  let wageRuleRow: typeof wageRules.$inferSelect | null = null

  if (hasPieceWorker) {
    const [rule] = await tx
      .select()
      .from(wageRules)
      .where(
        and(
          eq(wageRules.tenantId, ctx.tenantId),
          eq(wageRules.task, params.task),
          eq(wageRules.active, true)
        )
      )

    if (!rule) {
      throw new WagesNoRuleError(params.task)
    }
    wageRuleRow = rule
  }

  // R2: Default quantities only when the rule basis matches the source unit:
  // sieving/mixing defaults only for per_ton rules,
  // filling/sowing only for per_bag;
  // otherwise a missing teamQty -> ValidationError({ teamQty: "errors.field.required" })
  // (for non-piece workers record the source default when available regardless of basis, amount 0).
  const canApplyDefaults =
    !hasPieceWorker ||
    (wageRuleRow !== null &&
      (((params.task === "sieving" || params.task === "mixing") && wageRuleRow.basis === "per_ton") ||
        ((params.task === "filling" || params.task === "sowing") && wageRuleRow.basis === "per_bag")))

  if (
    canApplyDefaults &&
    typeof laborInput === "object" &&
    laborInput !== null &&
    !Array.isArray(laborInput) &&
    params.defaultQuantities
  ) {
    const obj = laborInput as Record<string, unknown>
    const isTeam =
      obj.mode === "team" ||
      ("employeeIds" in obj && !("perWorker" in obj || "workers" in obj))
    const producedMilli =
      params.defaultQuantities.qtyProducedMilli ?? params.defaultQuantities.produced
    const acceptedMilli =
      params.defaultQuantities.qtyAcceptedMilli !== undefined
        ? params.defaultQuantities.qtyAcceptedMilli
        : (params.defaultQuantities.accepted ?? null)

    if (isTeam && producedMilli !== undefined) {
      const needsTeamQty =
        obj.teamQty === undefined || obj.teamQty === null || obj.teamQty === ""
      const needsTeamAccepted =
        acceptedMilli !== null &&
        (obj.teamAccepted === undefined || obj.teamAccepted === null || obj.teamAccepted === "")

      if (needsTeamQty || needsTeamAccepted) {
        laborInput = {
          ...obj,
          ...(needsTeamQty ? { teamQty: formatDefaultQty(producedMilli) } : {}),
          ...(needsTeamAccepted ? { teamAccepted: formatDefaultQty(acceptedMilli) } : {}),
        }
      }
    }
  }

  const normalized = normalizeLaborInput(laborInput, employeeMap)

  const policies = await readPolicies(tx)
  const requireApproval = policies["wages.require_supervisor_approval"]
  const status: LaborStatus = params.forceDraft ? "draft" : requireApproval ? "draft" : "approved"
  const now = new Date()

  const insertValues = normalized.workers.map((worker) => {
    const isPiece = worker.payType === "piece"
    let amount = 0n
    let basis: string | null = null
    let rate: bigint | null = null
    let payOn: string | null = null
    let dailyTarget: string | null = null
    let minDaily: bigint | null = null

    if (isPiece && wageRuleRow) {
      basis = wageRuleRow.basis
      rate = wageRuleRow.rate
      payOn = wageRuleRow.payOn
      dailyTarget = wageRuleRow.dailyTarget !== null ? String(wageRuleRow.dailyTarget) : null
      minDaily = wageRuleRow.minDaily

      amount = computePieceAmount(
        {
          basis: wageRuleRow.basis,
          rate: wageRuleRow.rate,
          payOn: wageRuleRow.payOn,
        },
        worker.qtyProducedMilli,
        worker.qtyAcceptedMilli,
        worker.bonusCentimes
      )
    }

    return {
      tenantId: ctx.tenantId,
      employeeId: worker.employeeId,
      requestId: params.requestId ?? null,
      workDate: params.workDate,
      task: params.task,
      sourceType: params.sourceType,
      sourceId: params.sourceId,
      qtyProduced: formatScaled(worker.qtyProducedMilli, 3),
      qtyAccepted:
        worker.qtyAcceptedMilli !== null ? formatScaled(worker.qtyAcceptedMilli, 3) : null,
      basis,
      rate,
      payOn,
      dailyTarget,
      minDaily,
      amount,
      bonus: isPiece ? worker.bonusCentimes : 0n,
      paid: isPiece,
      status,
      approvedBy: status === "approved" ? ctx.userId : null,
      approvedAt: status === "approved" ? now : null,
      createdBy: ctx.userId,
    }
  })

  const inserted = await tx.insert(laborEntries).values(insertValues).returning()

  for (const entry of inserted) {
    await writeAudit(tx, ctx, {
      action: "labor_entry.create",
      entityType: "labor_entries",
      entityId: entry.id,
      after: auditSnapshot(entry),
    })
  }

  const moneyVisible = canViewWagesMoney(ctx)
  const empNameMap = new Map<string, string>()
  const empRows = await tx
    .select({ id: employees.id, name: employees.name })
    .from(employees)
    .where(
      and(
        eq(employees.tenantId, ctx.tenantId),
        inArray(
          employees.id,
          inserted.map((e) => e.employeeId)
        )
      )
    )
  for (const e of empRows) {
    empNameMap.set(e.id, e.name)
  }

  return inserted.map((entry) => ({
    id: entry.id,
    employeeId: entry.employeeId,
    employeeName: empNameMap.get(entry.employeeId) ?? "",
    requestId: entry.requestId,
    workDate: entry.workDate,
    task: entry.task,
    sourceType: entry.sourceType,
    sourceId: entry.sourceId,
    qtyProduced: entry.qtyProduced,
    qtyAccepted: entry.qtyAccepted,
    basis: entry.basis,
    rate: moneyVisible ? entry.rate : null,
    payOn: entry.payOn,
    dailyTarget: entry.dailyTarget,
    minDaily: moneyVisible ? entry.minDaily : null,
    amount: moneyVisible ? entry.amount : null,
    bonus: moneyVisible ? entry.bonus : null,
    paid: entry.paid,
    status: entry.status as LaborStatus,
    approvedBy: entry.approvedBy,
    approvedAt: entry.approvedAt,
    cancelReason: entry.cancelReason,
    notes: entry.notes,
    createdAt: entry.createdAt,
    createdBy: entry.createdBy,
  }))
}

export async function createManualLabor(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<LaborEntryDetail[]> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new ValidationError({ form: "errors.validation" })
  }
  const raw = input as Record<string, unknown>
  const requestId = typeof raw.requestId === "string" ? raw.requestId.trim().toLowerCase() : ""
  if (!requestId) {
    throw new ValidationError({ requestId: "errors.field.required" })
  }
  if (!UUID_REGEX.test(requestId)) {
    throw new ValidationError({ requestId: "errors.field.reference" })
  }

  const task = typeof raw.task === "string" ? raw.task.trim() : ""
  const workDate = typeof raw.workDate === "string" ? raw.workDate.trim() : ""

  const laborPayload = raw.labor !== undefined ? raw.labor : input

  try {
    return await runAsTenant(db, ctx, "wages.record", async (tx) => {
      const existing = await tx
        .select({ id: laborEntries.id })
        .from(laborEntries)
        .where(
          and(
            eq(laborEntries.tenantId, ctx.tenantId),
            eq(laborEntries.requestId, requestId)
          )
        )
      if (existing.length > 0) {
        return Promise.all(existing.map((e) => getLaborEntryDetail(tx, ctx, e.id)))
      }

      return createLaborEntries(tx, ctx, {
        task,
        workDate,
        sourceType: "manual",
        sourceId: null,
        requestId,
        labor: laborPayload,
      })
    })
  } catch (err) {
    if (isUniqueViolation(err)) {
      return runAsTenant(db, ctx, null, async (tx) => {
        const existing = await tx
          .select({ id: laborEntries.id })
          .from(laborEntries)
          .where(
            and(
              eq(laborEntries.tenantId, ctx.tenantId),
              eq(laborEntries.requestId, requestId)
            )
          )
        if (existing.length > 0) {
          return Promise.all(existing.map((e) => getLaborEntryDetail(tx, ctx, e.id)))
        }
        throw err
      })
    }
    throw err
  }
}

export async function updateLaborEntry(
  db: Db,
  ctx: TenantContext,
  id: string,
  input: UpdateLaborEntryInput
): Promise<LaborEntryDetail> {
  if (!UUID_REGEX.test(id.trim())) {
    throw new WagesNotFoundError()
  }

  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    const [entry] = await tx
      .select()
      .from(laborEntries)
      .where(and(eq(laborEntries.tenantId, ctx.tenantId), eq(laborEntries.id, id.trim())))
      .for("update")

    if (!entry) {
      throw new WagesNotFoundError()
    }

    if (entry.status !== "draft") {
      throw new WagesNotDraftError()
    }

    let newProducedMilli = parseScaled(entry.qtyProduced, 3)
    let newAcceptedMilli = entry.qtyAccepted !== null ? parseScaled(entry.qtyAccepted, 3) : null
    let newBonusCentimes = entry.bonus
    let newNotes = entry.notes

    const fieldErrors: Record<string, string> = {}

    if ("qtyProduced" in input && input.qtyProduced !== undefined) {
      if (typeof input.qtyProduced === "string" || typeof input.qtyProduced === "number") {
        try {
          newProducedMilli = parseUserQuantity(String(input.qtyProduced), 3)
          if (newProducedMilli <= 0n) {
            fieldErrors.qtyProduced = "errors.field.range"
          }
        } catch {
          fieldErrors.qtyProduced = "errors.field.number"
        }
      } else {
        fieldErrors.qtyProduced = "errors.field.required"
      }
    }

    if ("qtyAccepted" in input && input.qtyAccepted !== undefined) {
      if (input.qtyAccepted === null || input.qtyAccepted === "") {
        newAcceptedMilli = null
      } else {
        try {
          newAcceptedMilli = parseUserQuantity(String(input.qtyAccepted), 3)
          if (newAcceptedMilli < 0n) {
            fieldErrors.qtyAccepted = "errors.field.range"
          }
        } catch {
          fieldErrors.qtyAccepted = "errors.field.number"
        }
      }
    }

    const hasBonusDzd = "bonusDzd" in input && input.bonusDzd !== undefined
    const hasBonus = "bonus" in input && input.bonus !== undefined

    if (hasBonusDzd || hasBonus) {
      const rawBonus = hasBonusDzd ? input.bonusDzd : input.bonus
      if (rawBonus === null || rawBonus === "") {
        newBonusCentimes = 0n
      } else if (typeof rawBonus === "bigint") {
        if (rawBonus < 0n) fieldErrors.bonus = "errors.field.range"
        else newBonusCentimes = rawBonus
      } else if (typeof rawBonus === "number") {
        if (rawBonus < 0) fieldErrors.bonus = "errors.field.range"
        else newBonusCentimes = BigInt(Math.round(rawBonus * 100))
      } else if (typeof rawBonus === "string") {
        try {
          const parsed = parseUserQuantity(rawBonus, 2)
          if (parsed < 0n) fieldErrors.bonus = "errors.field.range"
          else newBonusCentimes = parsed
        } catch {
          fieldErrors.bonus = "errors.field.money"
        }
      } else {
        fieldErrors.bonus = "errors.field.money"
      }
    }

    if ("notes" in input && input.notes !== undefined) {
      if (input.notes === null || input.notes === "") {
        newNotes = null
      } else {
        const str = String(input.notes).trim()
        if (str.length > 500) {
          fieldErrors.notes = "errors.field.range"
        } else {
          newNotes = str
        }
      }
    }

    // R5: after merging the changes, re-check accepted <= produced (errors.field.range on qtyAccepted)
    if (newAcceptedMilli !== null && newAcceptedMilli > newProducedMilli) {
      fieldErrors.qtyAccepted = "errors.field.range"
    }

    if (Object.keys(fieldErrors).length > 0) {
      throw new ValidationError(fieldErrors)
    }

    let amount = 0n
    if (entry.paid && entry.basis && entry.rate !== null && entry.payOn) {
      amount = computePieceAmount(
        {
          basis: entry.basis,
          rate: entry.rate,
          payOn: entry.payOn,
        },
        newProducedMilli,
        newAcceptedMilli,
        newBonusCentimes
      )
    }

    const [updated] = await tx
      .update(laborEntries)
      .set({
        qtyProduced: formatScaled(newProducedMilli, 3),
        qtyAccepted: newAcceptedMilli !== null ? formatScaled(newAcceptedMilli, 3) : null,
        bonus: newBonusCentimes,
        amount,
        notes: newNotes,
      })
      .where(eq(laborEntries.id, entry.id))
      .returning()

    if (!updated) {
      throw new Error("Failed to update labor entry")
    }

    await writeAudit(tx, ctx, {
      action: "labor_entry.update",
      entityType: "labor_entries",
      entityId: entry.id,
      before: auditSnapshot(entry),
      after: auditSnapshot(updated),
    })

    return getLaborEntryDetail(tx, ctx, entry.id)
  })
}

export async function approveLaborEntries(
  db: Db,
  ctx: TenantContext,
  ids: string[]
): Promise<LaborEntryDetail[]> {
  if (!Array.isArray(ids) || ids.length === 0) {
    return []
  }

  for (const id of ids) {
    if (!UUID_REGEX.test(id.trim())) {
      throw new WagesNotFoundError()
    }
  }

  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    const entries = await tx
      .select()
      .from(laborEntries)
      .where(and(eq(laborEntries.tenantId, ctx.tenantId), inArray(laborEntries.id, ids)))
      .for("update")

    if (entries.length !== ids.length) {
      throw new WagesNotFoundError()
    }

    for (const entry of entries) {
      if (entry.status !== "draft") {
        throw new WagesNotDraftError()
      }
    }

    const now = new Date()
    await tx
      .update(laborEntries)
      .set({
        status: "approved",
        approvedBy: ctx.userId,
        approvedAt: now,
      })
      .where(and(eq(laborEntries.tenantId, ctx.tenantId), inArray(laborEntries.id, ids)))

    for (const entry of entries) {
      await writeAudit(tx, ctx, {
        action: "labor_entry.approve",
        entityType: "labor_entries",
        entityId: entry.id,
        before: auditSnapshot(entry),
        after: auditSnapshot({
          ...entry,
          status: "approved",
          approvedBy: ctx.userId,
          approvedAt: now,
        }),
      })
    }

    return Promise.all(ids.map((id) => getLaborEntryDetail(tx, ctx, id)))
  })
}

export async function cancelLaborEntry(
  db: Db,
  ctx: TenantContext,
  id: string,
  reason: string
): Promise<LaborEntryDetail> {
  if (reason === undefined || reason === null || (typeof reason === "string" && reason.trim() === "")) {
    throw new ValidationError({ reason: "errors.field.required" })
  }
  if (typeof reason !== "string" || reason.trim().length > 200) {
    throw new ValidationError({ reason: "errors.field.range" })
  }
  const cleanReason = reason.trim()

  if (!UUID_REGEX.test(id.trim())) {
    throw new WagesNotFoundError()
  }

  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    const [entryInfo] = await tx
      .select({ id: laborEntries.id, employeeId: laborEntries.employeeId })
      .from(laborEntries)
      .where(and(eq(laborEntries.tenantId, ctx.tenantId), eq(laborEntries.id, id.trim())))

    if (!entryInfo) {
      throw new WagesNotFoundError()
    }

    // R9 Lock order: lock affected employee row FOR UPDATE before locking labor row
    await tx
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.tenantId, ctx.tenantId), eq(employees.id, entryInfo.employeeId)))
      .for("update")

    const [entry] = await tx
      .select()
      .from(laborEntries)
      .where(and(eq(laborEntries.tenantId, ctx.tenantId), eq(laborEntries.id, id.trim())))
      .for("update")

    if (!entry) {
      throw new WagesNotFoundError()
    }

    if (entry.status === "cancelled") {
      throw new WagesAlreadyReversedError()
    }

    const [updated] = await tx
      .update(laborEntries)
      .set({
        status: "cancelled",
        cancelReason: cleanReason,
      })
      .where(eq(laborEntries.id, entry.id))
      .returning()

    if (!updated) {
      throw new Error("Failed to cancel labor entry")
    }

    await writeAudit(tx, ctx, {
      action: "labor_entry.cancel",
      entityType: "labor_entries",
      entityId: entry.id,
      before: auditSnapshot(entry),
      after: auditSnapshot(updated),
    })

    return getLaborEntryDetail(tx, ctx, entry.id)
  })
}

export async function cancelLaborForSource(
  tx: Tx,
  ctx: TenantContext,
  sourceType: "run" | "operation" | "care",
  sourceId: string | string[],
  reason: string
): Promise<void> {
  const cleanReason = reason.trim()
  const sourceIds = Array.isArray(sourceId) ? sourceId : [sourceId]
  if (sourceIds.length === 0) return

  const matching = await tx
    .select({ id: laborEntries.id, employeeId: laborEntries.employeeId })
    .from(laborEntries)
    .where(
      and(
        eq(laborEntries.tenantId, ctx.tenantId),
        eq(laborEntries.sourceType, sourceType),
        inArray(laborEntries.sourceId, sourceIds),
        ne(laborEntries.status, "cancelled")
      )
    )

  if (matching.length === 0) return

  const sortedEmpIds = Array.from(new Set(matching.map((e) => e.employeeId))).sort()

  // R9 Lock order: lock affected employee rows (sorted ids) FOR UPDATE before locking labor rows
  await tx
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.tenantId, ctx.tenantId), inArray(employees.id, sortedEmpIds)))
    .orderBy(asc(employees.id))
    .for("update")

  const entries = await tx
    .select()
    .from(laborEntries)
    .where(
      and(
        eq(laborEntries.tenantId, ctx.tenantId),
        eq(laborEntries.sourceType, sourceType),
        inArray(laborEntries.sourceId, sourceIds),
        ne(laborEntries.status, "cancelled")
      )
    )
    .orderBy(asc(laborEntries.id))
    .for("update")

  if (entries.length === 0) return

  await tx
    .update(laborEntries)
    .set({
      status: "cancelled",
      cancelReason: cleanReason,
    })
    .where(
      and(
        eq(laborEntries.tenantId, ctx.tenantId),
        eq(laborEntries.sourceType, sourceType),
        inArray(laborEntries.sourceId, sourceIds),
        ne(laborEntries.status, "cancelled")
      )
    )

  for (const entry of entries) {
    await writeAudit(tx, ctx, {
      action: "labor_entry.cancel",
      entityType: "labor_entries",
      entityId: entry.id,
      before: auditSnapshot(entry),
      after: auditSnapshot({
        ...entry,
        status: "cancelled",
        cancelReason: cleanReason,
      }),
    })
  }
}

export async function getLaborEntryDetail(
  tx: Tx,
  ctx: TenantContext,
  id: string
): Promise<LaborEntryDetail> {
  const moneyVisible = canViewWagesMoney(ctx)

  const [row] = await tx
    .select({
      entry: laborEntries,
      employeeName: employees.name,
    })
    .from(laborEntries)
    .innerJoin(employees, eq(laborEntries.employeeId, employees.id))
    .where(and(eq(laborEntries.tenantId, ctx.tenantId), eq(laborEntries.id, id.trim())))

  if (!row) {
    throw new WagesNotFoundError()
  }

  return {
    id: row.entry.id,
    employeeId: row.entry.employeeId,
    employeeName: row.employeeName,
    requestId: row.entry.requestId,
    workDate: row.entry.workDate,
    task: row.entry.task,
    sourceType: row.entry.sourceType,
    sourceId: row.entry.sourceId,
    qtyProduced: row.entry.qtyProduced,
    qtyAccepted: row.entry.qtyAccepted,
    basis: row.entry.basis,
    rate: moneyVisible ? row.entry.rate : null,
    payOn: row.entry.payOn,
    dailyTarget: row.entry.dailyTarget,
    minDaily: moneyVisible ? row.entry.minDaily : null,
    amount: moneyVisible ? row.entry.amount : null,
    bonus: moneyVisible ? row.entry.bonus : null,
    paid: row.entry.paid,
    status: row.entry.status as LaborStatus,
    approvedBy: row.entry.approvedBy,
    approvedAt: row.entry.approvedAt,
    cancelReason: row.entry.cancelReason,
    notes: row.entry.notes,
    createdAt: row.entry.createdAt,
    createdBy: row.entry.createdBy,
  }
}

export async function getLaborEntry(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<LaborEntryDetail> {
  if (!UUID_REGEX.test(id.trim())) {
    throw new WagesNotFoundError()
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    checkWagesReadPermission(ctx)
    return getLaborEntryDetail(tx, ctx, id.trim())
  })
}

export async function listLaborEntries(
  db: Db,
  ctx: TenantContext,
  filters?: ListLaborEntriesFilter
): Promise<LaborEntryDetail[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkWagesReadPermission(ctx)
    const moneyVisible = canViewWagesMoney(ctx)

    const conditions = [eq(laborEntries.tenantId, ctx.tenantId)]

    if (filters?.employeeId) {
      if (!UUID_REGEX.test(filters.employeeId.trim())) {
        throw new ValidationError({ employeeId: "errors.field.reference" })
      }
      conditions.push(eq(laborEntries.employeeId, filters.employeeId.trim()))
    }
    if (filters?.workDate) {
      conditions.push(eq(laborEntries.workDate, filters.workDate))
    }
    if (filters?.from) {
      conditions.push(gte(laborEntries.workDate, filters.from))
    }
    if (filters?.to) {
      conditions.push(lte(laborEntries.workDate, filters.to))
    }
    if (filters?.task) {
      conditions.push(eq(laborEntries.task, filters.task))
    }
    if (filters?.sourceType) {
      conditions.push(eq(laborEntries.sourceType, filters.sourceType.trim()))
    }
    if (filters?.sourceId) {
      conditions.push(eq(laborEntries.sourceId, filters.sourceId.trim()))
    }
    if (filters?.status) {
      conditions.push(eq(laborEntries.status, filters.status))
    }

    const rows = await tx
      .select({
        entry: laborEntries,
        employeeName: employees.name,
      })
      .from(laborEntries)
      .innerJoin(employees, eq(laborEntries.employeeId, employees.id))
      .where(and(...conditions))
      .orderBy(desc(laborEntries.workDate), desc(laborEntries.createdAt))

    return rows.map((r) => ({
      id: r.entry.id,
      employeeId: r.entry.employeeId,
      employeeName: r.employeeName,
      requestId: r.entry.requestId,
      workDate: r.entry.workDate,
      task: r.entry.task,
      sourceType: r.entry.sourceType,
      sourceId: r.entry.sourceId,
      qtyProduced: r.entry.qtyProduced,
      qtyAccepted: r.entry.qtyAccepted,
      basis: r.entry.basis,
      rate: moneyVisible ? r.entry.rate : null,
      payOn: r.entry.payOn,
      dailyTarget: r.entry.dailyTarget,
      minDaily: moneyVisible ? r.entry.minDaily : null,
      amount: moneyVisible ? r.entry.amount : null,
      bonus: moneyVisible ? r.entry.bonus : null,
      paid: r.entry.paid,
      status: r.entry.status as LaborStatus,
      approvedBy: r.entry.approvedBy,
      approvedAt: r.entry.approvedAt,
      cancelReason: r.entry.cancelReason,
      notes: r.entry.notes,
      createdAt: r.entry.createdAt,
      createdBy: r.entry.createdBy,
    }))
  })
}

export type ActiveWageRuleItem = {
  id: string
  task: string
  basis: string
  rate: bigint | null
  payOn: string
  dailyTarget: string | null
  minDaily: bigint | null
  bonusRule: string | null
}

export async function listActiveWageRules(
  db: Db,
  ctx: TenantContext
): Promise<ActiveWageRuleItem[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkWagesReadPermission(ctx)
    const moneyVisible = canViewWagesMoney(ctx)

    const rows = await tx
      .select()
      .from(wageRules)
      .where(and(eq(wageRules.tenantId, ctx.tenantId), eq(wageRules.active, true)))
      .orderBy(asc(wageRules.task))

    return rows.map((r) => ({
      id: r.id,
      task: r.task,
      basis: r.basis,
      rate: moneyVisible ? r.rate : null,
      payOn: r.payOn,
      dailyTarget: r.dailyTarget !== null ? String(r.dailyTarget) : null,
      minDaily: moneyVisible ? r.minDaily : null,
      bonusRule: r.bonusRule,
    }))
  })
}
