import { and, eq } from "drizzle-orm"

import {
  can,
  ConflictError,
  NotFoundError,
  type Permission,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { overheadMonths } from "../schema.ts"
import {
  PermissionDeniedError,
  runAsTenant,
  type TenantContext,
} from "../tenant.ts"

export class CostsNotFoundError extends NotFoundError {
  constructor() {
    super("errors.costs.notFound")
  }
}

export class CostsMonthAllocatedError extends ConflictError {
  constructor() {
    super("errors.costs.monthAllocated")
  }
}

export class CostsMonthNotAllocatedError extends ConflictError {
  constructor() {
    super("errors.costs.monthNotAllocated")
  }
}

export class CostsFutureMonthError extends ConflictError {
  constructor() {
    super("errors.costs.futureMonth")
  }
}

export class CostsOverheadDisabledError extends ConflictError {
  constructor() {
    super("errors.costs.overheadDisabled")
  }
}

export class CostsNothingToAllocateError extends ConflictError {
  constructor() {
    super("errors.costs.nothingToAllocate")
  }
}

export class CostsNoActiveBatchesError extends ConflictError {
  constructor() {
    super("errors.costs.noActiveBatches")
  }
}

export class CostsAlreadyReversedError extends ConflictError {
  constructor() {
    super("errors.costs.alreadyReversed")
  }
}

export class CostsCannotReverseReversalError extends ConflictError {
  constructor() {
    super("errors.costs.cannotReverseReversal")
  }
}

export class CostsNoPayrollError extends ConflictError {
  constructor() {
    super("errors.costs.noPayroll")
  }
}

export class CostsPayrollAlreadyImportedError extends ConflictError {
  constructor() {
    super("errors.costs.payrollAlreadyImported")
  }
}

export class CostsDuplicateRequestError extends ConflictError {
  constructor() {
    super("errors.costs.duplicateRequest")
  }
}

export function canViewCosts(ctx: TenantContext): boolean {
  return (
    can(ctx.permissions, "stock.receive") ||
    can(ctx.permissions, "reports.view.finance")
  )
}

export function assertCanViewCosts(ctx: TenantContext): void {
  if (!canViewCosts(ctx)) {
    throw new PermissionDeniedError("reports.view.finance")
  }
}

export function assertCanManageCosts(ctx: TenantContext): void {
  if (!can(ctx.permissions, "pricing.manage")) {
    throw new PermissionDeniedError("pricing.manage")
  }
  assertCanViewCosts(ctx)
}

function isTx(db: Db | Tx): db is Tx {
  return typeof (db as unknown as { rollback?: unknown }).rollback === "function"
}

export async function withTx<T>(
  db: Db | Tx,
  ctx: TenantContext,
  required: Permission | null,
  fn: (tx: Tx) => Promise<T>
): Promise<T> {
  if (isTx(db)) {
    if (required && !can(ctx.permissions, required)) {
      throw new PermissionDeniedError(required)
    }
    return fn(db)
  }
  return runAsTenant(db as Db, ctx, required, fn)
}

export type OverheadMonthRow = typeof overheadMonths.$inferSelect

export async function lockOverheadMonth(
  tx: Tx,
  ctx: TenantContext,
  month: string
): Promise<OverheadMonthRow> {
  await tx
    .insert(overheadMonths)
    .values({
      tenantId: ctx.tenantId,
      month,
      status: "open",
      createdBy: ctx.userId,
    })
    .onConflictDoNothing({
      target: [overheadMonths.tenantId, overheadMonths.month],
    })

  const [row] = await tx
    .select()
    .from(overheadMonths)
    .where(
      and(
        eq(overheadMonths.tenantId, ctx.tenantId),
        eq(overheadMonths.month, month)
      )
    )
    .for("update")

  if (!row) {
    throw new CostsNotFoundError()
  }

  return row
}
