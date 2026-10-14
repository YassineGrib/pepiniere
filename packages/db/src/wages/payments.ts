import {
  monthBounds,
  normalizePayment,
  termsOn,
  ValidationError,
  type PaymentKind,
  type PaymentMethod,
  type PaymentTarget,
} from "@workspace/domain"
import { and, asc, desc, eq, gte, isNotNull, lte } from "drizzle-orm"

import { writeAudit } from "../audit.ts"
import type { Db, Tx } from "../client.ts"
import { employeePayTerms, employees, payrollMonths, wagePayments } from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import {
  UUID_REGEX,
  WagesAlreadyReversedError,
  WagesInactiveEmployeeError,
  WagesMonthClosedError,
  WagesMonthNotClosedError,
  WagesNotFoundError,
  WagesNotMonthlyError,
  canViewWagesMoney,
  checkWagesReadPermission,
  toTerms,
} from "./shared.ts"

export type ListPaymentsFilter = {
  employeeId?: string
  from?: string
  to?: string
  kind?: PaymentKind
}

export type WagePaymentDetail = {
  id: string
  employeeId: string
  employeeName: string
  payDate: string
  kind: PaymentKind
  amount: bigint | null
  method: PaymentMethod
  targetType: PaymentTarget
  targetRef: string | null
  note: string | null
  reversesId: string | null
  isReversed: boolean
  isReversal: boolean
  createdAt: Date
  createdBy: string | null
}

async function getPaymentDetail(
  tx: Tx,
  ctx: TenantContext,
  id: string
): Promise<WagePaymentDetail> {
  const [row] = await tx
    .select({
      payment: wagePayments,
      employeeName: employees.name,
    })
    .from(wagePayments)
    .innerJoin(employees, eq(wagePayments.employeeId, employees.id))
    .where(eq(wagePayments.id, id))

  if (!row) {
    throw new WagesNotFoundError()
  }

  const [reversal] = await tx
    .select({ id: wagePayments.id })
    .from(wagePayments)
    .where(eq(wagePayments.reversesId, row.payment.id))
    .limit(1)

  const moneyVisible = canViewWagesMoney(ctx)

  return {
    id: row.payment.id,
    employeeId: row.payment.employeeId,
    employeeName: row.employeeName,
    payDate: row.payment.payDate,
    kind: row.payment.kind as PaymentKind,
    amount: moneyVisible ? row.payment.amount : null,
    method: row.payment.method as PaymentMethod,
    targetType: row.payment.targetType as PaymentTarget,
    targetRef: row.payment.targetRef,
    note: row.payment.note,
    reversesId: row.payment.reversesId,
    isReversed: Boolean(reversal),
    isReversal: row.payment.reversesId !== null,
    createdAt: row.payment.createdAt,
    createdBy: row.payment.createdBy,
  }
}

export async function recordPayment(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<WagePaymentDetail> {
  return runAsTenant(db, ctx, "wages.record", async (tx) => {
    const payment = normalizePayment(input)

    const [emp] = await tx
      .select()
      .from(employees)
      .where(eq(employees.id, payment.employeeId))
      .for("update")

    if (!emp) {
      throw new WagesNotFoundError()
    }

    if (!emp.active) {
      throw new WagesInactiveEmployeeError()
    }

    if (payment.targetType === "month") {
      const month = payment.targetRef ?? ""
      const { to } = monthBounds(month)

      const termRows = await tx
        .select()
        .from(employeePayTerms)
        .where(eq(employeePayTerms.employeeId, emp.id))
        .orderBy(asc(employeePayTerms.effectiveFrom))

      const terms = termsOn(termRows.map(toTerms), to)
      if (!terms || terms.payType !== "monthly") {
        throw new WagesNotMonthlyError()
      }

      const [monthRow] = await tx
        .select()
        .from(payrollMonths)
        .where(
          and(
            eq(payrollMonths.employeeId, emp.id),
            eq(payrollMonths.month, month)
          )
        )

      const isClosed = monthRow?.status === "closed"

      if (payment.kind === "advance") {
        if (isClosed) {
          throw new WagesMonthClosedError()
        }
      } else if (payment.kind === "payment") {
        if (!isClosed) {
          throw new WagesMonthNotClosedError()
        }
      }
    }

    const [inserted] = await tx
      .insert(wagePayments)
      .values({
        tenantId: ctx.tenantId,
        employeeId: payment.employeeId,
        payDate: payment.payDate,
        kind: payment.kind,
        amount: payment.amountCentimes,
        method: payment.method,
        targetType: payment.targetType,
        targetRef: payment.targetRef,
        note: payment.note,
        createdBy: ctx.userId,
      })
      .returning()

    if (!inserted) {
      throw new Error("Failed to insert wage payment")
    }

    await writeAudit(tx, ctx, {
      action: "wage_payment.create",
      entityType: "wage_payments",
      entityId: inserted.id,
      after: auditSnapshot(inserted),
    })

    return getPaymentDetail(tx, ctx, inserted.id)
  })
}

export async function reversePayment(
  db: Db,
  ctx: TenantContext,
  id: string,
  reason: string
): Promise<WagePaymentDetail> {
  try {
    return await runAsTenant(db, ctx, "wages.record", async (tx) => {
      if (!reason || typeof reason !== "string" || reason.trim() === "") {
        throw new ValidationError({ reason: "errors.field.required" })
      }
      const cleanReason = reason.trim()
      if (cleanReason.length > 200) {
        throw new ValidationError({ reason: "errors.field.range" })
      }

      if (!UUID_REGEX.test(id.trim())) {
        throw new WagesNotFoundError()
      }

      const [orig] = await tx
        .select()
        .from(wagePayments)
        .where(eq(wagePayments.id, id.trim()))

      if (!orig) {
        throw new WagesNotFoundError()
      }

      if (orig.reversesId !== null) {
        throw new WagesAlreadyReversedError()
      }

      const [existingReversal] = await tx
        .select({ id: wagePayments.id })
        .from(wagePayments)
        .where(eq(wagePayments.reversesId, orig.id))
        .limit(1)

      if (existingReversal) {
        throw new WagesAlreadyReversedError()
      }

      if (orig.kind === "advance" && orig.targetType === "month" && orig.targetRef) {
        const [monthRow] = await tx
          .select({ status: payrollMonths.status })
          .from(payrollMonths)
          .where(
            and(
              eq(payrollMonths.employeeId, orig.employeeId),
              eq(payrollMonths.month, orig.targetRef)
            )
          )
          .for("update")
        if (monthRow?.status === "closed") {
          throw new WagesMonthClosedError()
        }
      }

      const today = new Date().toISOString().slice(0, 10)
      const [reversalRow] = await tx
        .insert(wagePayments)
        .values({
          tenantId: ctx.tenantId,
          employeeId: orig.employeeId,
          payDate: today,
          kind: orig.kind,
          amount: orig.amount,
          method: orig.method,
          targetType: orig.targetType,
          targetRef: orig.targetRef,
          note: cleanReason,
          reversesId: orig.id,
          createdBy: ctx.userId,
        })
        .returning()

      if (!reversalRow) {
        throw new Error("Failed to insert payment reversal")
      }

      await writeAudit(tx, ctx, {
        action: "wage_payment.reverse",
        entityType: "wage_payments",
        entityId: reversalRow.id,
        after: auditSnapshot(reversalRow),
      })

      return getPaymentDetail(tx, ctx, reversalRow.id)
    })
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new WagesAlreadyReversedError()
    }
    throw err
  }
}

export async function listPayments(
  db: Db,
  ctx: TenantContext,
  filter?: ListPaymentsFilter
): Promise<WagePaymentDetail[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkWagesReadPermission(ctx)
    const moneyVisible = canViewWagesMoney(ctx)

    const conditions = []
    if (filter?.employeeId) {
      conditions.push(eq(wagePayments.employeeId, filter.employeeId))
    }
    if (filter?.from) {
      conditions.push(gte(wagePayments.payDate, filter.from))
    }
    if (filter?.to) {
      conditions.push(lte(wagePayments.payDate, filter.to))
    }
    if (filter?.kind) {
      conditions.push(eq(wagePayments.kind, filter.kind))
    }

    const rows = await tx
      .select({
        payment: wagePayments,
        employeeName: employees.name,
      })
      .from(wagePayments)
      .innerJoin(employees, eq(wagePayments.employeeId, employees.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(wagePayments.payDate), desc(wagePayments.createdAt))

    if (rows.length === 0) {
      return []
    }

    const reversedRows = await tx
      .select({ reversesId: wagePayments.reversesId })
      .from(wagePayments)
      .where(isNotNull(wagePayments.reversesId))

    const reversedIdSet = new Set<string>()
    for (const r of reversedRows) {
      if (r.reversesId) {
        reversedIdSet.add(r.reversesId)
      }
    }

    return rows.map((r) => ({
      id: r.payment.id,
      employeeId: r.payment.employeeId,
      employeeName: r.employeeName,
      payDate: r.payment.payDate,
      kind: r.payment.kind as PaymentKind,
      amount: moneyVisible ? r.payment.amount : null,
      method: r.payment.method as PaymentMethod,
      targetType: r.payment.targetType as PaymentTarget,
      targetRef: r.payment.targetRef,
      note: r.payment.note,
      reversesId: r.payment.reversesId,
      isReversed: reversedIdSet.has(r.payment.id),
      isReversal: r.payment.reversesId !== null,
      createdAt: r.payment.createdAt,
      createdBy: r.payment.createdBy,
    }))
  })
}
