import { and, asc, eq, inArray, sql } from "drizzle-orm"

import {
  can,
  ConflictError,
  NotFoundError,
  ValidationError,
} from "@workspace/domain"

import type { Tx } from "../client.ts"
import {
  customerPayments,
  invoices,
  nurseryStock,
  paymentAllocations,
  productionBatches,
  salesReturns,
  stockLocations,
} from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** True when the value is a canonical UUID string (so it is safe to bind to a uuid column). */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value)
}

/**
 * Reads the optional idempotency key (requestId or request_id) from raw input.
 * Blank means none; anything else must be a UUID, so a malformed key is a field
 * error rather than a raw 22P02 from PostgreSQL.
 */
export function readRequestId(input: unknown): string | undefined {
  if (typeof input !== "object" || input === null) return undefined
  const source = input as Record<string, unknown>
  const raw = source.requestId ?? source.request_id
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== "string") {
    throw new ValidationError({ requestId: "errors.field.reference" })
  }
  const trimmed = raw.trim()
  if (trimmed.length === 0) return undefined
  if (!UUID_PATTERN.test(trimmed)) {
    throw new ValidationError({ requestId: "errors.field.reference" })
  }
  return trimmed.toLowerCase()
}

/*
 * NotFound errors
 */
export class CustomerNotFoundError extends NotFoundError {
  constructor() {
    super("errors.customers.notFound")
  }
}

export class SalesNotFoundError extends NotFoundError {
  constructor() {
    super("errors.sales.notFound")
  }
}

export class DeliveryNotFoundError extends NotFoundError {
  constructor() {
    super("errors.delivery.notFound")
  }
}

export class PaymentNotFoundError extends NotFoundError {
  constructor() {
    super("errors.payment.notFound")
  }
}

export class InvoiceNotFoundError extends NotFoundError {
  constructor() {
    super("errors.payment.invoiceNotFound")
  }
}

/*
 * Conflict errors (Global Constraints)
 */
export class CustomerNameTakenError extends ConflictError {
  constructor() {
    super("errors.customers.nameTaken")
  }
}

export class CustomerInactiveError extends ConflictError {
  constructor() {
    super("errors.customers.inactive")
  }
}

export class SalesNotDraftError extends ConflictError {
  constructor() {
    super("errors.sales.notDraft")
  }
}

export class SalesBadTransitionError extends ConflictError {
  constructor() {
    super("errors.sales.badTransition")
  }
}

export class SalesDuplicateBatchError extends ConflictError {
  constructor() {
    super("errors.sales.duplicateBatch")
  }
}

export class SalesBatchNotReadyError extends ConflictError {
  constructor() {
    super("errors.sales.batchNotReady")
  }
}

export class SalesHasDeliveriesError extends ConflictError {
  constructor() {
    super("errors.sales.hasDeliveries")
  }
}

export class SalesNoListPriceError extends ConflictError {
  constructor() {
    super("errors.sales.noListPrice")
  }
}

export class SalesPriceNoteRequiredError extends ConflictError {
  constructor() {
    super("errors.sales.priceNoteRequired")
  }
}

export class DeliveryNotEditableError extends ConflictError {
  constructor() {
    super("errors.delivery.notEditable")
  }
}

export class DeliveryBadTransitionError extends ConflictError {
  constructor() {
    super("errors.delivery.badTransition")
  }
}

export class DeliveryAlreadyDispatchedError extends ConflictError {
  constructor() {
    super("errors.delivery.alreadyDispatched")
  }
}

export class DeliveryNotDispatchedError extends ConflictError {
  constructor() {
    super("errors.delivery.notDispatched")
  }
}

export class DeliveryQuarantineLocationError extends ConflictError {
  constructor() {
    super("errors.delivery.quarantineLocation")
  }
}

export class DeliveryQuarantineRequiredError extends ConflictError {
  constructor() {
    super("errors.delivery.quarantineRequired")
  }
}

export class DeliveryAlreadyReleasedError extends ConflictError {
  constructor() {
    super("errors.delivery.alreadyReleased")
  }
}

export class NurseryStockNotReversibleError extends ConflictError {
  constructor() {
    super("errors.nurseryStock.notReversible")
  }
}

export class InvoiceExistsError extends ConflictError {
  constructor() {
    super("errors.payment.invoiceExists")
  }
}

export class InvoiceHasPaymentsError extends ConflictError {
  constructor() {
    super("errors.payment.invoiceHasPayments")
  }
}

export class InvoiceCancelledError extends ConflictError {
  constructor() {
    super("errors.payment.invoiceCancelled")
  }
}

export class InvoiceMismatchError extends ConflictError {
  constructor() {
    super("errors.payment.invoiceMismatch")
  }
}

export class PaymentAlreadyReversedError extends ConflictError {
  constructor() {
    super("errors.payment.alreadyReversed")
  }
}

export class PaymentCannotReverseReversalError extends ConflictError {
  constructor() {
    super("errors.payment.cannotReverseReversal")
  }
}

/*
 * Permission assertion helpers
 */
export function assertCanSell(ctx: TenantContext): void {
  if (!can(ctx.permissions, "sales.create")) {
    throw new PermissionDeniedError("sales.create")
  }
}

export function assertCanPrepareDelivery(ctx: TenantContext): void {
  if (!can(ctx.permissions, "sales.create") && !can(ctx.permissions, "delivery.approve")) {
    throw new PermissionDeniedError("delivery.approve")
  }
}

export function assertCanDispatch(ctx: TenantContext): void {
  if (!can(ctx.permissions, "delivery.approve")) {
    throw new PermissionDeniedError("delivery.approve")
  }
}

export function assertCanIssueInvoice(ctx: TenantContext): void {
  if (!can(ctx.permissions, "sales.create") && !can(ctx.permissions, "reports.view.finance")) {
    throw new PermissionDeniedError("sales.create")
  }
}

export function assertCanTakePayments(ctx: TenantContext): void {
  if (!can(ctx.permissions, "reports.view.finance")) {
    throw new PermissionDeniedError("reports.view.finance")
  }
}

export function assertCanReadSales(ctx: TenantContext): void {
  const allowed =
    can(ctx.permissions, "sales.create") ||
    can(ctx.permissions, "delivery.approve") ||
    can(ctx.permissions, "reports.view.sales") ||
    can(ctx.permissions, "reports.view.finance")

  if (!allowed) {
    throw new PermissionDeniedError("sales.create")
  }
}

export function assertCanReadReturns(ctx: TenantContext): void {
  if (can(ctx.permissions, "quality.approve")) {
    return
  }
  assertCanReadSales(ctx)
}

export function canSeeMargin(ctx: TenantContext): boolean {
  return can(ctx.permissions, "reports.view.finance")
}

export { canViewCosts } from "../production/runs.ts"

/*
 * Types & DB helpers
 */
export type StockCell = {
  locationId: string
  locationName: string
  locationType: string
  active: boolean
  onHand: number
  reserved: number
}

/**
 * Locks production_batches by id FOR UPDATE, then nursery_stock of those batches
 * by (batch_id, location_id) FOR UPDATE, joined to location name/type/active.
 */
export async function lockBatchCells(
  tx: Tx,
  ctx: TenantContext,
  batchIds: readonly string[]
): Promise<{
  batches: Map<string, { id: string; status: string; number: string; speciesId: string }>
  cells: Map<string, StockCell[]>
}> {
  const uniqueBatchIds = [...new Set(batchIds)].sort()
  if (uniqueBatchIds.length === 0) {
    return { batches: new Map(), cells: new Map() }
  }

  // 1. Lock production_batches by id FOR UPDATE
  const batchRows = await tx
    .select({
      id: productionBatches.id,
      status: productionBatches.status,
      number: productionBatches.number,
      speciesId: productionBatches.speciesId,
    })
    .from(productionBatches)
    .where(
      and(
        eq(productionBatches.tenantId, ctx.tenantId),
        inArray(productionBatches.id, uniqueBatchIds)
      )
    )
    .orderBy(asc(productionBatches.id))
    .for("update")

  const batches = new Map<string, { id: string; status: string; number: string; speciesId: string }>()
  const cells = new Map<string, StockCell[]>()

  for (const b of batchRows) {
    batches.set(b.id, {
      id: b.id,
      status: b.status,
      number: b.number,
      speciesId: b.speciesId,
    })
    cells.set(b.id, [])
  }

  // 2. Lock nursery_stock of those batches by (batch_id, location_id) FOR UPDATE, joined to location name/type/active
  const stockRows = await tx
    .select({
      batchId: nurseryStock.batchId,
      locationId: nurseryStock.locationId,
      onHand: nurseryStock.onHand,
      reserved: nurseryStock.reserved,
      locationName: stockLocations.name,
      locationType: stockLocations.type,
      active: stockLocations.active,
    })
    .from(nurseryStock)
    .innerJoin(stockLocations, eq(nurseryStock.locationId, stockLocations.id))
    .where(
      and(
        eq(nurseryStock.tenantId, ctx.tenantId),
        inArray(nurseryStock.batchId, uniqueBatchIds)
      )
    )
    .orderBy(asc(nurseryStock.batchId), asc(nurseryStock.locationId))
    .for("update", { of: nurseryStock })

  for (const row of stockRows) {
    const list = cells.get(row.batchId)
    if (list) {
      list.push({
        locationId: row.locationId,
        locationName: row.locationName,
        locationType: row.locationType,
        active: row.active,
        onHand: row.onHand,
        reserved: row.reserved,
      })
    }
  }

  return { batches, cells }
}

/**
 * Loads customer balances in 3 grouped queries:
 * balance = invoiced − netPaid − credits
 */
export async function loadCustomerBalances(
  tx: Tx,
  ctx: TenantContext,
  customerIds: readonly string[]
): Promise<Map<string, { invoiced: bigint; netPaid: bigint; credits: bigint; balance: bigint }>> {
  const result = new Map<string, { invoiced: bigint; netPaid: bigint; credits: bigint; balance: bigint }>()
  const uniqueCustomerIds = [...new Set(customerIds)].sort()
  if (uniqueCustomerIds.length === 0) {
    return result
  }

  // Query 1: Total of issued invoices per customer
  const invoicedRows = await tx
    .select({
      customerId: invoices.customerId,
      invoiced: sql<bigint>`coalesce(sum(${invoices.total}), 0)::bigint`,
    })
    .from(invoices)
    .where(
      and(
        eq(invoices.tenantId, ctx.tenantId),
        inArray(invoices.customerId, uniqueCustomerIds),
        eq(invoices.status, "issued")
      )
    )
    .groupBy(invoices.customerId)

  const invoicedMap = new Map<string, bigint>()
  for (const r of invoicedRows) {
    invoicedMap.set(r.customerId, BigInt(r.invoiced))
  }

  // Query 2: Net paid per customer (payments that are not reversals and not reversed)
  const netPaidRows = await tx
    .select({
      customerId: customerPayments.customerId,
      netPaid: sql<bigint>`coalesce(sum(${customerPayments.amount}), 0)::bigint`,
    })
    .from(customerPayments)
    .where(
      and(
        eq(customerPayments.tenantId, ctx.tenantId),
        inArray(customerPayments.customerId, uniqueCustomerIds),
        sql`${customerPayments.reversesId} is null`,
        sql`${customerPayments.id} not in (
          select ${customerPayments.reversesId}
          from ${customerPayments}
          where ${customerPayments.tenantId} = ${ctx.tenantId}
            and ${customerPayments.reversesId} is not null
        )`
      )
    )
    .groupBy(customerPayments.customerId)

  const netPaidMap = new Map<string, bigint>()
  for (const r of netPaidRows) {
    netPaidMap.set(r.customerId, BigInt(r.netPaid))
  }

  // Query 3: Return credits per customer
  const creditRows = await tx
    .select({
      customerId: salesReturns.customerId,
      credits: sql<bigint>`coalesce(sum(${salesReturns.creditAmount}), 0)::bigint`,
    })
    .from(salesReturns)
    .where(
      and(
        eq(salesReturns.tenantId, ctx.tenantId),
        inArray(salesReturns.customerId, uniqueCustomerIds)
      )
    )
    .groupBy(salesReturns.customerId)

  const creditsMap = new Map<string, bigint>()
  for (const r of creditRows) {
    creditsMap.set(r.customerId, BigInt(r.credits))
  }

  // Assemble balance per requested customer
  for (const id of uniqueCustomerIds) {
    const invoiced = invoicedMap.get(id) ?? 0n
    const netPaid = netPaidMap.get(id) ?? 0n
    const credits = creditsMap.get(id) ?? 0n
    const balance = invoiced - netPaid - credits
    result.set(id, { invoiced, netPaid, credits, balance })
  }

  return result
}

/**
 * Loads sum of payment allocations for non-reversed payments per invoice.
 */
export async function loadInvoiceAllocated(
  tx: Tx,
  ctx: TenantContext,
  invoiceIds: readonly string[]
): Promise<Map<string, bigint>> {
  const result = new Map<string, bigint>()
  const uniqueInvoiceIds = [...new Set(invoiceIds)].sort()
  if (uniqueInvoiceIds.length === 0) {
    return result
  }

  const allocatedRows = await tx
    .select({
      invoiceId: paymentAllocations.invoiceId,
      allocated: sql<bigint>`coalesce(sum(${paymentAllocations.amount}), 0)::bigint`,
    })
    .from(paymentAllocations)
    .innerJoin(
      customerPayments,
      and(
        eq(paymentAllocations.paymentId, customerPayments.id),
        eq(paymentAllocations.tenantId, customerPayments.tenantId)
      )
    )
    .where(
      and(
        eq(paymentAllocations.tenantId, ctx.tenantId),
        inArray(paymentAllocations.invoiceId, uniqueInvoiceIds),
        sql`${customerPayments.reversesId} is null`,
        sql`${customerPayments.id} not in (
          select ${customerPayments.reversesId}
          from ${customerPayments}
          where ${customerPayments.tenantId} = ${ctx.tenantId}
            and ${customerPayments.reversesId} is not null
        )`
      )
    )
    .groupBy(paymentAllocations.invoiceId)

  for (const r of allocatedRows) {
    result.set(r.invoiceId, BigInt(r.allocated))
  }

  for (const id of uniqueInvoiceIds) {
    if (!result.has(id)) {
      result.set(id, 0n)
    }
  }

  return result
}

export function isoDateToDocDate(isoDate: string): Date {
  return new Date(`${isoDate}T12:00:00Z`)
}
