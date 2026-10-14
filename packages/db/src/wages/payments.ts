import {
  contractSettlement,
  isValidIsoDate,
  monthBounds,
  normalizePayment,
  termsOn,
  todayInAlgeria,
  ValidationError,
  type PaymentKind,
  type PaymentMethod,
  type PaymentTarget,
} from "@workspace/domain"
import { and, asc, desc, eq, gte, isNotNull, lte } from "drizzle-orm"

import { writeAudit } from "../audit.ts"
import type { Db, Tx } from "../client.ts"
import {
  employeePayTerms,
  employees,
  payrollMonths,
  wageContracts,
  wagePayments,
} from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { getPieceBalance } from "./piece.ts"
import {
  DATE_ISO_REGEX,
  UUID_REGEX,
  WagesAlreadyReversedError,
  WagesContractClosedError,
  WagesContractNotCompletedError,
  WagesInactiveEmployeeError,
  WagesMonthClosedError,
  WagesMonthNotClosedError,
  WagesNotFoundError,
  WagesNotMonthlyError,
  WagesNotPieceError,
  canViewWagesMoney,
  checkWagesReadPermission,
  getReversedPaymentIds,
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
    requestId: row.payment.requestId,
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
  const payment = normalizePayment(input)

  try {
    return await runAsTenant(db, ctx, "wages.record", async (tx) => {
      const [existingByRequest] = await tx
        .select({ id: wagePayments.id })
        .from(wagePayments)
        .where(
          and(
            eq(wagePayments.tenantId, ctx.tenantId),
            eq(wagePayments.requestId, payment.requestId)
          )
        )
      if (existingByRequest) {
        return getPaymentDetail(tx, ctx, existingByRequest.id)
      }

      const [emp] = await tx
        .select()
        .from(employees)
        .where(eq(employees.id, payment.employeeId))
        .for("update")

      if (!emp) {
        throw new WagesNotFoundError()
      }

      const [lockedExisting] = await tx
        .select({ id: wagePayments.id })
        .from(wagePayments)
        .where(
          and(
            eq(wagePayments.tenantId, ctx.tenantId),
            eq(wagePayments.requestId, payment.requestId)
          )
        )
      if (lockedExisting) {
        return getPaymentDetail(tx, ctx, lockedExisting.id)
      }

      if (!emp.active && payment.kind !== "payment") {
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
          if (!isClosed || !monthRow) {
            throw new WagesMonthNotClosedError()
          }

          const reversedPaymentIds = await getReversedPaymentIds(tx)
          const monthPayments = await tx
            .select({
              id: wagePayments.id,
              amount: wagePayments.amount,
              reversesId: wagePayments.reversesId,
            })
            .from(wagePayments)
            .where(
              and(
                eq(wagePayments.employeeId, emp.id),
                eq(wagePayments.kind, "payment"),
                eq(wagePayments.targetType, "month"),
                eq(wagePayments.targetRef, month)
              )
            )

          const paid = monthPayments
            .filter((p) => p.reversesId === null && !reversedPaymentIds.has(p.id))
            .reduce((sum, p) => sum + p.amount, 0n)

          const remaining = monthRow.net - paid
          if (payment.amountCentimes > remaining) {
            throw new ValidationError(
              { amount: "errors.wages.overpayment" },
              { remaining: Number(remaining) }
            )
          }
        }
      }

      if (payment.targetType === "contract") {
        if (!payment.targetRef || !UUID_REGEX.test(payment.targetRef.trim())) {
          throw new ValidationError({ targetRef: "errors.field.reference" })
        }
        const contractId = payment.targetRef.trim()
        const [contract] = await tx
          .select()
          .from(wageContracts)
          .where(
            and(
              eq(wageContracts.tenantId, ctx.tenantId),
              eq(wageContracts.id, contractId),
              eq(wageContracts.employeeId, emp.id)
            )
          )
          .for("update")

        if (!contract) {
          throw new WagesNotFoundError()
        }

        if (payment.kind === "advance") {
          if (contract.status !== "open" && contract.status !== "completed") {
            throw new WagesContractClosedError()
          }
        } else if (payment.kind === "payment") {
          if (contract.status !== "completed") {
            throw new WagesContractNotCompletedError()
          }

          const reversedPaymentIds = await getReversedPaymentIds(tx)
          const contractPayments = await tx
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
                eq(wagePayments.employeeId, emp.id),
                eq(wagePayments.targetType, "contract"),
                eq(wagePayments.targetRef, contract.id)
              )
            )

          const nonReversed = contractPayments.filter(
            (p) => p.reversesId === null && !reversedPaymentIds.has(p.id)
          )

          let advancesSum = 0n
          let paidSum = 0n
          for (const p of nonReversed) {
            if (p.kind === "advance") advancesSum += p.amount
            else if (p.kind === "payment") paidSum += p.amount
          }

          const { net, remaining } = contractSettlement(
            contract.agreedAmount,
            advancesSum,
            paidSum
          )

          if (payment.amountCentimes > remaining) {
            throw new ValidationError(
              { amount: "errors.wages.overpayment" },
              { remaining: Number(remaining) }
            )
          }

          if (paidSum + payment.amountCentimes >= net) {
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
          }
        }
      }

      if (payment.targetType === "piece") {
        const termRows = await tx
          .select()
          .from(employeePayTerms)
          .where(
            and(
              eq(employeePayTerms.tenantId, ctx.tenantId),
              eq(employeePayTerms.employeeId, emp.id)
            )
          )
          .orderBy(asc(employeePayTerms.effectiveFrom))

        const terms = termsOn(termRows.map(toTerms), payment.payDate)
        if (!terms || terms.payType !== "piece") {
          throw new WagesNotPieceError()
        }

        if (payment.kind === "payment") {
          const balance = await getPieceBalance(db, ctx, emp.id, tx)
          if (payment.amountCentimes > balance) {
            throw new ValidationError(
              { amount: "errors.wages.overpayment" },
              { remaining: Number(balance) }
            )
          }
        }
      }

      const [inserted] = await tx
        .insert(wagePayments)
        .values({
          tenantId: ctx.tenantId,
          employeeId: payment.employeeId,
          requestId: payment.requestId,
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
  } catch (err) {
    if (isUniqueViolation(err)) {
      const existing = await runAsTenant(db, ctx, null, async (tx) => {
        const [row] = await tx
          .select({ id: wagePayments.id })
          .from(wagePayments)
          .where(
            and(
              eq(wagePayments.tenantId, ctx.tenantId),
              eq(wagePayments.requestId, payment.requestId)
            )
          )
        if (row) {
          return getPaymentDetail(tx, ctx, row.id)
        }
        return null
      })
      if (existing) {
        return existing
      }
    }
    throw err
  }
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

      const [emp] = await tx
        .select()
        .from(employees)
        .where(eq(employees.id, orig.employeeId))
        .for("update")

      if (!emp) {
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

      if (orig.targetType === "contract" && orig.targetRef) {
        const [contract] = await tx
          .select()
          .from(wageContracts)
          .where(
            and(
              eq(wageContracts.tenantId, ctx.tenantId),
              eq(wageContracts.id, orig.targetRef)
            )
          )
          .for("update")

        if (contract && orig.kind === "payment" && contract.status === "settled") {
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

      const today = todayInAlgeria()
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

    const fieldErrors: Record<string, string> = {}
    let cleanEmployeeId: string | undefined
    let cleanFrom: string | undefined
    let cleanTo: string | undefined

    if (filter?.employeeId !== undefined) {
      const str = String(filter.employeeId).trim()
      if (!UUID_REGEX.test(str)) {
        fieldErrors.employeeId = "errors.field.reference"
      } else {
        cleanEmployeeId = str
      }
    }
    if (filter?.from !== undefined) {
      const str = String(filter.from).trim()
      if (!DATE_ISO_REGEX.test(str) || !isValidIsoDate(str)) {
        fieldErrors.from = "errors.field.date"
      } else {
        cleanFrom = str
      }
    }
    if (filter?.to !== undefined) {
      const str = String(filter.to).trim()
      if (!DATE_ISO_REGEX.test(str) || !isValidIsoDate(str)) {
        fieldErrors.to = "errors.field.date"
      } else {
        cleanTo = str
      }
    }
    if (Object.keys(fieldErrors).length > 0) {
      throw new ValidationError(fieldErrors)
    }

    const conditions = []
    if (cleanEmployeeId) {
      conditions.push(eq(wagePayments.employeeId, cleanEmployeeId))
    }
    if (cleanFrom) {
      conditions.push(gte(wagePayments.payDate, cleanFrom))
    }
    if (cleanTo) {
      conditions.push(lte(wagePayments.payDate, cleanTo))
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
      requestId: r.payment.requestId,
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
