import { can, ConflictError, NotFoundError, type PayType, type TermsLike } from "@workspace/domain"
import { isNotNull } from "drizzle-orm"

import type { Tx } from "../client.ts"
import { wagePayments } from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const MONTH_ISO_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/
export const DATE_ISO_REGEX = /^\d{4}-\d{2}-\d{2}$/

export class WagesNotFoundError extends NotFoundError {
  constructor() {
    super("errors.wages.notFound")
  }
}

export class WagesNotMonthlyError extends ConflictError {
  constructor() {
    super("errors.wages.notMonthly")
  }
}

export class WagesMonthClosedError extends ConflictError {
  constructor() {
    super("errors.wages.monthClosed")
  }
}

export class WagesMonthNotClosedError extends ConflictError {
  constructor() {
    super("errors.wages.monthNotClosed")
  }
}

export class WagesAlreadyReversedError extends ConflictError {
  constructor() {
    super("errors.wages.alreadyReversed")
  }
}

export class WagesInactiveEmployeeError extends ConflictError {
  constructor() {
    super("errors.wages.inactiveEmployee")
  }
}

export class WagesTermsOverlapError extends ConflictError {
  constructor() {
    super("errors.wages.termsOverlap")
  }
}

export class WagesNotContractError extends ConflictError {
  constructor() {
    super("errors.wages.notContract")
  }
}

export class WagesNotPieceError extends ConflictError {
  constructor() {
    super("errors.wages.notPiece")
  }
}

export class WagesContractNotCompletedError extends ConflictError {
  constructor() {
    super("errors.wages.contractNotCompleted")
  }
}

export class WagesContractClosedError extends ConflictError {
  constructor() {
    super("errors.wages.contractClosed")
  }
}

export class WagesContractHasPaymentsError extends ConflictError {
  constructor() {
    super("errors.wages.contractHasPayments")
  }
}

export class WagesNotDraftError extends ConflictError {
  constructor() {
    super("errors.wages.notDraft")
  }
}

export class WagesNoRuleError extends ConflictError {
  constructor(readonly task: string) {
    super("errors.wages.noRule")
  }
}

export function checkWagesReadPermission(ctx: TenantContext): void {
  if (!can(ctx.permissions, "wages.record") && !can(ctx.permissions, "wages.view")) {
    throw new PermissionDeniedError("wages.view")
  }
}

export function canViewWagesMoney(ctx: TenantContext): boolean {
  return can(ctx.permissions, "wages.view")
}

export async function getReversedPaymentIds(tx: Tx): Promise<Set<string>> {
  const reversedRows = await tx
    .select({ reversesId: wagePayments.reversesId })
    .from(wagePayments)
    .where(isNotNull(wagePayments.reversesId))
  const set = new Set<string>()
  for (const r of reversedRows) {
    if (r.reversesId) {
      set.add(r.reversesId)
    }
  }
  return set
}

export type DomainTerms = TermsLike & {
  id?: string
  employeeId?: string
  monthlySalary: bigint | null
  createdAt?: Date
  createdBy?: string | null
}

export function toTerms(row: {
  id?: string
  employeeId?: string
  payType: string
  monthlySalary: bigint | null
  effectiveFrom: string
  createdAt?: Date
  createdBy?: string | null
}): DomainTerms {
  return {
    id: row.id,
    employeeId: row.employeeId,
    payType: row.payType as PayType,
    monthlySalaryCentimes: row.monthlySalary,
    monthlySalary: row.monthlySalary,
    effectiveFrom: row.effectiveFrom,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
  }
}

