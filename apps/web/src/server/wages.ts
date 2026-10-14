import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

import { and, eq, inArray, isNotNull } from "drizzle-orm"

import {
  addPayTerms,
  approveLaborEntries,
  cancelContract,
  cancelLaborEntry,
  closeMonth,
  completeContract,
  createContract,
  createEmployee,
  createManualLabor,
  getAttendanceSheet,
  getContract,
  getEmployee,
  getLaborEntry,
  getPieceStatement,
  listContracts,
  listEmployees,
  listLaborEntries,
  listPayments,
  listPieceBalances,
  previewMonth,
  recordPayment,
  reopenMonth,
  reversePayment,
  setAttendance,
  setEmployeeActive,
  updateContract,
  updateEmployee,
  updateLaborEntry,
  wagePayments,
  wageRules,
  PermissionDeniedError,
  type AttendanceSheet,
  type AttendanceSheetItem,
  type ContractDetail,
  type EmployeeDetail,
  type EmployeeListItem,
  type EmployeeMonthSummary,
  type EmployeePaymentSummary,
  type LaborEntryDetail,
  type PayTermRow,
  type PayrollMonthClosedItem,
  type PayrollMonthPreviewItem,
  type PieceStatement,
  type WagePaymentDetail,
} from "@workspace/db"
import {
  ATTENDANCE_STATUSES,
  CONTRACT_STATUSES,
  LABOR_STATUSES,
  PAY_TYPES,
  PAYMENT_KINDS,
  PAYMENT_METHODS,
  contractSettlement,
  type ContractStatus,
  type LaborStatus,
  type PayPeriodPolicy,
  type PayType,
  type PaymentKind,
  type PaymentMethod,
  type PaymentTarget,
} from "@workspace/domain"

import { action, type ActionResult } from "./action"
import { tenantFn } from "./tenant"

export type { ActionResult }

// -----------------------------------------------------------------------------
// DTOs
// -----------------------------------------------------------------------------

export type EmployeeListItemDto = {
  id: string
  name: string
  phone: string | null
  notes: string | null
  active: boolean
  payType: PayType | null
  monthlySalary: string | null
  effectiveFrom: string | null
  createdAt: string
  balance: string | null
}

export type PayTermRowDto = {
  id: string
  employeeId: string
  payType: PayType
  monthlySalary: string | null
  effectiveFrom: string
  createdAt: string
}

export type EmployeeMonthSummaryDto = {
  month: string
  status: "closed" | "reopened" | "open"
  absentHalfDays: number
  monthlySalary: string | null
  gross: string | null
  advances: string | null
  net: string | null
  paid: string | null
  remaining: string | null
}

export type EmployeePaymentSummaryDto = {
  id: string
  employeeId: string
  payDate: string
  kind: PaymentKind
  amount: string | null
  method: PaymentMethod
  targetType: PaymentTarget
  targetRef: string | null
  note: string | null
  reversesId: string | null
  isReversed: boolean
  createdAt: string
}

export type EmployeeDetailDto = {
  id: string
  name: string
  phone: string | null
  notes: string | null
  active: boolean
  createdAt: string
  createdBy: string | null
  terms: PayTermRowDto[]
  months: EmployeeMonthSummaryDto[]
  payments: EmployeePaymentSummaryDto[]
  balance: string | null
}

export type AttendanceSheetItemDto = AttendanceSheetItem

export type AttendanceSheetDto = AttendanceSheet

export type PayrollMonthPreviewItemDto = {
  employeeId: string
  employeeName: string
  month: string
  status: "closed" | "reopened" | "open"
  absentHalfDays: number
  monthlySalary: string | null
  gross: string | null
  advances: string | null
  net: string | null
  paid: string | null
  remaining: string | null
  closedAt: string | null
  closedBy: string | null
}

export type PayrollMonthClosedItemDto = {
  id: string
  employeeId: string
  month: string
  status: "closed" | "reopened"
  absentHalfDays: number
  monthlySalary: string | null
  gross: string | null
  advances: string | null
  net: string | null
  closedAt: string | null
  closedBy: string | null
  createdAt: string
}

export type WagePaymentDetailDto = {
  id: string
  employeeId: string
  employeeName: string
  payDate: string
  kind: PaymentKind
  amount: string | null
  method: PaymentMethod
  targetType: PaymentTarget
  targetRef: string | null
  note: string | null
  reversesId: string | null
  isReversed: boolean
  isReversal: boolean
  createdAt: string
  createdBy: string | null
}

export type ContractPaymentItemDto = {
  id: string
  payDate: string
  kind: "advance" | "payment"
  amount: string | null
  method: string
  note: string | null
  createdAt: string
}

export type ContractDetailDto = {
  id: string
  employeeId: string
  employeeName: string
  description: string
  agreedAmount: string | null
  startDate: string
  deadline: string
  runId: string | null
  batchId: string | null
  status: ContractStatus
  overdue: boolean
  completedAt: string | null
  settledAt: string | null
  cancelledAt: string | null
  cancelReason: string | null
  notes: string | null
  advances: string | null
  payments: string | null
  net: string | null
  paid: string | null
  remaining: string | null
  paymentList: ContractPaymentItemDto[]
  createdAt: string
  createdBy: string | null
}

export type ContractListItemDto = {
  id: string
  employeeId: string
  employeeName: string
  description: string
  agreedAmount: string | null
  startDate: string
  deadline: string
  runId: string | null
  batchId: string | null
  status: ContractStatus
  overdue: boolean
  completedAt: string | null
  settledAt: string | null
  cancelledAt: string | null
  createdAt: string
  advances: string | null
  paid: string | null
  remaining: string | null
  net: string | null
}

export type LaborEntryDetailDto = {
  id: string
  employeeId: string
  employeeName: string
  workDate: string
  task: string
  sourceType: string
  sourceId: string | null
  qtyProduced: string
  qtyAccepted: string | null
  basis: string | null
  rate: string | null
  payOn: string | null
  dailyTarget: string | null
  minDaily: string | null
  amount: string | null
  bonus: string | null
  paid: boolean
  status: LaborStatus
  approvedBy: string | null
  approvedAt: string | null
  cancelReason: string | null
  notes: string | null
  createdAt: string
  createdBy: string | null
}

export type PieceStatementDayEntryDto = {
  id: string
  task: string
  sourceType: string
  qtyProduced: string
  qtyAccepted: string | null
  rate: string | null
  amount: string | null
  bonus: string | null
}

export type PieceStatementDayDto = {
  workDate: string
  earned: string | null
  topUp: string | null
  entries: PieceStatementDayEntryDto[]
}

export type PieceStatementPaymentDto = {
  id: string
  payDate: string
  kind: "advance" | "payment"
  amount: string | null
  method: string
  note: string | null
}

export type PieceStatementDto = {
  employeeId: string
  employeeName: string
  period: {
    from: string
    to: string
    policy: PayPeriodPolicy
  }
  carriedBalance: string | null
  earnings: string | null
  topUps: string | null
  advances: string | null
  payments: string | null
  balance: string | null
  days: PieceStatementDayDto[]
  advancesList: PieceStatementPaymentDto[]
  paymentsList: PieceStatementPaymentDto[]
}

export type PieceBalanceItemDto = {
  employeeId: string
  employeeName: string
  active: boolean
  balance: string | null
}

export type WageRuleDto = {
  id: string
  task: string
  basis: string
  rate: string | null
  payOn: string
  dailyTarget: string | null
  minDaily: string | null
  bonusRule: string | null
  active: boolean
}

const toBigIntStr = (val: bigint | null | undefined): string | null =>
  val !== null && val !== undefined ? val.toString() : null

const toCentimesStr = (val: string | bigint | null | undefined): string | null => {
  if (val === null || val === undefined) return null
  return typeof val === "bigint" ? val.toString() : String(val)
}

const toDateStr = (val: Date | null | undefined): string | null =>
  val ? val.toISOString() : null

function mapEmployeeListItem(
  item: EmployeeListItem & { balance?: string | bigint | null }
): EmployeeListItemDto {
  return {
    ...item,
    monthlySalary: toBigIntStr(item.monthlySalary),
    createdAt: item.createdAt.toISOString(),
    balance: toCentimesStr(item.balance),
  }
}

function mapPayTermRow(term: PayTermRow): PayTermRowDto {
  return {
    ...term,
    monthlySalary: toBigIntStr(term.monthlySalary),
    createdAt: term.createdAt.toISOString(),
  }
}

function mapMonthSummary(month: EmployeeMonthSummary): EmployeeMonthSummaryDto {
  return {
    ...month,
    monthlySalary: toBigIntStr(month.monthlySalary),
    gross: toBigIntStr(month.gross),
    advances: toBigIntStr(month.advances),
    net: toBigIntStr(month.net),
    paid: toBigIntStr(month.paid),
    remaining: toBigIntStr(month.remaining),
  }
}

function mapPaymentSummary(p: EmployeePaymentSummary): EmployeePaymentSummaryDto {
  return {
    ...p,
    amount: toBigIntStr(p.amount),
    createdAt: p.createdAt.toISOString(),
  }
}

function mapEmployeeDetail(detail: EmployeeDetail): EmployeeDetailDto {
  return {
    ...detail,
    createdAt: detail.createdAt.toISOString(),
    terms: detail.terms.map(mapPayTermRow),
    months: detail.months.map(mapMonthSummary),
    payments: detail.payments.map(mapPaymentSummary),
    balance: toBigIntStr(detail.balance),
  }
}

function mapPayrollPreviewItem(item: PayrollMonthPreviewItem): PayrollMonthPreviewItemDto {
  return {
    ...item,
    monthlySalary: toBigIntStr(item.monthlySalary),
    gross: toBigIntStr(item.gross),
    advances: toBigIntStr(item.advances),
    net: toBigIntStr(item.net),
    paid: toBigIntStr(item.paid),
    remaining: toBigIntStr(item.remaining),
    closedAt: toDateStr(item.closedAt),
  }
}

function mapPayrollClosedItem(item: PayrollMonthClosedItem): PayrollMonthClosedItemDto {
  return {
    ...item,
    monthlySalary: toBigIntStr(item.monthlySalary),
    gross: toBigIntStr(item.gross),
    advances: toBigIntStr(item.advances),
    net: toBigIntStr(item.net),
    closedAt: toDateStr(item.closedAt),
    createdAt: item.createdAt.toISOString(),
  }
}

function mapWagePaymentDetail(p: WagePaymentDetail): WagePaymentDetailDto {
  return {
    ...p,
    amount: toBigIntStr(p.amount),
    createdAt: p.createdAt.toISOString(),
  }
}

function mapContractDetail(c: ContractDetail): ContractDetailDto {
  return {
    ...c,
    agreedAmount: toBigIntStr(c.agreedAmount),
    completedAt: toDateStr(c.completedAt),
    settledAt: toDateStr(c.settledAt),
    cancelledAt: toDateStr(c.cancelledAt),
    advances: toBigIntStr(c.advances),
    payments: toBigIntStr(c.payments),
    net: toBigIntStr(c.net),
    paid: toBigIntStr(c.paid),
    remaining: toBigIntStr(c.remaining),
    paymentList: c.paymentList.map((p) => ({
      ...p,
      amount: toBigIntStr(p.amount),
      createdAt: p.createdAt.toISOString(),
    })),
    createdAt: c.createdAt.toISOString(),
  }
}

function mapLaborEntryDetail(e: LaborEntryDetail): LaborEntryDetailDto {
  return {
    ...e,
    rate: toBigIntStr(e.rate),
    minDaily: toBigIntStr(e.minDaily),
    amount: toBigIntStr(e.amount),
    bonus: toBigIntStr(e.bonus),
    approvedAt: toDateStr(e.approvedAt),
    createdAt: e.createdAt.toISOString(),
  }
}

function mapPieceStatement(s: PieceStatement): PieceStatementDto {
  return {
    ...s,
    carriedBalance: toBigIntStr(s.carriedBalance),
    earnings: toBigIntStr(s.earnings),
    topUps: toBigIntStr(s.topUps),
    advances: toBigIntStr(s.advances),
    payments: toBigIntStr(s.payments),
    balance: toBigIntStr(s.balance),
    days: s.days.map((d) => ({
      workDate: d.workDate,
      earned: toBigIntStr(d.earned),
      topUp: toBigIntStr(d.topUp),
      entries: d.entries.map((ent) => ({
        ...ent,
        rate: toBigIntStr(ent.rate),
        amount: toBigIntStr(ent.amount),
        bonus: toBigIntStr(ent.bonus),
      })),
    })),
    advancesList: s.advancesList.map((p) => ({
      ...p,
      amount: toBigIntStr(p.amount),
    })),
    paymentsList: s.paymentsList.map((p) => ({
      ...p,
      amount: toBigIntStr(p.amount),
    })),
  }
}

// -----------------------------------------------------------------------------
// Employees
// -----------------------------------------------------------------------------

const getEmployeesInput = z
  .object({
    active: z.boolean().optional(),
    payType: z.enum(PAY_TYPES).optional(),
    onDate: z.string().optional(),
  })
  .optional()

export const getEmployees = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getEmployeesInput.parse(input))
  .handler(async ({ context, data }): Promise<{ rows: EmployeeListItemDto[] }> => {
    try {
      const rows = await listEmployees(context.appDb, context.tenant, data)
      return { rows: rows.map(mapEmployeeListItem) }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getEmployeeDetailInput = z.object({
  id: z.string(),
})

export const getEmployeeDetail = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getEmployeeDetailInput.parse(input))
  .handler(async ({ context, data }): Promise<{ detail: EmployeeDetailDto }> => {
    try {
      const detail = await getEmployee(context.appDb, context.tenant, data.id)
      return { detail: mapEmployeeDetail(detail) }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const createEmployeeInput = z.object({
  input: z.unknown(),
})

export const createEmployeeFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => createEmployeeInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<EmployeeDetailDto>> =>
      action(async () => {
        const detail = await createEmployee(context.appDb, context.tenant, data.input)
        return mapEmployeeDetail(detail)
      })
  )

const updateEmployeeInput = z.object({
  id: z.string(),
  input: z.unknown(),
})

export const updateEmployeeFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => updateEmployeeInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<EmployeeDetailDto>> =>
      action(async () => {
        const detail = await updateEmployee(context.appDb, context.tenant, data.id, data.input)
        return mapEmployeeDetail(detail)
      })
  )

const setEmployeeActiveInput = z.object({
  id: z.string(),
  active: z.boolean(),
})

export const setEmployeeActiveFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => setEmployeeActiveInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<EmployeeDetailDto>> =>
      action(async () => {
        const detail = await setEmployeeActive(context.appDb, context.tenant, data.id, data.active)
        return mapEmployeeDetail(detail)
      })
  )

const addPayTermsInput = z.object({
  employeeId: z.string(),
  terms: z.unknown(),
})

export const addPayTermsFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => addPayTermsInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<PayTermRowDto>> =>
      action(async () => {
        const row = await addPayTerms(context.appDb, context.tenant, data.employeeId, data.terms)
        return mapPayTermRow(row)
      })
  )

// -----------------------------------------------------------------------------
// Attendance
// -----------------------------------------------------------------------------

const getAttendanceSheetInput = z.object({
  date: z.string(),
})

export const getAttendanceSheetFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getAttendanceSheetInput.parse(input))
  .handler(async ({ context, data }): Promise<{ sheet: AttendanceSheetDto }> => {
    try {
      const sheet = await getAttendanceSheet(context.appDb, context.tenant, data.date)
      return { sheet }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const setAttendanceInput = z.object({
  date: z.string(),
  rows: z.array(
    z.object({
      employeeId: z.string(),
      status: z.enum(ATTENDANCE_STATUSES),
    })
  ),
})

export const setAttendanceFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => setAttendanceInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<AttendanceSheetDto>> =>
      action(async () => {
        return await setAttendance(context.appDb, context.tenant, data.date, data.rows)
      })
  )

// -----------------------------------------------------------------------------
// Payroll (Month Closing)
// -----------------------------------------------------------------------------

const getPayrollPreviewInput = z.object({
  month: z.string(),
})

export const getPayrollPreview = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getPayrollPreviewInput.parse(input))
  .handler(async ({ context, data }): Promise<{ rows: PayrollMonthPreviewItemDto[] }> => {
    try {
      const rows = await previewMonth(context.appDb, context.tenant, data.month)
      return { rows: rows.map(mapPayrollPreviewItem) }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const closeMonthInput = z.object({
  month: z.string(),
  rows: z.array(
    z.object({
      employeeId: z.string(),
      absentHalfDays: z.number().nullable(),
    })
  ),
})

export const closeMonthFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => closeMonthInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<PayrollMonthClosedItemDto[]>> =>
      action(async () => {
        const results = await closeMonth(context.appDb, context.tenant, data.month, data.rows)
        return results.map(mapPayrollClosedItem)
      })
  )

const reopenMonthInput = z.object({
  employeeId: z.string(),
  month: z.string(),
  reason: z.string(),
})

export const reopenMonthFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => reopenMonthInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<PayrollMonthClosedItemDto>> =>
      action(async () => {
        const item = await reopenMonth(context.appDb, context.tenant, data.employeeId, data.month, data.reason)
        return mapPayrollClosedItem(item)
      })
  )

// -----------------------------------------------------------------------------
// Wage Payments & Advances
// -----------------------------------------------------------------------------

const getWagePaymentsInput = z
  .object({
    employeeId: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    kind: z.enum(PAYMENT_KINDS).optional(),
  })
  .optional()

export const getWagePayments = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getWagePaymentsInput.parse(input))
  .handler(async ({ context, data }): Promise<{ rows: WagePaymentDetailDto[] }> => {
    try {
      const rows = await listPayments(context.appDb, context.tenant, data)
      return { rows: rows.map(mapWagePaymentDetail) }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const recordPaymentInput = z.object({
  input: z
    .object({
      requestId: z.string().optional(),
      employeeId: z.string().optional(),
      payDate: z.string().optional(),
      kind: z.enum(PAYMENT_KINDS).optional(),
      method: z.enum(PAYMENT_METHODS).optional(),
      amountDzd: z.string().optional(),
      amount: z.union([z.number(), z.string(), z.bigint()]).optional(),
      targetType: z.string().optional(),
      targetRef: z.string().nullable().optional(),
      note: z.string().nullable().optional(),
    })
    .passthrough(),
})

export const recordPaymentFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => recordPaymentInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<WagePaymentDetailDto>> =>
      action(async () => {
        const payment = await recordPayment(context.appDb, context.tenant, data.input)
        return mapWagePaymentDetail(payment)
      })
  )

const reversePaymentInput = z.object({
  id: z.string(),
  reason: z.string(),
})

export const reversePaymentFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => reversePaymentInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<WagePaymentDetailDto>> =>
      action(async () => {
        const reversal = await reversePayment(context.appDb, context.tenant, data.id, data.reason)
        return mapWagePaymentDetail(reversal)
      })
  )

// -----------------------------------------------------------------------------
// Wage Contracts
// -----------------------------------------------------------------------------

const getContractsInput = z
  .object({
    employeeId: z.string().optional(),
    status: z.enum(CONTRACT_STATUSES).optional(),
    overdue: z.boolean().optional(),
  })
  .optional()

export const getContracts = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getContractsInput.parse(input))
  .handler(async ({ context, data }): Promise<{ rows: ContractListItemDto[] }> => {
    try {
      const rows = await listContracts(context.appDb, context.tenant, data)
      if (rows.length === 0) return { rows: [] }

      const contractIds = rows.map((r) => r.id)
      const reversedRows = await context.appDb
        .select({ reversesId: wagePayments.reversesId })
        .from(wagePayments)
        .where(
          and(
            eq(wagePayments.tenantId, context.tenant.tenantId),
            isNotNull(wagePayments.reversesId)
          )
        )
      const reversedIds = new Set(
        reversedRows.map((r) => r.reversesId).filter((id): id is string => id !== null)
      )

      const paymentRows = await context.appDb
        .select({
          id: wagePayments.id,
          targetRef: wagePayments.targetRef,
          kind: wagePayments.kind,
          amount: wagePayments.amount,
        })
        .from(wagePayments)
        .where(
          and(
            eq(wagePayments.tenantId, context.tenant.tenantId),
            eq(wagePayments.targetType, "contract"),
            inArray(wagePayments.targetRef, contractIds)
          )
        )

      const nonReversed = paymentRows.filter((p) => !reversedIds.has(p.id))
      const paymentsByContract = new Map<string, typeof nonReversed>()
      for (const p of nonReversed) {
        if (!p.targetRef) continue
        const list = paymentsByContract.get(p.targetRef) ?? []
        list.push(p)
        paymentsByContract.set(p.targetRef, list)
      }

      return {
        rows: rows.map((r) => {
          const cPayments = paymentsByContract.get(r.id) ?? []
          let advancesSum = 0n
          let paidSum = 0n
          for (const p of cPayments) {
            if (p.kind === "advance") advancesSum += p.amount
            else if (p.kind === "payment") paidSum += p.amount
          }

          let netStr: string | null = null
          let remainingStr: string | null = null
          let advancesStr: string | null = null
          let paidStr: string | null = null

          if (r.agreedAmount !== null) {
            const { net, remaining } = contractSettlement(
              r.agreedAmount,
              advancesSum,
              paidSum
            )
            netStr = net.toString()
            remainingStr = remaining.toString()
            advancesStr = advancesSum.toString()
            paidStr = paidSum.toString()
          }

          return {
            id: r.id,
            employeeId: r.employeeId,
            employeeName: r.employeeName,
            description: r.description,
            agreedAmount: toBigIntStr(r.agreedAmount),
            startDate: r.startDate,
            deadline: r.deadline,
            runId: r.runId,
            batchId: r.batchId,
            status: r.status,
            overdue: r.overdue,
            completedAt: toDateStr(r.completedAt),
            settledAt: toDateStr(r.settledAt),
            cancelledAt: toDateStr(r.cancelledAt),
            createdAt: r.createdAt.toISOString(),
            advances: advancesStr,
            paid: paidStr,
            remaining: remainingStr,
            net: netStr,
          }
        }),
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getContractInput = z.object({
  id: z.string(),
})

export const getContractFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getContractInput.parse(input))
  .handler(async ({ context, data }): Promise<{ detail: ContractDetailDto }> => {
    try {
      const detail = await getContract(context.appDb, context.tenant, data.id)
      return { detail: mapContractDetail(detail) }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const createContractInput = z.object({
  input: z.unknown(),
})

export const createContractFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => createContractInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<ContractDetailDto>> =>
      action(async () => {
        const detail = await createContract(context.appDb, context.tenant, data.input)
        return mapContractDetail(detail)
      })
  )

const updateContractInput = z.object({
  id: z.string(),
  input: z.unknown(),
})

export const updateContractFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => updateContractInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<ContractDetailDto>> =>
      action(async () => {
        const detail = await updateContract(context.appDb, context.tenant, data.id, data.input)
        return mapContractDetail(detail)
      })
  )

const completeContractInput = z.object({
  id: z.string(),
})

export const completeContractFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => completeContractInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<ContractDetailDto>> =>
      action(async () => {
        const detail = await completeContract(context.appDb, context.tenant, data.id)
        return mapContractDetail(detail)
      })
  )

const cancelContractInput = z.object({
  id: z.string(),
  reason: z.string(),
})

export const cancelContractFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => cancelContractInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<ContractDetailDto>> =>
      action(async () => {
        const detail = await cancelContract(context.appDb, context.tenant, data.id, data.reason)
        return mapContractDetail(detail)
      })
  )

// -----------------------------------------------------------------------------
// Labor Entries
// -----------------------------------------------------------------------------

const getLaborEntriesInput = z
  .object({
    employeeId: z.string().optional(),
    workDate: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    task: z.string().optional(),
    sourceType: z.string().optional(),
    sourceId: z.string().optional(),
    status: z.enum(LABOR_STATUSES).optional(),
  })
  .optional()

export const getLaborEntries = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getLaborEntriesInput.parse(input))
  .handler(async ({ context, data }): Promise<{ rows: LaborEntryDetailDto[] }> => {
    try {
      const rows = await listLaborEntries(context.appDb, context.tenant, data)
      return { rows: rows.map(mapLaborEntryDetail) }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getLaborEntryInput = z.object({
  id: z.string(),
})

export const getLaborEntryFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getLaborEntryInput.parse(input))
  .handler(async ({ context, data }): Promise<{ detail: LaborEntryDetailDto }> => {
    try {
      const detail = await getLaborEntry(context.appDb, context.tenant, data.id)
      return { detail: mapLaborEntryDetail(detail) }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const createManualLaborInput = z.object({
  input: z.unknown(),
})

export const createManualLaborFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => createManualLaborInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<LaborEntryDetailDto[]>> =>
      action(async () => {
        const entries = await createManualLabor(context.appDb, context.tenant, data.input)
        return entries.map(mapLaborEntryDetail)
      })
  )

const updateLaborEntryInput = z.object({
  id: z.string(),
  input: z
    .object({
      qtyProduced: z.unknown().optional(),
      qtyAccepted: z.unknown().optional(),
      bonus: z.unknown().optional(),
      bonusDzd: z.unknown().optional(),
      notes: z.unknown().optional(),
    })
    .passthrough(),
})

export const updateLaborEntryFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => updateLaborEntryInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<LaborEntryDetailDto>> =>
      action(async () => {
        const detail = await updateLaborEntry(context.appDb, context.tenant, data.id, data.input)
        return mapLaborEntryDetail(detail)
      })
  )

const approveLaborEntriesInput = z.object({
  ids: z.array(z.string()),
})

export const approveLaborEntriesFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => approveLaborEntriesInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<LaborEntryDetailDto[]>> =>
      action(async () => {
        const entries = await approveLaborEntries(context.appDb, context.tenant, data.ids)
        return entries.map(mapLaborEntryDetail)
      })
  )

const cancelLaborEntryInput = z.object({
  id: z.string(),
  reason: z.string(),
})

export const cancelLaborEntryFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => cancelLaborEntryInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<LaborEntryDetailDto>> =>
      action(async () => {
        const detail = await cancelLaborEntry(context.appDb, context.tenant, data.id, data.reason)
        return mapLaborEntryDetail(detail)
      })
  )

// -----------------------------------------------------------------------------
// Piece-Rate Statements & Balances
// -----------------------------------------------------------------------------

const getPieceStatementInput = z.object({
  employeeId: z.string(),
  date: z.string(),
})

export const getPieceStatementFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getPieceStatementInput.parse(input))
  .handler(async ({ context, data }): Promise<{ statement: PieceStatementDto }> => {
    try {
      const statement = await getPieceStatement(
        context.appDb,
        context.tenant,
        data.employeeId,
        data.date
      )
      return { statement: mapPieceStatement(statement) }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

export const getPieceBalances = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .handler(async ({ context }): Promise<{ rows: PieceBalanceItemDto[] }> => {
    try {
      const balances = await listPieceBalances(context.appDb, context.tenant)
      return {
        rows: balances.map((b) => ({
          employeeId: b.employeeId,
          employeeName: b.employeeName,
          active: b.active,
          balance: toBigIntStr(b.balance),
        })),
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

export const getActiveWageRules = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .handler(async ({ context }): Promise<{ rules: WageRuleDto[] }> => {
    try {
      if (!context.tenant.permissions.includes("wages.view")) {
        return { rules: [] }
      }
      const rules = await context.appDb
        .select()
        .from(wageRules)
        .where(
          and(
            eq(wageRules.tenantId, context.tenant.tenantId),
            eq(wageRules.active, true)
          )
        )
      return {
        rules: rules.map((r) => ({
          id: r.id,
          task: r.task,
          basis: r.basis,
          rate: toBigIntStr(r.rate),
          payOn: r.payOn,
          dailyTarget: r.dailyTarget !== null ? String(r.dailyTarget) : null,
          minDaily: toBigIntStr(r.minDaily),
          bonusRule: r.bonusRule,
          active: r.active,
        })),
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        return { rules: [] }
      }
      throw error
    }
  })

