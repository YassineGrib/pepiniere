import {
  absentHalfDaysFrom,
  divisorFor,
  monthBounds,
  monthlySalary,
  preHireAbsentHalfDays,
  settlement,
  termsOn,
  ValidationError,
} from "@workspace/domain"
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm"

import { writeAudit } from "../audit.ts"
import type { Db } from "../client.ts"
import { attendance, employeePayTerms, employees, payrollMonths, wagePayments } from "../schema.ts"
import { auditSnapshot } from "../settings/audit-snapshot.ts"
import { readPolicies } from "../settings/policies.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import {
  MONTH_ISO_REGEX,
  UUID_REGEX,
  WagesMonthClosedError,
  WagesMonthNotClosedError,
  WagesNotFoundError,
  WagesNotMonthlyError,
  canViewWagesMoney,
  checkWagesReadPermission,
  getReversedPaymentIds,
  toTerms,
} from "./shared.ts"

export type PayrollMonthPreviewItem = {
  employeeId: string
  employeeName: string
  month: string
  status: "closed" | "reopened" | "open"
  absentHalfDays: number
  monthlySalary: bigint | null
  gross: bigint | null
  advances: bigint | null
  net: bigint | null
  paid: bigint | null
  remaining: bigint | null
  closedAt: Date | null
  closedBy: string | null
}

export type PayrollMonthClosedItem = {
  id: string
  employeeId: string
  month: string
  status: "closed" | "reopened"
  absentHalfDays: number
  monthlySalary: bigint | null
  gross: bigint | null
  advances: bigint | null
  net: bigint | null
  closedAt: Date | null
  closedBy: string | null
  createdAt: Date
}

export async function previewMonth(
  db: Db,
  ctx: TenantContext,
  month: string
): Promise<PayrollMonthPreviewItem[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkWagesReadPermission(ctx)
    const cleanMonth = month.trim()
    if (!MONTH_ISO_REGEX.test(cleanMonth)) {
      throw new ValidationError({ month: "errors.field.date" })
    }

    const moneyVisible = canViewWagesMoney(ctx)
    const { from, to } = monthBounds(cleanMonth)

    const policies = await readPolicies(tx)
    const divisorPolicy = policies["wages.daily_rate_divisor"]
    const divisor = divisorFor(divisorPolicy, cleanMonth)

    const activeCandidateEmps = await tx
      .select()
      .from(employees)
      .orderBy(asc(sql`lower(${employees.name})`))

    if (activeCandidateEmps.length === 0) {
      return []
    }

    const allCandidateIds = activeCandidateEmps.map((e) => e.id)
    const termRows = await tx
      .select()
      .from(employeePayTerms)
      .where(inArray(employeePayTerms.employeeId, allCandidateIds))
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

    const closedRows = await tx
      .select()
      .from(payrollMonths)
      .where(eq(payrollMonths.month, cleanMonth))

    const closedByEmpId = new Map(closedRows.map((r) => [r.employeeId, r]))

    const attRows = await tx
      .select({ employeeId: attendance.employeeId, status: attendance.status })
      .from(attendance)
      .where(
        and(
          inArray(attendance.employeeId, allCandidateIds),
          gte(attendance.date, from),
          lte(attendance.date, to)
        )
      )

    const attByEmp = new Map<string, typeof attRows>()
    for (const a of attRows) {
      let list = attByEmp.get(a.employeeId)
      if (!list) {
        list = []
        attByEmp.set(a.employeeId, list)
      }
      list.push(a)
    }

    const rawPayments = await tx
      .select()
      .from(wagePayments)
      .where(
        and(
          inArray(wagePayments.employeeId, allCandidateIds),
          eq(wagePayments.targetType, "month"),
          eq(wagePayments.targetRef, cleanMonth)
        )
      )

    const reversedPaymentIds = await getReversedPaymentIds(tx)
    const activePayments = rawPayments.filter(
      (p) => p.reversesId === null && !reversedPaymentIds.has(p.id)
    )

    const activeAdvancesByEmp = new Map<string, bigint>()
    const activePaymentsByEmp = new Map<string, bigint>()
    for (const p of activePayments) {
      if (p.kind === "advance") {
        const cur = activeAdvancesByEmp.get(p.employeeId) ?? 0n
        activeAdvancesByEmp.set(p.employeeId, cur + p.amount)
      } else if (p.kind === "payment") {
        const cur = activePaymentsByEmp.get(p.employeeId) ?? 0n
        activePaymentsByEmp.set(p.employeeId, cur + p.amount)
      }
    }

    const monthlyWorkers = activeCandidateEmps.filter((emp) => {
      if (closedByEmpId.has(emp.id)) return true
      const terms = termsByEmp.get(emp.id) ?? []
      const current = termsOn(terms, to)
      const isMonthlyOnLastDay = current?.payType === "monthly"
      const hasAttendance = (attByEmp.get(emp.id)?.length ?? 0) > 0
      const hasAdvances = (activeAdvancesByEmp.get(emp.id) ?? 0n) > 0n
      return isMonthlyOnLastDay || hasAttendance || hasAdvances
    })

    if (monthlyWorkers.length === 0) {
      return []
    }

    const results: PayrollMonthPreviewItem[] = []
    for (const emp of monthlyWorkers) {
      const closedRow = closedByEmpId.get(emp.id)
      const empTerms = termsByEmp.get(emp.id) ?? []
      const termOnLastDay = termsOn(empTerms, to)
      const paid = activePaymentsByEmp.get(emp.id) ?? 0n

      if (closedRow && closedRow.status === "closed") {
        const remaining = closedRow.net - paid
        results.push({
          employeeId: emp.id,
          employeeName: emp.name,
          month: cleanMonth,
          status: "closed",
          absentHalfDays: closedRow.absentHalfDays,
          monthlySalary: moneyVisible ? closedRow.monthlySalary : null,
          gross: moneyVisible ? closedRow.gross : null,
          advances: moneyVisible ? closedRow.advances : null,
          net: moneyVisible ? closedRow.net : null,
          paid: moneyVisible ? paid : null,
          remaining: moneyVisible ? remaining : null,
          closedAt: closedRow.closedAt,
          closedBy: closedRow.closedBy,
        })
      } else {
        const empAtt = attByEmp.get(emp.id) ?? []
        const sheetAbsentHalfDays = absentHalfDaysFrom(empAtt)
        const monthlyTerms = empTerms
          .filter((t) => t.payType === "monthly")
          .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
        const firstMonthlyEffective = monthlyTerms[0]?.effectiveFrom
        const preHire = preHireAbsentHalfDays(firstMonthlyEffective, cleanMonth)
        const absentHalfDays = sheetAbsentHalfDays + preHire
        const salaryCentimes = termOnLastDay?.monthlySalaryCentimes ?? 0n
        const gross = monthlySalary(salaryCentimes, absentHalfDays, divisor)
        const advances = activeAdvancesByEmp.get(emp.id) ?? 0n
        const net = settlement(gross, advances)
        const remaining = net - paid
        results.push({
          employeeId: emp.id,
          employeeName: emp.name,
          month: cleanMonth,
          status: closedRow?.status === "reopened" ? "reopened" : "open",
          absentHalfDays,
          monthlySalary: moneyVisible ? salaryCentimes : null,
          gross: moneyVisible ? gross : null,
          advances: moneyVisible ? advances : null,
          net: moneyVisible ? net : null,
          paid: moneyVisible ? paid : null,
          remaining: moneyVisible ? remaining : null,
          closedAt: closedRow?.closedAt ?? null,
          closedBy: closedRow?.closedBy ?? null,
        })
      }
    }

    return results
  })
}

export type CloseMonthRowInput = {
  employeeId: string
  absentHalfDays: number | null
}

export async function closeMonth(
  db: Db,
  ctx: TenantContext,
  month: string,
  rows: ReadonlyArray<CloseMonthRowInput>
): Promise<PayrollMonthClosedItem[]> {
  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    const cleanMonth = month.trim()
    if (!MONTH_ISO_REGEX.test(cleanMonth)) {
      throw new ValidationError({ month: "errors.field.date" })
    }

    if (rows.length === 0) {
      return []
    }

    const { from, to } = monthBounds(cleanMonth)
    const daysInMonth = Number(to.split("-")[2])
    const maxHalfDays = 2 * daysInMonth

    for (const [idx, r] of rows.entries()) {
      if (!r.employeeId || typeof r.employeeId !== "string" || !UUID_REGEX.test(r.employeeId.trim())) {
        throw new ValidationError({ [`rows.${idx}.employeeId`]: "errors.field.reference" })
      }
      if (r.absentHalfDays !== null) {
        if (
          typeof r.absentHalfDays !== "number" ||
          !Number.isInteger(r.absentHalfDays) ||
          r.absentHalfDays < 0 ||
          r.absentHalfDays > maxHalfDays
        ) {
          throw new ValidationError({ [`rows.${idx}.absentHalfDays`]: "errors.field.range" })
        }
      }
    }

    const uniqueEmpIds = Array.from(new Set(rows.map((r) => r.employeeId.trim())))
    if (uniqueEmpIds.length !== rows.length) {
      throw new ValidationError({ employeeId: "errors.field.duplicate" })
    }

    const empRows = await tx
      .select()
      .from(employees)
      .where(inArray(employees.id, uniqueEmpIds))
      .for("update")

    if (empRows.length !== uniqueEmpIds.length) {
      throw new WagesNotFoundError()
    }

    const existingPayrollMonths = await tx
      .select()
      .from(payrollMonths)
      .where(
        and(
          inArray(payrollMonths.employeeId, uniqueEmpIds),
          eq(payrollMonths.month, cleanMonth)
        )
      )
      .for("update")

    for (const ex of existingPayrollMonths) {
      if (ex.status === "closed") {
        throw new WagesMonthClosedError()
      }
    }

    const termRows = await tx
      .select()
      .from(employeePayTerms)
      .where(inArray(employeePayTerms.employeeId, uniqueEmpIds))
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

    const rawPayments = await tx
      .select()
      .from(wagePayments)
      .where(
        and(
          inArray(wagePayments.employeeId, uniqueEmpIds),
          eq(wagePayments.targetType, "month"),
          eq(wagePayments.targetRef, cleanMonth),
          eq(wagePayments.kind, "advance")
        )
      )

    const reversedPaymentIds = await getReversedPaymentIds(tx)
    const activeAdvances = rawPayments.filter(
      (p) => p.reversesId === null && !reversedPaymentIds.has(p.id)
    )

    const advancesByEmp = new Map<string, bigint>()
    for (const a of activeAdvances) {
      const cur = advancesByEmp.get(a.employeeId) ?? 0n
      advancesByEmp.set(a.employeeId, cur + a.amount)
    }

    const attRows = await tx
      .select({ employeeId: attendance.employeeId, status: attendance.status })
      .from(attendance)
      .where(
        and(
          inArray(attendance.employeeId, uniqueEmpIds),
          gte(attendance.date, from),
          lte(attendance.date, to)
        )
      )

    const attByEmp = new Map<string, typeof attRows>()
    for (const a of attRows) {
      let list = attByEmp.get(a.employeeId)
      if (!list) {
        list = []
        attByEmp.set(a.employeeId, list)
      }
      list.push(a)
    }

    const empMap = new Map(empRows.map((e) => [e.id, e]))
    for (const empId of uniqueEmpIds) {
      const emp = empMap.get(empId)
      const terms = termsByEmp.get(empId) ?? []
      const current = termsOn(terms, to)
      const isMonthlyOnLastDay = current?.payType === "monthly"
      const hasAdvances = (advancesByEmp.get(empId) ?? 0n) > 0n
      const hasAttendance = (attByEmp.get(empId)?.length ?? 0) > 0
      const hasPayroll = existingPayrollMonths.some((p) => p.employeeId === empId)

      if (!emp || (!isMonthlyOnLastDay && !hasAdvances && !hasAttendance && !hasPayroll)) {
        throw new WagesNotMonthlyError()
      }
    }

    const policies = await readPolicies(tx)
    const divisorPolicy = policies["wages.daily_rate_divisor"]
    const divisor = divisorFor(divisorPolicy, cleanMonth)

    const moneyVisible = canViewWagesMoney(ctx)
    const now = new Date()
    const closedResults: PayrollMonthClosedItem[] = []

    for (const r of rows) {
      const cleanEmpId = r.employeeId.trim()
      const terms = termsByEmp.get(cleanEmpId) ?? []
      const termOnLastDay = termsOn(terms, to)
      const salaryCentimes = termOnLastDay?.monthlySalaryCentimes ?? 0n

      let absentHalfDays: number
      if (r.absentHalfDays === null) {
        const empAtt = attByEmp.get(cleanEmpId) ?? []
        const sheetAbsent = absentHalfDaysFrom(empAtt)
        const monthlyTerms = terms
          .filter((t) => t.payType === "monthly")
          .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom))
        const firstMonthlyEffective = monthlyTerms[0]?.effectiveFrom
        const preHire = preHireAbsentHalfDays(firstMonthlyEffective, cleanMonth)
        absentHalfDays = sheetAbsent + preHire
      } else {
        absentHalfDays = r.absentHalfDays
      }

      const gross = monthlySalary(salaryCentimes, absentHalfDays, divisor)
      const advances = advancesByEmp.get(cleanEmpId) ?? 0n
      const net = settlement(gross, advances)

      const [saved] = await tx
        .insert(payrollMonths)
        .values({
          tenantId: ctx.tenantId,
          employeeId: cleanEmpId,
          month: cleanMonth,
          absentHalfDays,
          monthlySalary: salaryCentimes,
          gross,
          advances,
          net,
          status: "closed",
          closedBy: ctx.userId,
          closedAt: now,
        })
        .onConflictDoUpdate({
          target: [payrollMonths.employeeId, payrollMonths.month],
          set: {
            absentHalfDays,
            monthlySalary: salaryCentimes,
            gross,
            advances,
            net,
            status: "closed",
            closedBy: ctx.userId,
            closedAt: now,
          },
        })
        .returning()

      if (!saved) {
        throw new Error("Failed to close payroll month")
      }

      await writeAudit(tx, ctx, {
        action: "payroll_month.close",
        entityType: "payroll_months",
        entityId: saved.id,
        after: auditSnapshot(saved),
      })

      closedResults.push({
        id: saved.id,
        employeeId: saved.employeeId,
        month: saved.month,
        status: saved.status as "closed" | "reopened",
        absentHalfDays: saved.absentHalfDays,
        monthlySalary: moneyVisible ? saved.monthlySalary : null,
        gross: moneyVisible ? saved.gross : null,
        advances: moneyVisible ? saved.advances : null,
        net: moneyVisible ? saved.net : null,
        closedAt: saved.closedAt,
        closedBy: saved.closedBy,
        createdAt: saved.createdAt,
      })
    }

    return closedResults
  })
}

export async function reopenMonth(
  db: Db,
  ctx: TenantContext,
  employeeId: string,
  month: string,
  reason: string
): Promise<PayrollMonthClosedItem> {
  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    if (!reason || typeof reason !== "string" || reason.trim() === "") {
      throw new ValidationError({ reason: "errors.field.required" })
    }
    const cleanReason = reason.trim()
    if (cleanReason.length > 200) {
      throw new ValidationError({ reason: "errors.field.range" })
    }

    if (!UUID_REGEX.test(employeeId.trim())) {
      throw new WagesNotFoundError()
    }
    const cleanEmpId = employeeId.trim()
    const cleanMonth = month.trim()
    if (!MONTH_ISO_REGEX.test(cleanMonth)) {
      throw new ValidationError({ month: "errors.field.date" })
    }

    const [emp] = await tx
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.tenantId, ctx.tenantId), eq(employees.id, cleanEmpId)))
      .for("update")

    if (!emp) {
      throw new WagesNotFoundError()
    }

    const [row] = await tx
      .select()
      .from(payrollMonths)
      .where(
        and(
          eq(payrollMonths.employeeId, cleanEmpId),
          eq(payrollMonths.month, cleanMonth)
        )
      )
      .for("update")

    if (!row) {
      throw new WagesNotFoundError()
    }
    if (row.status !== "closed") {
      throw new WagesMonthNotClosedError()
    }

    const [updated] = await tx
      .update(payrollMonths)
      .set({ status: "reopened" })
      .where(eq(payrollMonths.id, row.id))
      .returning()

    if (!updated) {
      throw new Error("Failed to reopen payroll month")
    }

    await writeAudit(tx, ctx, {
      action: "payroll_month.reopen",
      entityType: "payroll_months",
      entityId: row.id,
      before: auditSnapshot({ status: "closed" }),
      after: auditSnapshot({ status: "reopened", reason: cleanReason }),
    })

    const moneyVisible = canViewWagesMoney(ctx)
    return {
      id: updated.id,
      employeeId: updated.employeeId,
      month: updated.month,
      status: updated.status as "closed" | "reopened",
      absentHalfDays: updated.absentHalfDays,
      monthlySalary: moneyVisible ? updated.monthlySalary : null,
      gross: moneyVisible ? updated.gross : null,
      advances: moneyVisible ? updated.advances : null,
      net: moneyVisible ? updated.net : null,
      closedAt: updated.closedAt,
      closedBy: updated.closedBy,
      createdAt: updated.createdAt,
    }
  })
}
