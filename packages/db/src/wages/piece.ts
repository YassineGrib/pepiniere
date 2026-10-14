import {
  dailyTopUps,
  periodBounds,
  pieceBalance,
  termsOn,
  todayInAlgeria,
  type PayPeriodPolicy,
} from "@workspace/domain"
import { and, asc, eq, gte, lt, lte } from "drizzle-orm"

import type { Db, Tx } from "../client.ts"
import {
  employeePayTerms,
  employees,
  laborEntries,
  wagePayments,
} from "../schema.ts"
import { readPolicies } from "../settings/policies.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import {
  canViewWagesMoney,
  checkWagesReadPermission,
  getReversedPaymentIds,
  toTerms,
  UUID_REGEX,
  WagesNotFoundError,
} from "./shared.ts"

export type PieceStatementDayEntry = {
  id: string
  task: string
  sourceType: string
  qtyProduced: string
  qtyAccepted: string | null
  rate: bigint | null
  amount: bigint | null
  bonus: bigint | null
}

export type PieceStatementDay = {
  workDate: string
  earned: bigint | null
  topUp: bigint | null
  entries: PieceStatementDayEntry[]
}

export type PieceStatementPayment = {
  id: string
  payDate: string
  kind: "advance" | "payment"
  amount: bigint | null
  method: string
  note: string | null
}

export type PieceStatement = {
  employeeId: string
  employeeName: string
  period: {
    from: string
    to: string
    policy: PayPeriodPolicy
  }
  carriedBalance: bigint | null
  earnings: bigint | null
  topUps: bigint | null
  advances: bigint | null
  payments: bigint | null
  balance: bigint | null
  days: PieceStatementDay[]
  advancesList: PieceStatementPayment[]
  paymentsList: PieceStatementPayment[]
}

export type PieceBalanceItem = {
  employeeId: string
  employeeName: string
  active: boolean
  balance: bigint | null
}

/**
 * Calculates current piece balance for an employee within a transaction:
 * Σ approved amounts + Σ top-ups − Σ non-reversed piece advances − Σ non-reversed piece payments.
 */
export async function calculatePieceBalance(
  tx: Tx,
  ctx: TenantContext,
  employeeId: string
): Promise<bigint> {
  const entries = await tx
    .select({
      id: laborEntries.id,
      workDate: laborEntries.workDate,
      amount: laborEntries.amount,
      minDaily: laborEntries.minDaily,
      status: laborEntries.status,
    })
    .from(laborEntries)
    .where(
      and(
        eq(laborEntries.tenantId, ctx.tenantId),
        eq(laborEntries.employeeId, employeeId),
        eq(laborEntries.status, "approved")
      )
    )

  let earnings = 0n
  for (const e of entries) {
    earnings += e.amount
  }

  const topUps = dailyTopUps(
    entries.map((e) => ({
      workDate: e.workDate,
      amount: e.amount,
      minDaily: e.minDaily,
      status: e.status,
    }))
  )
  const totalTopUps = topUps.total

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
        eq(wagePayments.employeeId, employeeId),
        eq(wagePayments.targetType, "piece")
      )
    )

  const nonReversed = payments.filter((p) => p.reversesId === null && !reversedIds.has(p.id))

  let advances = 0n
  let paymentsTotal = 0n
  for (const p of nonReversed) {
    if (p.kind === "advance") {
      advances += p.amount
    } else if (p.kind === "payment") {
      paymentsTotal += p.amount
    }
  }

  return pieceBalance({
    earnings,
    topUps: totalTopUps,
    advances,
    payments: paymentsTotal,
  })
}

export async function getPieceBalance(
  db: Db | Tx,
  ctx: TenantContext,
  employeeId: string,
  outerTx?: Tx
): Promise<bigint> {
  if (outerTx) {
    return calculatePieceBalance(outerTx, ctx, employeeId)
  }
  if ("rollback" in db) {
    return calculatePieceBalance(db as Tx, ctx, employeeId)
  }
  return runAsTenant(db as Db, ctx, null, async (tx) => {
    return calculatePieceBalance(tx, ctx, employeeId)
  })
}

export async function getPieceStatement(
  db: Db,
  ctx: TenantContext,
  employeeId: string,
  date: string
): Promise<PieceStatement> {
  if (!UUID_REGEX.test(employeeId.trim())) {
    throw new WagesNotFoundError()
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    checkWagesReadPermission(ctx)
    const moneyVisible = canViewWagesMoney(ctx)

    const [emp] = await tx
      .select({ id: employees.id, name: employees.name })
      .from(employees)
      .where(and(eq(employees.tenantId, ctx.tenantId), eq(employees.id, employeeId.trim())))

    if (!emp) {
      throw new WagesNotFoundError()
    }

    const policies = await readPolicies(tx)
    const payPeriodPolicy = policies["wages.pay_period"] as PayPeriodPolicy
    const { from, to } = periodBounds(payPeriodPolicy, date)

    // 1. Carried balance: items before `from`
    const earlierEntries = await tx
      .select()
      .from(laborEntries)
      .where(
        and(
          eq(laborEntries.tenantId, ctx.tenantId),
          eq(laborEntries.employeeId, emp.id),
          eq(laborEntries.status, "approved"),
          lt(laborEntries.workDate, from)
        )
      )

    let earlierEarnings = 0n
    for (const e of earlierEntries) {
      earlierEarnings += e.amount
    }
    const earlierTopUps = dailyTopUps(
      earlierEntries.map((e) => ({
        workDate: e.workDate,
        amount: e.amount,
        minDaily: e.minDaily,
        status: e.status,
      }))
    ).total

    const reversedIds = await getReversedPaymentIds(tx)
    const earlierPayments = await tx
      .select()
      .from(wagePayments)
      .where(
        and(
          eq(wagePayments.tenantId, ctx.tenantId),
          eq(wagePayments.employeeId, emp.id),
          eq(wagePayments.targetType, "piece"),
          lt(wagePayments.payDate, from)
        )
      )

    const earlierNonReversed = earlierPayments.filter(
      (p) => p.reversesId === null && !reversedIds.has(p.id)
    )

    let earlierAdvances = 0n
    let earlierPaymentsTotal = 0n
    for (const p of earlierNonReversed) {
      if (p.kind === "advance") earlierAdvances += p.amount
      else if (p.kind === "payment") earlierPaymentsTotal += p.amount
    }

    const carriedBalance = pieceBalance({
      earnings: earlierEarnings,
      topUps: earlierTopUps,
      advances: earlierAdvances,
      payments: earlierPaymentsTotal,
    })

    // 2. Period entries (from <= workDate <= to)
    const periodEntries = await tx
      .select()
      .from(laborEntries)
      .where(
        and(
          eq(laborEntries.tenantId, ctx.tenantId),
          eq(laborEntries.employeeId, emp.id),
          eq(laborEntries.status, "approved"),
          gte(laborEntries.workDate, from),
          lte(laborEntries.workDate, to)
        )
      )
      .orderBy(asc(laborEntries.workDate), asc(laborEntries.createdAt))

    let periodEarnings = 0n
    for (const e of periodEntries) {
      periodEarnings += e.amount
    }

    const periodTopUpsResult = dailyTopUps(
      periodEntries.map((e) => ({
        workDate: e.workDate,
        amount: e.amount,
        minDaily: e.minDaily,
        status: e.status,
      }))
    )
    const periodTopUps = periodTopUpsResult.total

    // Group period entries by day
    const entriesByDate = new Map<string, typeof periodEntries>()
    for (const e of periodEntries) {
      const list = entriesByDate.get(e.workDate) ?? []
      list.push(e)
      entriesByDate.set(e.workDate, list)
    }

    const days: PieceStatementDay[] = []
    for (const [wDate, dEntries] of entriesByDate.entries()) {
      let dayEarned = 0n
      const dItems: PieceStatementDayEntry[] = []
      for (const e of dEntries) {
        dayEarned += e.amount
        dItems.push({
          id: e.id,
          task: e.task,
          sourceType: e.sourceType,
          qtyProduced: e.qtyProduced,
          qtyAccepted: e.qtyAccepted,
          rate: moneyVisible ? e.rate : null,
          amount: moneyVisible ? e.amount : null,
          bonus: moneyVisible ? e.bonus : null,
        })
      }
      const dayTopUp = periodTopUpsResult.get(wDate)
      days.push({
        workDate: wDate,
        earned: moneyVisible ? dayEarned : null,
        topUp: moneyVisible ? dayTopUp : null,
        entries: dItems,
      })
    }

    // 3. Period payments (from <= payDate <= to)
    const periodPayments = await tx
      .select()
      .from(wagePayments)
      .where(
        and(
          eq(wagePayments.tenantId, ctx.tenantId),
          eq(wagePayments.employeeId, emp.id),
          eq(wagePayments.targetType, "piece"),
          gte(wagePayments.payDate, from),
          lte(wagePayments.payDate, to)
        )
      )
      .orderBy(asc(wagePayments.payDate), asc(wagePayments.createdAt))

    const periodNonReversed = periodPayments.filter(
      (p) => p.reversesId === null && !reversedIds.has(p.id)
    )

    let periodAdvances = 0n
    let periodPaymentsTotal = 0n
    const advancesList: PieceStatementPayment[] = []
    const paymentsList: PieceStatementPayment[] = []

    for (const p of periodNonReversed) {
      if (p.kind === "advance") {
        periodAdvances += p.amount
        advancesList.push({
          id: p.id,
          payDate: p.payDate,
          kind: "advance",
          amount: moneyVisible ? p.amount : null,
          method: p.method,
          note: p.note,
        })
      } else if (p.kind === "payment") {
        periodPaymentsTotal += p.amount
        paymentsList.push({
          id: p.id,
          payDate: p.payDate,
          kind: "payment",
          amount: moneyVisible ? p.amount : null,
          method: p.method,
          note: p.note,
        })
      }
    }

    const balance =
      carriedBalance + periodEarnings + periodTopUps - periodAdvances - periodPaymentsTotal

    return {
      employeeId: emp.id,
      employeeName: emp.name,
      period: {
        from,
        to,
        policy: payPeriodPolicy,
      },
      carriedBalance: moneyVisible ? carriedBalance : null,
      earnings: moneyVisible ? periodEarnings : null,
      topUps: moneyVisible ? periodTopUps : null,
      advances: moneyVisible ? periodAdvances : null,
      payments: moneyVisible ? periodPaymentsTotal : null,
      balance: moneyVisible ? balance : null,
      days,
      advancesList,
      paymentsList,
    }
  })
}

export async function listPieceBalances(
  db: Db,
  ctx: TenantContext
): Promise<PieceBalanceItem[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkWagesReadPermission(ctx)
    const moneyVisible = canViewWagesMoney(ctx)

    // Load active employees or employees with piece records
    const allEmployees = await tx
      .select({
        id: employees.id,
        name: employees.name,
        active: employees.active,
      })
      .from(employees)
      .where(eq(employees.tenantId, ctx.tenantId))
      .orderBy(asc(employees.name))

    const termRows = await tx
      .select()
      .from(employeePayTerms)
      .where(eq(employeePayTerms.tenantId, ctx.tenantId))
      .orderBy(asc(employeePayTerms.effectiveFrom))

    const termsByEmp = new Map<string, typeof termRows>()
    for (const t of termRows) {
      const list = termsByEmp.get(t.employeeId) ?? []
      list.push(t)
      termsByEmp.set(t.employeeId, list)
    }

    // Set-based query for all approved labor entries for tenant
    const allEntries = await tx
      .select({
        employeeId: laborEntries.employeeId,
        workDate: laborEntries.workDate,
        amount: laborEntries.amount,
        minDaily: laborEntries.minDaily,
        status: laborEntries.status,
      })
      .from(laborEntries)
      .where(
        and(
          eq(laborEntries.tenantId, ctx.tenantId),
          eq(laborEntries.status, "approved")
        )
      )

    const entriesByEmp = new Map<string, typeof allEntries>()
    for (const e of allEntries) {
      const list = entriesByEmp.get(e.employeeId) ?? []
      list.push(e)
      entriesByEmp.set(e.employeeId, list)
    }

    // Set-based query for reversed payment IDs and all piece payments for tenant
    const reversedIds = await getReversedPaymentIds(tx)
    const allPayments = await tx
      .select({
        id: wagePayments.id,
        employeeId: wagePayments.employeeId,
        kind: wagePayments.kind,
        amount: wagePayments.amount,
        reversesId: wagePayments.reversesId,
      })
      .from(wagePayments)
      .where(
        and(
          eq(wagePayments.tenantId, ctx.tenantId),
          eq(wagePayments.targetType, "piece")
        )
      )

    const paymentsByEmp = new Map<string, { advances: bigint; payments: bigint }>()
    for (const p of allPayments) {
      if (p.reversesId !== null || reversedIds.has(p.id)) {
        continue
      }
      const existing = paymentsByEmp.get(p.employeeId) ?? { advances: 0n, payments: 0n }
      if (p.kind === "advance") {
        existing.advances += p.amount
      } else if (p.kind === "payment") {
        existing.payments += p.amount
      }
      paymentsByEmp.set(p.employeeId, existing)
    }

    const today = todayInAlgeria()
    const result: PieceBalanceItem[] = []

    for (const emp of allEmployees) {
      const terms = termsByEmp.get(emp.id) ?? []
      const eff = termsOn(terms.map(toTerms), today)

      const empEntries = entriesByEmp.get(emp.id) ?? []
      let earnings = 0n
      for (const e of empEntries) {
        earnings += e.amount
      }
      const topUpsTotal = dailyTopUps(
        empEntries.map((e) => ({
          workDate: e.workDate,
          amount: e.amount,
          minDaily: e.minDaily,
          status: e.status,
        }))
      ).total

      const payData = paymentsByEmp.get(emp.id) ?? { advances: 0n, payments: 0n }
      const balance = pieceBalance({
        earnings,
        topUps: topUpsTotal,
        advances: payData.advances,
        payments: payData.payments,
      })

      // If current terms are piece, or has piece balance, include
      if (eff?.payType === "piece" || balance !== 0n) {
        result.push({
          employeeId: emp.id,
          employeeName: emp.name,
          active: emp.active,
          balance: moneyVisible ? balance : null,
        })
      }
    }

    return result
  })
}
