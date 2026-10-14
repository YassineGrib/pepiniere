import {
  isValidIsoDate,
  termsOn,
  type AttendanceStatus,
  ValidationError,
  ATTENDANCE_STATUSES,
} from "@workspace/domain"
import { and, asc, eq, inArray, sql } from "drizzle-orm"

import { writeAudit } from "../audit.ts"
import type { Db, Tx } from "../client.ts"
import { attendance, employeePayTerms, employees, payrollMonths } from "../schema.ts"
import { auditSnapshot } from "../settings/audit-snapshot.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import {
  DATE_ISO_REGEX,
  UUID_REGEX,
  WagesMonthClosedError,
  WagesNotFoundError,
  WagesNotMonthlyError,
  checkWagesReadPermission,
  toTerms,
} from "./shared.ts"

export type AttendanceSheetItem = {
  employeeId: string
  employeeName: string
  status: AttendanceStatus
  monthClosed: boolean
}

export type AttendanceSheet = {
  date: string
  month: string
  monthClosed: boolean
  rows: AttendanceSheetItem[]
}

function isValidAttendanceStatus(status: unknown): status is AttendanceStatus {
  return typeof status === "string" && (ATTENDANCE_STATUSES as readonly string[]).includes(status)
}

async function getAttendanceSheetInternal(
  tx: Tx,
  _ctx: TenantContext,
  date: string
): Promise<AttendanceSheet> {
  const month = date.slice(0, 7)

  const allEmps = await tx
    .select()
    .from(employees)
    .orderBy(asc(sql`lower(${employees.name})`))

  if (allEmps.length === 0) {
    return {
      date,
      month,
      monthClosed: false,
      rows: [],
    }
  }

  const empIds = allEmps.map((e) => e.id)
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

  const attRows = await tx
    .select()
    .from(attendance)
    .where(eq(attendance.date, date))

  const attMap = new Map<string, AttendanceStatus>()
  for (const a of attRows) {
    attMap.set(a.employeeId, a.status as AttendanceStatus)
  }

  const monthlyWorkers = allEmps.filter((emp) => {
    const terms = termsByEmp.get(emp.id) ?? []
    const current = termsOn(terms, date)
    const hasAttOnDate = attMap.has(emp.id)
    if (hasAttOnDate) return true
    return emp.active && current?.payType === "monthly"
  })

  if (monthlyWorkers.length === 0) {
    return {
      date,
      month,
      monthClosed: false,
      rows: [],
    }
  }

  const monthlyEmpIds = monthlyWorkers.map((w) => w.id)

  const closedRows = await tx
    .select({ employeeId: payrollMonths.employeeId, status: payrollMonths.status })
    .from(payrollMonths)
    .where(
      and(
        inArray(payrollMonths.employeeId, monthlyEmpIds),
        eq(payrollMonths.month, month)
      )
    )

  const closedMap = new Map<string, boolean>()
  for (const c of closedRows) {
    if (c.status === "closed") {
      closedMap.set(c.employeeId, true)
    }
  }

  const rows: AttendanceSheetItem[] = monthlyWorkers.map((w) => {
    const isClosed = closedMap.get(w.id) ?? false
    const status = attMap.get(w.id) ?? "present"
    return {
      employeeId: w.id,
      employeeName: w.name,
      status,
      monthClosed: isClosed,
    }
  })

  const sheetMonthClosed = rows.length > 0 && rows.every((r) => r.monthClosed)

  return {
    date,
    month,
    monthClosed: sheetMonthClosed,
    rows,
  }
}

export async function getAttendanceSheet(
  db: Db,
  ctx: TenantContext,
  date: string
): Promise<AttendanceSheet> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkWagesReadPermission(ctx)
    const cleanDate = date.trim()
    if (!DATE_ISO_REGEX.test(cleanDate) || !isValidIsoDate(cleanDate)) {
      throw new ValidationError({ date: "errors.field.date" })
    }
    return getAttendanceSheetInternal(tx, ctx, cleanDate)
  })
}

export async function setAttendance(
  db: Db,
  ctx: TenantContext,
  date: string,
  rows: ReadonlyArray<{ employeeId: string; status: AttendanceStatus | unknown }>
): Promise<AttendanceSheet> {
  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    const cleanDate = date.trim()
    if (!DATE_ISO_REGEX.test(cleanDate) || !isValidIsoDate(cleanDate)) {
      throw new ValidationError({ date: "errors.field.date" })
    }
    const month = cleanDate.slice(0, 7)

    if (rows.length === 0) {
      return getAttendanceSheetInternal(tx, ctx, cleanDate)
    }

    for (const [idx, r] of rows.entries()) {
      if (!r.employeeId || typeof r.employeeId !== "string" || !UUID_REGEX.test(r.employeeId.trim())) {
        throw new ValidationError({ [`rows.${idx}.employeeId`]: "errors.field.reference" })
      }
      if (!isValidAttendanceStatus(r.status)) {
        throw new ValidationError({ [`rows.${idx}.status`]: "errors.field.choice" })
      }
    }

    const uniqueEmpIds = Array.from(new Set(rows.map((r) => r.employeeId.trim())))

    const empRows = await tx
      .select()
      .from(employees)
      .where(inArray(employees.id, uniqueEmpIds))
      .for("update")

    if (empRows.length !== uniqueEmpIds.length) {
      throw new WagesNotFoundError()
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

    for (const emp of empRows) {
      const terms = termsByEmp.get(emp.id) ?? []
      const current = termsOn(terms, cleanDate)
      if (!current || current.payType !== "monthly") {
        throw new WagesNotMonthlyError()
      }
    }

    const closedRows = await tx
      .select({ id: payrollMonths.id })
      .from(payrollMonths)
      .where(
        and(
          inArray(payrollMonths.employeeId, uniqueEmpIds),
          eq(payrollMonths.month, month),
          eq(payrollMonths.status, "closed")
        )
      )

    if (closedRows.length > 0) {
      throw new WagesMonthClosedError()
    }

    for (const row of rows) {
      const cleanEmpId = row.employeeId.trim()
      await tx
        .insert(attendance)
        .values({
          tenantId: ctx.tenantId,
          employeeId: cleanEmpId,
          date: cleanDate,
          status: row.status as AttendanceStatus,
          createdBy: ctx.userId,
        })
        .onConflictDoUpdate({
          target: [attendance.employeeId, attendance.date],
          set: { status: row.status as AttendanceStatus },
        })
    }

    await writeAudit(tx, ctx, {
      action: "attendance.set",
      entityType: "attendance",
      entityId: cleanDate,
      after: auditSnapshot({ date: cleanDate, count: rows.length }),
    })

    return getAttendanceSheetInternal(tx, ctx, cleanDate)
  })
}
