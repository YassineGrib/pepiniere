import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"

import {
  addPayTerms,
  closeMonth,
  createEmployee,
  getAttendanceSheet,
  getEmployee,
  listEmployees,
  listPayments,
  previewMonth,
  recordPayment,
  reopenMonth,
  reversePayment,
  setAttendance,
  setEmployeeActive,
  updateEmployee,
  PermissionDeniedError,
  type AttendanceSheet,
  type AttendanceSheetItem,
  type EmployeeDetail,
  type EmployeeListItem,
  type EmployeeMonthSummary,
  type EmployeePaymentSummary,
  type PayTermRow,
  type PayrollMonthClosedItem,
  type PayrollMonthPreviewItem,
  type WagePaymentDetail,
} from "@workspace/db"
import {
  ATTENDANCE_STATUSES,
  PAY_TYPES,
  PAYMENT_KINDS,
  PAYMENT_METHODS,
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
