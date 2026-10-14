import {
  ConflictError,
  absentHalfDaysFrom,
  currentMonthInAlgeria,
  divisorFor,
  monthBounds,
  monthlySalary,
  normalizeEmployee,
  normalizeTerms,
  preHireAbsentHalfDays,
  settlement,
  termsOn,
  todayInAlgeria,
  type PayType,
  type PaymentKind,
  type PaymentMethod,
  type PaymentTarget,
} from "@workspace/domain"
import { and, asc, desc, eq, gte, inArray, lte, ne, sql } from "drizzle-orm"

import { writeAudit } from "../audit.ts"
import type { Db, Tx } from "../client.ts"
import { attendance, employeePayTerms, employees, payrollMonths, wagePayments } from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { readPolicies } from "../settings/policies.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import {
  UUID_REGEX,
  WagesNotFoundError,
  WagesTermsOverlapError,
  canViewWagesMoney,
  checkWagesReadPermission,
  getReversedPaymentIds,
  toTerms,
} from "./shared.ts"

export type ListEmployeesFilter = {
  active?: boolean
  payType?: PayType
  onDate?: string
}

export type EmployeeListItem = {
  id: string
  name: string
  phone: string | null
  notes: string | null
  active: boolean
  payType: PayType | null
  monthlySalary: bigint | null
  effectiveFrom: string | null
  createdAt: Date
}

export type PayTermRow = {
  id: string
  employeeId: string
  payType: PayType
  monthlySalary: bigint | null
  effectiveFrom: string
  createdAt: Date
}

export type EmployeeMonthSummary = {
  month: string
  status: "closed" | "reopened" | "open"
  absentHalfDays: number
  monthlySalary: bigint | null
  gross: bigint | null
  advances: bigint | null
  net: bigint | null
  paid: bigint | null
  remaining: bigint | null
}

export type EmployeePaymentSummary = {
  id: string
  employeeId: string
  requestId: string | null
  payDate: string
  kind: PaymentKind
  amount: bigint | null
  method: PaymentMethod
  targetType: PaymentTarget
  targetRef: string | null
  note: string | null
  reversesId: string | null
  isReversed: boolean
  createdAt: Date
}

export type EmployeeDetail = {
  id: string
  name: string
  phone: string | null
  notes: string | null
  active: boolean
  createdAt: Date
  createdBy: string | null
  terms: PayTermRow[]
  months: EmployeeMonthSummary[]
  payments: EmployeePaymentSummary[]
  balance: bigint | null
}

function getLast12Months(refDate: Date = new Date()): string[] {
  const result: string[] = []
  const curMonth = currentMonthInAlgeria(refDate)
  const [yearStr, monthStr] = curMonth.split("-")
  let year = Number(yearStr)
  let month = Number(monthStr)
  for (let i = 0; i < 12; i++) {
    result.push(`${year}-${String(month).padStart(2, "0")}`)
    month--
    if (month === 0) {
      month = 12
      year--
    }
  }
  return result
}

async function getEmployeeDetailInternal(
  tx: Tx,
  ctx: TenantContext,
  id: string
): Promise<EmployeeDetail> {
  const [emp] = await tx
    .select()
    .from(employees)
    .where(eq(employees.id, id))
  if (!emp) {
    throw new WagesNotFoundError()
  }

  const moneyVisible = canViewWagesMoney(ctx)

  const termRows = await tx
    .select()
    .from(employeePayTerms)
    .where(eq(employeePayTerms.employeeId, emp.id))
    .orderBy(desc(employeePayTerms.effectiveFrom), desc(employeePayTerms.createdAt))

  const terms: PayTermRow[] = termRows.map((t) => ({
    id: t.id,
    employeeId: t.employeeId,
    payType: t.payType as PayType,
    monthlySalary: moneyVisible ? t.monthlySalary : null,
    effectiveFrom: t.effectiveFrom,
    createdAt: t.createdAt,
  }))

  const rawPayments = await tx
    .select()
    .from(wagePayments)
    .where(eq(wagePayments.employeeId, emp.id))
    .orderBy(desc(wagePayments.payDate), desc(wagePayments.createdAt))

  const reversedPaymentIds = await getReversedPaymentIds(tx)

  const payments: EmployeePaymentSummary[] = rawPayments.map((p) => ({
    id: p.id,
    employeeId: p.employeeId,
    requestId: p.requestId,
    payDate: p.payDate,
    kind: p.kind as PaymentKind,
    amount: moneyVisible ? p.amount : null,
    method: p.method as PaymentMethod,
    targetType: p.targetType as PaymentTarget,
    targetRef: p.targetRef,
    note: p.note,
    reversesId: p.reversesId,
    isReversed: reversedPaymentIds.has(p.id),
    createdAt: p.createdAt,
  }))

  const activePayments = rawPayments.filter(
    (p) => p.reversesId === null && !reversedPaymentIds.has(p.id)
  )

  const closedRows = await tx
    .select()
    .from(payrollMonths)
    .where(eq(payrollMonths.employeeId, emp.id))
    .orderBy(desc(payrollMonths.month))

  const closedMap = new Map(closedRows.map((r) => [r.month, r]))

  const policies = await readPolicies(tx)
  const divisorPolicy = policies["wages.daily_rate_divisor"]

  const monthSet = new Set<string>()
  for (const m of getLast12Months()) {
    monthSet.add(m)
  }
  for (const r of closedRows) {
    monthSet.add(r.month)
  }
  const sortedMonths = Array.from(monthSet).sort().reverse()

  const months: EmployeeMonthSummary[] = []
  let totalBalance = 0n

  for (const r of closedRows) {
    if (r.status === "closed") {
      const paid = activePayments
        .filter((p) => p.kind === "payment" && p.targetType === "month" && p.targetRef === r.month)
        .reduce((sum, p) => sum + p.amount, 0n)
      totalBalance += r.net - paid
    }
  }

  const domainTerms = termRows.map(toTerms)

  for (const month of sortedMonths) {
    const closedRow = closedMap.get(month)
    if (closedRow && closedRow.status === "closed") {
      const paid = activePayments
        .filter(
          (p) => p.kind === "payment" && p.targetType === "month" && p.targetRef === month
        )
        .reduce((sum, p) => sum + p.amount, 0n)
      const remaining = closedRow.net - paid
      months.push({
        month,
        status: "closed",
        absentHalfDays: closedRow.absentHalfDays,
        monthlySalary: moneyVisible ? closedRow.monthlySalary : null,
        gross: moneyVisible ? closedRow.gross : null,
        advances: moneyVisible ? closedRow.advances : null,
        net: moneyVisible ? closedRow.net : null,
        paid: moneyVisible ? paid : null,
        remaining: moneyVisible ? remaining : null,
      })
    } else {
      const { from, to } = monthBounds(month)
      const termOnLastDay = termsOn(domainTerms, to)
      if (termOnLastDay && termOnLastDay.payType === "monthly") {
        const attRows = await tx
          .select({ status: attendance.status })
          .from(attendance)
          .where(
            and(
              eq(attendance.employeeId, emp.id),
              gte(attendance.date, from),
              lte(attendance.date, to)
            )
          )
        const sheetAbsentHalfDays = absentHalfDaysFrom(attRows)
        const monthlyTerms = domainTerms
          .filter((t) => t.payType === "monthly")
          .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
        const firstMonthlyEffective = monthlyTerms[0]?.effectiveFrom
        const absentHalfDays = sheetAbsentHalfDays + preHireAbsentHalfDays(firstMonthlyEffective, month)
        const salaryCentimes = termOnLastDay.monthlySalaryCentimes ?? 0n
        const divisor = divisorFor(divisorPolicy, month)
        const gross = monthlySalary(salaryCentimes, absentHalfDays, divisor)
        const advances = activePayments
          .filter(
            (p) => p.kind === "advance" && p.targetType === "month" && p.targetRef === month
          )
          .reduce((sum, p) => sum + p.amount, 0n)
        const net = settlement(gross, advances)
        const paid = activePayments
          .filter(
            (p) => p.kind === "payment" && p.targetType === "month" && p.targetRef === month
          )
          .reduce((sum, p) => sum + p.amount, 0n)
        const remaining = net - paid
        months.push({
          month,
          status: closedRow?.status === "reopened" ? "reopened" : "open",
          absentHalfDays,
          monthlySalary: moneyVisible ? salaryCentimes : null,
          gross: moneyVisible ? gross : null,
          advances: moneyVisible ? advances : null,
          net: moneyVisible ? net : null,
          paid: moneyVisible ? paid : null,
          remaining: moneyVisible ? remaining : null,
        })
      }
    }
  }

  return {
    id: emp.id,
    name: emp.name,
    phone: emp.phone,
    notes: emp.notes,
    active: emp.active,
    createdAt: emp.createdAt,
    createdBy: emp.createdBy,
    terms,
    months,
    payments,
    balance: moneyVisible ? totalBalance : null,
  }
}

export async function listEmployees(
  db: Db,
  ctx: TenantContext,
  filter?: ListEmployeesFilter
): Promise<EmployeeListItem[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkWagesReadPermission(ctx)
    const moneyVisible = canViewWagesMoney(ctx)
    const onDate = filter?.onDate ?? todayInAlgeria()

    const conditions = []
    if (filter?.active !== undefined) {
      conditions.push(eq(employees.active, filter.active))
    }

    const empRows = await tx
      .select()
      .from(employees)
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(sql`lower(${employees.name})`))

    if (empRows.length === 0) {
      return []
    }

    const empIds = empRows.map((e) => e.id)
    const termRows = await tx
      .select()
      .from(employeePayTerms)
      .where(inArray(employeePayTerms.employeeId, empIds))
      .orderBy(asc(employeePayTerms.effectiveFrom))

    const termsByEmp = new Map<string, ReturnType<typeof toTerms>[]>()
    for (const t of termRows) {
      let list = termsByEmp.get(t.employeeId)
      if (!list) {
        list = []
        termsByEmp.set(t.employeeId, list)
      }
      list.push(toTerms(t))
    }

    const results: EmployeeListItem[] = []
    for (const emp of empRows) {
      const empTerms = termsByEmp.get(emp.id) ?? []
      const current = termsOn(empTerms, onDate)
      if (filter?.payType && current?.payType !== filter.payType) {
        continue
      }
      results.push({
        id: emp.id,
        name: emp.name,
        phone: emp.phone,
        notes: emp.notes,
        active: emp.active,
        payType: current ? (current.payType as PayType) : null,
        monthlySalary: moneyVisible && current ? current.monthlySalaryCentimes : null,
        effectiveFrom: current ? current.effectiveFrom : null,
        createdAt: emp.createdAt,
      })
    }

    return results
  })
}

export async function getEmployee(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<EmployeeDetail> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkWagesReadPermission(ctx)
    if (!UUID_REGEX.test(id.trim())) {
      throw new WagesNotFoundError()
    }
    return getEmployeeDetailInternal(tx, ctx, id.trim())
  })
}

export async function createEmployee(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<EmployeeDetail> {
  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    const rawTerms =
      typeof input === "object" && input !== null && "terms" in input
        ? (input as Record<string, unknown>).terms
        : input
    const empData = normalizeEmployee(input)
    const termsData = normalizeTerms(rawTerms)

    const [existing] = await tx
      .select({ id: employees.id })
      .from(employees)
      .where(sql`lower(${employees.name}) = lower(${empData.name})`)
      .limit(1)
    if (existing) {
      throw new ConflictError("errors.catalog.duplicate")
    }

    let empRow: typeof employees.$inferSelect | undefined
    try {
      const [inserted] = await tx
        .insert(employees)
        .values({
          tenantId: ctx.tenantId,
          name: empData.name,
          phone: empData.phone,
          notes: empData.notes,
          active: empData.active,
          createdBy: ctx.userId,
        })
        .returning()
      empRow = inserted
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("errors.catalog.duplicate")
      }
      throw err
    }

    if (!empRow) {
      throw new Error("Failed to insert employee")
    }

    const [termRow] = await tx
      .insert(employeePayTerms)
      .values({
        tenantId: ctx.tenantId,
        employeeId: empRow.id,
        payType: termsData.payType,
        monthlySalary: termsData.monthlySalaryCentimes,
        effectiveFrom: termsData.effectiveFrom,
        createdBy: ctx.userId,
      })
      .returning()

    if (!termRow) {
      throw new Error("Failed to insert pay terms")
    }

    await writeAudit(tx, ctx, {
      action: "employee.create",
      entityType: "employees",
      entityId: empRow.id,
      after: auditSnapshot(empRow),
    })

    await writeAudit(tx, ctx, {
      action: "employee.terms",
      entityType: "employee_pay_terms",
      entityId: termRow.id,
      after: auditSnapshot(termRow),
    })

    return getEmployeeDetailInternal(tx, ctx, empRow.id)
  })
}

export async function updateEmployee(
  db: Db,
  ctx: TenantContext,
  id: string,
  input: unknown
): Promise<EmployeeDetail> {
  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    if (!UUID_REGEX.test(id.trim())) {
      throw new WagesNotFoundError()
    }
    const [empRow] = await tx
      .select()
      .from(employees)
      .where(eq(employees.id, id.trim()))
      .for("update")

    if (!empRow) {
      throw new WagesNotFoundError()
    }

    const empData = normalizeEmployee(input)

    const [existing] = await tx
      .select({ id: employees.id })
      .from(employees)
      .where(
        and(
          sql`lower(${employees.name}) = lower(${empData.name})`,
          ne(employees.id, empRow.id)
        )
      )
      .limit(1)

    if (existing) {
      throw new ConflictError("errors.catalog.duplicate")
    }

    let updated: typeof employees.$inferSelect | undefined
    try {
      const [row] = await tx
        .update(employees)
        .set({
          name: empData.name,
          phone: empData.phone,
          notes: empData.notes,
          active: empData.active,
        })
        .where(eq(employees.id, empRow.id))
        .returning()
      updated = row
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ConflictError("errors.catalog.duplicate")
      }
      throw err
    }

    if (!updated) {
      throw new Error("Failed to update employee")
    }

    await writeAudit(tx, ctx, {
      action: "employee.update",
      entityType: "employees",
      entityId: empRow.id,
      before: auditSnapshot(empRow),
      after: auditSnapshot(updated),
    })

    return getEmployeeDetailInternal(tx, ctx, empRow.id)
  })
}

export async function setEmployeeActive(
  db: Db,
  ctx: TenantContext,
  id: string,
  active: boolean
): Promise<EmployeeDetail> {
  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    if (!UUID_REGEX.test(id.trim())) {
      throw new WagesNotFoundError()
    }
    const [empRow] = await tx
      .select()
      .from(employees)
      .where(eq(employees.id, id.trim()))
      .for("update")

    if (!empRow) {
      throw new WagesNotFoundError()
    }

    const [updated] = await tx
      .update(employees)
      .set({ active })
      .where(eq(employees.id, empRow.id))
      .returning()

    if (!updated) {
      throw new Error("Failed to update employee active state")
    }

    await writeAudit(tx, ctx, {
      action: "employee.update",
      entityType: "employees",
      entityId: empRow.id,
      before: auditSnapshot(empRow),
      after: auditSnapshot(updated),
    })

    return getEmployeeDetailInternal(tx, ctx, empRow.id)
  })
}

export async function addPayTerms(
  db: Db,
  ctx: TenantContext,
  employeeId: string,
  terms: unknown
): Promise<PayTermRow> {
  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    if (!UUID_REGEX.test(employeeId.trim())) {
      throw new WagesNotFoundError()
    }
    const [empRow] = await tx
      .select()
      .from(employees)
      .where(eq(employees.id, employeeId.trim()))
      .for("update")

    if (!empRow) {
      throw new WagesNotFoundError()
    }

    const termsData = normalizeTerms(terms)

    const [existing] = await tx
      .select({ id: employeePayTerms.id })
      .from(employeePayTerms)
      .where(
        and(
          eq(employeePayTerms.employeeId, empRow.id),
          eq(employeePayTerms.effectiveFrom, termsData.effectiveFrom)
        )
      )
      .limit(1)

    if (existing) {
      throw new WagesTermsOverlapError()
    }

    const effectiveMonth = termsData.effectiveFrom.slice(0, 7)
    const [closedMonth] = await tx
      .select({ id: payrollMonths.id })
      .from(payrollMonths)
      .where(
        and(
          eq(payrollMonths.employeeId, empRow.id),
          eq(payrollMonths.month, effectiveMonth),
          eq(payrollMonths.status, "closed")
        )
      )
      .limit(1)

    if (closedMonth) {
      throw new ConflictError("errors.wages.termsLocked")
    }

    if (termsData.payType !== "monthly") {
      const termRows = await tx
        .select()
        .from(employeePayTerms)
        .where(eq(employeePayTerms.employeeId, empRow.id))
        .orderBy(asc(employeePayTerms.effectiveFrom))

      const domainTerms = termRows.map(toTerms)
      const { from, to } = monthBounds(effectiveMonth)
      const onEffective = termsOn(domainTerms, termsData.effectiveFrom)
      const onLastDay = termsOn(domainTerms, to)
      const wasMonthly = onEffective?.payType === "monthly" || onLastDay?.payType === "monthly"

      if (wasMonthly) {
        const [payrollRow] = await tx
          .select({ id: payrollMonths.id })
          .from(payrollMonths)
          .where(
            and(
              eq(payrollMonths.employeeId, empRow.id),
              eq(payrollMonths.month, effectiveMonth)
            )
          )
          .limit(1)

        if (payrollRow) {
          throw new ConflictError("errors.wages.termsLocked")
        }

        const [attRow] = await tx
          .select({ id: attendance.id })
          .from(attendance)
          .where(
            and(
              eq(attendance.employeeId, empRow.id),
              gte(attendance.date, from),
              lte(attendance.date, to)
            )
          )
          .limit(1)

        if (attRow) {
          throw new ConflictError("errors.wages.termsLocked")
        }

        const [advRow] = await tx
          .select({ id: wagePayments.id })
          .from(wagePayments)
          .where(
            and(
              eq(wagePayments.employeeId, empRow.id),
              eq(wagePayments.kind, "advance"),
              eq(wagePayments.targetType, "month"),
              eq(wagePayments.targetRef, effectiveMonth)
            )
          )
          .limit(1)

        if (advRow) {
          throw new ConflictError("errors.wages.termsLocked")
        }
      }
    }

    let termRow: typeof employeePayTerms.$inferSelect | undefined
    try {
      const [inserted] = await tx
        .insert(employeePayTerms)
        .values({
          tenantId: ctx.tenantId,
          employeeId: empRow.id,
          payType: termsData.payType,
          monthlySalary: termsData.monthlySalaryCentimes,
          effectiveFrom: termsData.effectiveFrom,
          createdBy: ctx.userId,
        })
        .returning()
      termRow = inserted
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new WagesTermsOverlapError()
      }
      throw err
    }

    if (!termRow) {
      throw new Error("Failed to insert pay terms")
    }

    await writeAudit(tx, ctx, {
      action: "employee.terms",
      entityType: "employee_pay_terms",
      entityId: termRow.id,
      after: auditSnapshot(termRow),
    })

    const moneyVisible = canViewWagesMoney(ctx)
    return {
      id: termRow.id,
      employeeId: termRow.employeeId,
      payType: termRow.payType as PayType,
      monthlySalary: moneyVisible ? termRow.monthlySalary : null,
      effectiveFrom: termRow.effectiveFrom,
      createdAt: termRow.createdAt,
    }
  })
}
