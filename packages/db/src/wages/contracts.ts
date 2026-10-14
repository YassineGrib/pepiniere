import {
  canContractTransition,
  contractSettlement,
  isOverdue,
  normalizeContract,
  normalizeContractUpdate,
  termsOn,
  todayInAlgeria,
  ValidationError,
  type ContractStatus,
} from "@workspace/domain"
import { and, asc, desc, eq, inArray, lt, sql } from "drizzle-orm"

import { writeAudit } from "../audit.ts"
import type { Db, Tx } from "../client.ts"
import {
  employeePayTerms,
  employees,
  productionBatches,
  productionRuns,
  wageContracts,
  wagePayments,
} from "../schema.ts"
import { auditSnapshot } from "../settings/audit-snapshot.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import {
  canViewWagesMoney,
  checkWagesReadPermission,
  getReversedPaymentIds,
  toTerms,
  UUID_REGEX,
  WagesContractClosedError,
  WagesContractHasPaymentsError,
  WagesNotContractError,
  WagesNotFoundError,
} from "./shared.ts"

export type ListContractsFilter = {
  employeeId?: string
  status?: ContractStatus
  overdue?: boolean
}

export type ContractPaymentItem = {
  id: string
  payDate: string
  kind: "advance" | "payment"
  amount: bigint | null
  method: string
  note: string | null
  createdAt: Date
}

export type ContractDetail = {
  id: string
  employeeId: string
  employeeName: string
  description: string
  agreedAmount: bigint | null
  startDate: string
  deadline: string
  runId: string | null
  batchId: string | null
  status: ContractStatus
  overdue: boolean
  completedAt: Date | null
  settledAt: Date | null
  cancelledAt: Date | null
  cancelReason: string | null
  notes: string | null
  advances: bigint | null
  payments: bigint | null
  net: bigint | null
  paid: bigint | null
  remaining: bigint | null
  paymentList: ContractPaymentItem[]
  createdAt: Date
  createdBy: string | null
}

export type ContractListItem = {
  id: string
  employeeId: string
  employeeName: string
  description: string
  agreedAmount: bigint | null
  startDate: string
  deadline: string
  runId: string | null
  batchId: string | null
  status: ContractStatus
  overdue: boolean
  completedAt: Date | null
  settledAt: Date | null
  cancelledAt: Date | null
  createdAt: Date
  advances: bigint | null
  paid: bigint | null
  net: bigint | null
  remaining: bigint | null
}

export type ContractTotals = {
  advances: bigint
  paid: bigint
  net: bigint
  remaining: bigint
}

export function computeContractTotals(
  agreedAmount: bigint,
  payments: ReadonlyArray<{
    id: string
    kind: string
    amount: bigint
    reversesId?: string | null
  }>,
  reversedIds?: ReadonlySet<string>
): ContractTotals {
  const revSet =
    reversedIds ??
    new Set(
      payments
        .map((p) => p.reversesId)
        .filter((id): id is string => id !== null && id !== undefined)
    )

  let advances = 0n
  let paid = 0n

  for (const p of payments) {
    if (p.reversesId !== null && p.reversesId !== undefined) {
      continue
    }
    if (revSet.has(p.id)) {
      continue
    }
    if (p.kind === "advance") {
      advances += p.amount
    } else if (p.kind === "payment") {
      paid += p.amount
    }
  }

  const { net, remaining } = contractSettlement(agreedAmount, advances, paid)

  return {
    advances,
    paid,
    net,
    remaining,
  }
}

export async function getContractDetail(
  tx: Tx,
  ctx: TenantContext,
  id: string
): Promise<ContractDetail> {
  const [row] = await tx
    .select({
      contract: wageContracts,
      employeeName: employees.name,
    })
    .from(wageContracts)
    .innerJoin(employees, eq(wageContracts.employeeId, employees.id))
    .where(and(eq(wageContracts.tenantId, ctx.tenantId), eq(wageContracts.id, id)))

  if (!row) {
    throw new WagesNotFoundError()
  }

  const reversedIds = await getReversedPaymentIds(tx)
  const paymentRows = await tx
    .select()
    .from(wagePayments)
    .where(
      and(
        eq(wagePayments.tenantId, ctx.tenantId),
        eq(wagePayments.employeeId, row.contract.employeeId),
        eq(wagePayments.targetType, "contract"),
        eq(wagePayments.targetRef, row.contract.id)
      )
    )
    .orderBy(asc(wagePayments.payDate), asc(wagePayments.createdAt))

  const totals = computeContractTotals(row.contract.agreedAmount, paymentRows, reversedIds)
  const nonReversed = paymentRows.filter((p) => p.reversesId === null && !reversedIds.has(p.id))
  const moneyVisible = canViewWagesMoney(ctx)
  const today = todayInAlgeria()
  const overdue = isOverdue(row.contract, today)

  const paymentList: ContractPaymentItem[] = nonReversed.map((p) => ({
    id: p.id,
    payDate: p.payDate,
    kind: p.kind as "advance" | "payment",
    amount: moneyVisible ? p.amount : null,
    method: p.method,
    note: p.note,
    createdAt: p.createdAt,
  }))

  return {
    id: row.contract.id,
    employeeId: row.contract.employeeId,
    employeeName: row.employeeName,
    description: row.contract.description,
    agreedAmount: moneyVisible ? row.contract.agreedAmount : null,
    startDate: row.contract.startDate,
    deadline: row.contract.deadline,
    runId: row.contract.runId,
    batchId: row.contract.batchId,
    status: row.contract.status as ContractStatus,
    overdue,
    completedAt: row.contract.completedAt,
    settledAt: row.contract.settledAt,
    cancelledAt: row.contract.cancelledAt,
    cancelReason: row.contract.cancelReason,
    notes: row.contract.notes,
    advances: moneyVisible ? totals.advances : null,
    payments: moneyVisible ? totals.paid : null,
    net: moneyVisible ? totals.net : null,
    paid: moneyVisible ? totals.paid : null,
    remaining: moneyVisible ? totals.remaining : null,
    paymentList,
    createdAt: row.contract.createdAt,
    createdBy: row.contract.createdBy,
  }
}

export async function createContract(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<ContractDetail> {
  const norm = normalizeContract(input)

  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    // 1. Lock employee row FOR UPDATE
    const [emp] = await tx
      .select()
      .from(employees)
      .where(and(eq(employees.tenantId, ctx.tenantId), eq(employees.id, norm.employeeId)))
      .for("update")

    if (!emp) {
      throw new WagesNotFoundError()
    }

    // 2. Check terms on startDate: employee's terms must be "contract"
    const termRows = await tx
      .select()
      .from(employeePayTerms)
      .where(and(eq(employeePayTerms.tenantId, ctx.tenantId), eq(employeePayTerms.employeeId, emp.id)))
      .orderBy(asc(employeePayTerms.effectiveFrom))

    const terms = termsOn(termRows.map(toTerms), norm.startDate)
    if (!terms || terms.payType !== "contract") {
      throw new WagesNotContractError()
    }

    // 3. Optional link validation
    if (norm.runId) {
      const [run] = await tx
        .select({ id: productionRuns.id })
        .from(productionRuns)
        .where(and(eq(productionRuns.tenantId, ctx.tenantId), eq(productionRuns.id, norm.runId)))
      if (!run) {
        throw new ValidationError({ runId: "errors.field.reference" })
      }
    }

    if (norm.batchId) {
      const [batch] = await tx
        .select({ id: productionBatches.id })
        .from(productionBatches)
        .where(and(eq(productionBatches.tenantId, ctx.tenantId), eq(productionBatches.id, norm.batchId)))
      if (!batch) {
        throw new ValidationError({ batchId: "errors.field.reference" })
      }
    }

    const [inserted] = await tx
      .insert(wageContracts)
      .values({
        tenantId: ctx.tenantId,
        employeeId: emp.id,
        description: norm.description,
        agreedAmount: norm.agreedAmountCentimes,
        startDate: norm.startDate,
        deadline: norm.deadline,
        runId: norm.runId,
        batchId: norm.batchId,
        status: "open",
        notes: norm.note,
        createdBy: ctx.userId,
      })
      .returning()

    if (!inserted) {
      throw new Error("Failed to insert wage contract")
    }

    await writeAudit(tx, ctx, {
      action: "wage_contract.create",
      entityType: "wage_contracts",
      entityId: inserted.id,
      after: auditSnapshot(inserted),
    })

    return getContractDetail(tx, ctx, inserted.id)
  })
}

export async function updateContract(
  db: Db,
  ctx: TenantContext,
  id: string,
  input: unknown
): Promise<ContractDetail> {
  if (!UUID_REGEX.test(id.trim())) {
    throw new WagesNotFoundError()
  }

  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    // Read contract to find employee
    const [c] = await tx
      .select()
      .from(wageContracts)
      .where(and(eq(wageContracts.tenantId, ctx.tenantId), eq(wageContracts.id, id.trim())))

    if (!c) {
      throw new WagesNotFoundError()
    }

    // Lock employee row first
    const [emp] = await tx
      .select()
      .from(employees)
      .where(and(eq(employees.tenantId, ctx.tenantId), eq(employees.id, c.employeeId)))
      .for("update")

    if (!emp) {
      throw new WagesNotFoundError()
    }

    // Lock contract row second
    const [contract] = await tx
      .select()
      .from(wageContracts)
      .where(and(eq(wageContracts.tenantId, ctx.tenantId), eq(wageContracts.id, c.id)))
      .for("update")

    if (!contract) {
      throw new WagesNotFoundError()
    }

    if (!canContractTransition(contract.status, "edit", false)) {
      throw new WagesContractClosedError()
    }

    const inputObj =
      typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {}
    const updatePayload = {
      employeeId: contract.employeeId,
      ...inputObj,
    }
    if (inputObj.employeeId === undefined || inputObj.employeeId === null) {
      updatePayload.employeeId = contract.employeeId
    }

    const norm = normalizeContractUpdate(updatePayload, contract.agreedAmount)

    // Check terms on updated startDate
    const termRows = await tx
      .select()
      .from(employeePayTerms)
      .where(and(eq(employeePayTerms.tenantId, ctx.tenantId), eq(employeePayTerms.employeeId, emp.id)))
      .orderBy(asc(employeePayTerms.effectiveFrom))

    const terms = termsOn(termRows.map(toTerms), norm.startDate)
    if (!terms || terms.payType !== "contract") {
      throw new WagesNotContractError()
    }

    if (norm.runId) {
      const [run] = await tx
        .select({ id: productionRuns.id })
        .from(productionRuns)
        .where(and(eq(productionRuns.tenantId, ctx.tenantId), eq(productionRuns.id, norm.runId)))
      if (!run) {
        throw new ValidationError({ runId: "errors.field.reference" })
      }
    }

    if (norm.batchId) {
      const [batch] = await tx
        .select({ id: productionBatches.id })
        .from(productionBatches)
        .where(and(eq(productionBatches.tenantId, ctx.tenantId), eq(productionBatches.id, norm.batchId)))
      if (!batch) {
        throw new ValidationError({ batchId: "errors.field.reference" })
      }
    }

    const [updated] = await tx
      .update(wageContracts)
      .set({
        description: norm.description,
        agreedAmount: norm.agreedAmountCentimes,
        startDate: norm.startDate,
        deadline: norm.deadline,
        runId: norm.runId,
        batchId: norm.batchId,
        notes: norm.note ?? contract.notes,
      })
      .where(eq(wageContracts.id, contract.id))
      .returning()

    if (!updated) {
      throw new Error("Failed to update wage contract")
    }

    await writeAudit(tx, ctx, {
      action: "wage_contract.update",
      entityType: "wage_contracts",
      entityId: contract.id,
      before: auditSnapshot(contract),
      after: auditSnapshot(updated),
    })

    return getContractDetail(tx, ctx, contract.id)
  })
}

export async function completeContract(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<ContractDetail> {
  if (!UUID_REGEX.test(id.trim())) {
    throw new WagesNotFoundError()
  }

  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    const [c] = await tx
      .select()
      .from(wageContracts)
      .where(and(eq(wageContracts.tenantId, ctx.tenantId), eq(wageContracts.id, id.trim())))

    if (!c) {
      throw new WagesNotFoundError()
    }

    // Lock employee first
    const [emp] = await tx
      .select()
      .from(employees)
      .where(and(eq(employees.tenantId, ctx.tenantId), eq(employees.id, c.employeeId)))
      .for("update")

    if (!emp) {
      throw new WagesNotFoundError()
    }

    // Lock contract second
    const [contract] = await tx
      .select()
      .from(wageContracts)
      .where(and(eq(wageContracts.tenantId, ctx.tenantId), eq(wageContracts.id, c.id)))
      .for("update")

    if (!contract) {
      throw new WagesNotFoundError()
    }

    if (!canContractTransition(contract.status, "complete", false)) {
      throw new WagesContractClosedError()
    }

    // Calculate settlement to see if settled immediately (net <= 0)
    const reversedIds = await getReversedPaymentIds(tx)
    const payments = await tx
      .select({
        id: wagePayments.id,
        kind: wagePayments.kind,
        amount: wagePayments.amount,
        reversesId: wagePayments.reversesId,
      })
      .from(wagePayments)
      .where(
        and(
          eq(wagePayments.tenantId, ctx.tenantId),
          eq(wagePayments.employeeId, contract.employeeId),
          eq(wagePayments.targetType, "contract"),
          eq(wagePayments.targetRef, contract.id)
        )
      )

    const totals = computeContractTotals(contract.agreedAmount, payments, reversedIds)
    const now = new Date()
    const isSettled = totals.net <= 0n || totals.remaining <= 0n
    const newStatus: ContractStatus = isSettled ? "settled" : "completed"

    const [updated] = await tx
      .update(wageContracts)
      .set({
        status: newStatus,
        completedAt: now,
        settledAt: isSettled ? now : null,
      })
      .where(eq(wageContracts.id, contract.id))
      .returning()

    if (!updated) {
      throw new Error("Failed to complete wage contract")
    }

    await writeAudit(tx, ctx, {
      action: isSettled ? "wage_contract.settle" : "wage_contract.complete",
      entityType: "wage_contracts",
      entityId: contract.id,
      before: auditSnapshot(contract),
      after: auditSnapshot(updated),
    })

    return getContractDetail(tx, ctx, contract.id)
  })
}

export async function cancelContract(
  db: Db,
  ctx: TenantContext,
  id: string,
  reason: string
): Promise<ContractDetail> {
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
    const [c] = await tx
      .select()
      .from(wageContracts)
      .where(and(eq(wageContracts.tenantId, ctx.tenantId), eq(wageContracts.id, id.trim())))

    if (!c) {
      throw new WagesNotFoundError()
    }

    // Lock employee first
    const [emp] = await tx
      .select()
      .from(employees)
      .where(and(eq(employees.tenantId, ctx.tenantId), eq(employees.id, c.employeeId)))
      .for("update")

    if (!emp) {
      throw new WagesNotFoundError()
    }

    // Lock contract second
    const [contract] = await tx
      .select()
      .from(wageContracts)
      .where(and(eq(wageContracts.tenantId, ctx.tenantId), eq(wageContracts.id, c.id)))
      .for("update")

    if (!contract) {
      throw new WagesNotFoundError()
    }

    if (contract.status === "cancelled" || contract.status === "settled") {
      throw new WagesContractClosedError()
    }

    // Check for non-reversed payments/advances
    const reversedIds = await getReversedPaymentIds(tx)
    const payments = await tx
      .select({ id: wagePayments.id, reversesId: wagePayments.reversesId })
      .from(wagePayments)
      .where(
        and(
          eq(wagePayments.tenantId, ctx.tenantId),
          eq(wagePayments.employeeId, contract.employeeId),
          eq(wagePayments.targetType, "contract"),
          eq(wagePayments.targetRef, contract.id)
        )
      )

    const hasNonReversedPayments = payments.some((p) => p.reversesId === null && !reversedIds.has(p.id))
    if (!canContractTransition(contract.status, "cancel", hasNonReversedPayments)) {
      throw new WagesContractHasPaymentsError()
    }

    const now = new Date()
    const [updated] = await tx
      .update(wageContracts)
      .set({
        status: "cancelled",
        cancelledAt: now,
        cancelReason: cleanReason,
      })
      .where(eq(wageContracts.id, contract.id))
      .returning()

    if (!updated) {
      throw new Error("Failed to cancel wage contract")
    }

    await writeAudit(tx, ctx, {
      action: "wage_contract.cancel",
      entityType: "wage_contracts",
      entityId: contract.id,
      before: auditSnapshot(contract),
      after: auditSnapshot(updated),
    })

    return getContractDetail(tx, ctx, contract.id)
  })
}

export async function getContract(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<ContractDetail> {
  if (!UUID_REGEX.test(id.trim())) {
    throw new WagesNotFoundError()
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    checkWagesReadPermission(ctx)
    return getContractDetail(tx, ctx, id.trim())
  })
}

export async function listContracts(
  db: Db,
  ctx: TenantContext,
  filter?: ListContractsFilter
): Promise<ContractListItem[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkWagesReadPermission(ctx)
    const moneyVisible = canViewWagesMoney(ctx)
    const today = todayInAlgeria()

    const conditions = [eq(wageContracts.tenantId, ctx.tenantId)]

    if (filter?.employeeId) {
      if (!UUID_REGEX.test(filter.employeeId.trim())) {
        throw new ValidationError({ employeeId: "errors.field.reference" })
      }
      conditions.push(eq(wageContracts.employeeId, filter.employeeId.trim()))
    }

    if (filter?.status) {
      conditions.push(eq(wageContracts.status, filter.status))
    }

    if (filter?.overdue === true) {
      conditions.push(eq(wageContracts.status, "open"))
      conditions.push(lt(wageContracts.deadline, today))
    } else if (filter?.overdue === false) {
      conditions.push(
        sql`(${wageContracts.status} <> 'open' or ${wageContracts.deadline} >= ${today})`
      )
    }

    const rows = await tx
      .select({
        contract: wageContracts,
        employeeName: employees.name,
      })
      .from(wageContracts)
      .innerJoin(employees, eq(wageContracts.employeeId, employees.id))
      .where(and(...conditions))
      .orderBy(desc(wageContracts.startDate), desc(wageContracts.createdAt))

    if (rows.length === 0) {
      return []
    }

    const contractIds = rows.map((r) => r.contract.id)
    const reversedIds = await getReversedPaymentIds(tx)
    const paymentRows = await tx
      .select({
        id: wagePayments.id,
        kind: wagePayments.kind,
        amount: wagePayments.amount,
        targetRef: wagePayments.targetRef,
        reversesId: wagePayments.reversesId,
      })
      .from(wagePayments)
      .where(
        and(
          eq(wagePayments.tenantId, ctx.tenantId),
          eq(wagePayments.targetType, "contract"),
          inArray(wagePayments.targetRef, contractIds)
        )
      )

    const paymentsByContract = new Map<string, typeof paymentRows>()
    for (const p of paymentRows) {
      if (p.targetRef) {
        const list = paymentsByContract.get(p.targetRef) ?? []
        list.push(p)
        paymentsByContract.set(p.targetRef, list)
      }
    }

    return rows.map((r) => {
      const pList = paymentsByContract.get(r.contract.id) ?? []
      const totals = computeContractTotals(r.contract.agreedAmount, pList, reversedIds)
      return {
        id: r.contract.id,
        employeeId: r.contract.employeeId,
        employeeName: r.employeeName,
        description: r.contract.description,
        agreedAmount: moneyVisible ? r.contract.agreedAmount : null,
        startDate: r.contract.startDate,
        deadline: r.contract.deadline,
        runId: r.contract.runId,
        batchId: r.contract.batchId,
        status: r.contract.status as ContractStatus,
        overdue: isOverdue(r.contract, today),
        completedAt: r.contract.completedAt,
        settledAt: r.contract.settledAt,
        cancelledAt: r.contract.cancelledAt,
        createdAt: r.contract.createdAt,
        advances: moneyVisible ? totals.advances : null,
        paid: moneyVisible ? totals.paid : null,
        net: moneyVisible ? totals.net : null,
        remaining: moneyVisible ? totals.remaining : null,
      }
    })
  })
}

export async function recomputeContractSettlement(
  tx: Tx,
  ctx: TenantContext,
  contractId: string
): Promise<void> {
  const [contract] = await tx
    .select()
    .from(wageContracts)
    .where(and(eq(wageContracts.tenantId, ctx.tenantId), eq(wageContracts.id, contractId)))
    .for("update")

  if (!contract) return
  if (contract.status !== "completed" && contract.status !== "settled") return

  const reversedIds = await getReversedPaymentIds(tx)
  const paymentRows = await tx
    .select({
      id: wagePayments.id,
      kind: wagePayments.kind,
      amount: wagePayments.amount,
      reversesId: wagePayments.reversesId,
    })
    .from(wagePayments)
    .where(
      and(
        eq(wagePayments.tenantId, ctx.tenantId),
        eq(wagePayments.employeeId, contract.employeeId),
        eq(wagePayments.targetType, "contract"),
        eq(wagePayments.targetRef, contract.id)
      )
    )

  const totals = computeContractTotals(contract.agreedAmount, paymentRows, reversedIds)

  if (contract.status === "completed" && totals.remaining <= 0n) {
    const now = new Date()
    await tx
      .update(wageContracts)
      .set({
        status: "settled",
        settledAt: now,
      })
      .where(eq(wageContracts.id, contract.id))

    await writeAudit(tx, ctx, {
      action: "wage_contract.settle",
      entityType: "wage_contracts",
      entityId: contract.id,
      before: auditSnapshot(contract),
      after: auditSnapshot({
        ...contract,
        status: "settled",
        settledAt: now.toISOString(),
      }),
    })
  } else if (contract.status === "settled" && totals.remaining > 0n) {
    await tx
      .update(wageContracts)
      .set({
        status: "completed",
        settledAt: null,
      })
      .where(eq(wageContracts.id, contract.id))

    await writeAudit(tx, ctx, {
      action: "wage_contract.reopen",
      entityType: "wage_contracts",
      entityId: contract.id,
      before: auditSnapshot(contract),
      after: auditSnapshot({
        ...contract,
        status: "completed",
        settledAt: null,
      }),
    })
  }
}
