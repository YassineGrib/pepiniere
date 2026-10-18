import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"

import {
  allocateOldestFirst,
  can,
  checkAllocations,
  normalizeCustomerPayment,
  normalizeReason,
  parseDZD,
  todayInAlgeria,
  ValidationError,
  type CustomerPaymentMethod,
  type Permission,
} from "@workspace/domain"

import { writeAudit } from "../audit.ts"
import type { Db, Tx } from "../client.ts"
import {
  customerPayments,
  customers,
  invoices,
  paymentAllocations,
} from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import {
  PermissionDeniedError,
  runAsTenant,
  type TenantContext,
} from "../tenant.ts"
import { loadUserNames } from "../users/names.ts"
import {
  assertCanReadSales,
  assertCanTakePayments,
  CustomerNotFoundError,
  InvoiceCancelledError,
  isUuid,
  InvoiceMismatchError,
  InvoiceNotFoundError,
  loadInvoiceAllocated,
  PaymentAlreadyReversedError,
  PaymentCannotReverseReversalError,
  PaymentNotFoundError,
  readRequestId,
} from "./shared.ts"

export type PaymentRow = {
  id: string
  customerId: string
  customerName: string
  payDate: string
  amount: bigint
  method: CustomerPaymentMethod
  reference: string | null
  note: string | null
  reason: string | null
  reversesId: string | null
  reversedById: string | null
  allocations: Array<{ invoiceId: string; invoiceNumber: string; amount: bigint }>
  unallocated: bigint
  createdAt: Date
  createdBy: string | null
  createdByName: string | null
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

async function findPaymentByRequestId(
  tx: Tx,
  ctx: TenantContext,
  requestId: string
): Promise<PaymentRow | null> {
  const [row] = await tx
    .select({
      id: customerPayments.id,
      customerId: customerPayments.customerId,
      payDate: customerPayments.payDate,
      amount: customerPayments.amount,
      method: customerPayments.method,
      reference: customerPayments.reference,
      note: customerPayments.note,
      reason: customerPayments.reason,
      reversesId: customerPayments.reversesId,
      createdAt: customerPayments.createdAt,
      createdBy: customerPayments.createdBy,
      customerName: customers.name,
    })
    .from(customerPayments)
    .innerJoin(customers, eq(customerPayments.customerId, customers.id))
    .where(
      and(
        eq(customerPayments.tenantId, ctx.tenantId),
        eq(customerPayments.requestId, requestId)
      )
    )

  if (!row) return null

  return loadPaymentRowDetails(tx, ctx, row)
}

async function loadPaymentRowDetails(
  tx: Tx,
  ctx: TenantContext,
  row: {
    id: string
    customerId: string
    customerName: string
    payDate: string
    amount: bigint
    method: string
    reference: string | null
    note: string | null
    reason: string | null
    reversesId: string | null
    createdAt: Date
    createdBy: string | null
  }
): Promise<PaymentRow> {
  const [reversal] = await tx
    .select({ id: customerPayments.id })
    .from(customerPayments)
    .where(
      and(
        eq(customerPayments.tenantId, ctx.tenantId),
        eq(customerPayments.reversesId, row.id)
      )
    )
    .limit(1)

  const allocRows = await tx
    .select({
      invoiceId: paymentAllocations.invoiceId,
      invoiceNumber: invoices.number,
      amount: paymentAllocations.amount,
    })
    .from(paymentAllocations)
    .innerJoin(invoices, eq(paymentAllocations.invoiceId, invoices.id))
    .where(
      and(
        eq(paymentAllocations.tenantId, ctx.tenantId),
        eq(paymentAllocations.paymentId, row.id)
      )
    )

  let totalAllocated = 0n
  for (const a of allocRows) {
    totalAllocated += a.amount
  }

  const unallocated =
    row.reversesId !== null ? row.amount : row.amount - totalAllocated

  return {
    id: row.id,
    customerId: row.customerId,
    customerName: row.customerName,
    payDate: row.payDate,
    amount: row.amount,
    method: row.method as CustomerPaymentMethod,
    reference: row.reference,
    note: row.note,
    reason: row.reason,
    reversesId: row.reversesId,
    reversedById: reversal ? reversal.id : null,
    allocations: allocRows.map((a) => ({
      invoiceId: a.invoiceId,
      invoiceNumber: a.invoiceNumber,
      amount: a.amount,
    })),
    unallocated: unallocated >= 0n ? unallocated : 0n,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    createdByName: null,
  }
}

export async function recordPayment(
  db: Db | Tx,
  ctx: TenantContext,
  input: unknown
): Promise<PaymentRow> {
  assertCanTakePayments(ctx)

  const today = todayInAlgeria()
  const normalized = normalizeCustomerPayment(input, today)

  const requestId = readRequestId(input)

  return withTx(db, ctx, null, async (tx) => {
    // 1. Lock customer FOR UPDATE
    const [customer] = await tx
      .select({ id: customers.id, name: customers.name })
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          eq(customers.id, normalized.customerId)
        )
      )
      .for("update")

    if (!customer) {
      throw new CustomerNotFoundError()
    }

    // Idempotency under the customer lock: a concurrent retry with the same
    // key waits here and then sees the committed payment.
    if (requestId) {
      const existing = await findPaymentByRequestId(tx, ctx, requestId)
      if (existing) return existing
    }

    // 2. Allocations calculation
    let finalAllocations: Array<{
      invoiceId: string
      invoiceNumber: string
      amount: bigint
    }> = []

    if (normalized.allocations !== null) {
      // Caller provided explicit allocations
      const requestedIds = [
        ...new Set(normalized.allocations.map((a) => a.invoiceId)),
      ].sort()

      const requestedInvoices =
        requestedIds.length > 0
          ? await tx
              .select({
                id: invoices.id,
                number: invoices.number,
                customerId: invoices.customerId,
                status: invoices.status,
                total: invoices.total,
              })
              .from(invoices)
              .where(
                and(
                  eq(invoices.tenantId, ctx.tenantId),
                  inArray(invoices.id, requestedIds)
                )
              )
              .orderBy(asc(invoices.id))
              .for("update")
          : []

      const foundMap = new Map(requestedInvoices.map((i) => [i.id, i]))
      for (const id of requestedIds) {
        if (!foundMap.has(id)) {
          throw new InvoiceNotFoundError()
        }
      }

      for (const inv of requestedInvoices) {
        if (inv.customerId !== customer.id) {
          throw new InvoiceMismatchError()
        }
        if (inv.status !== "issued") {
          throw new InvoiceCancelledError()
        }
      }

      const allocatedMap = await loadInvoiceAllocated(tx, ctx, requestedIds)
      const openById = new Map<string, bigint>()
      for (const inv of requestedInvoices) {
        const alloc = allocatedMap.get(inv.id) ?? 0n
        const open = inv.total - alloc
        openById.set(inv.id, open >= 0n ? open : 0n)
      }

      checkAllocations(normalized.amount, normalized.allocations, openById)

      finalAllocations = normalized.allocations.map((a) => {
        const inv = foundMap.get(a.invoiceId)
        return {
          invoiceId: a.invoiceId,
          invoiceNumber: inv ? inv.number : "",
          amount: a.amount,
        }
      })
    } else {
      // Automatic allocation: oldest unpaid first
      const custInvoices = await tx
        .select({
          id: invoices.id,
          number: invoices.number,
          invoiceDate: invoices.invoiceDate,
          total: invoices.total,
        })
        .from(invoices)
        .where(
          and(
            eq(invoices.tenantId, ctx.tenantId),
            eq(invoices.customerId, customer.id),
            eq(invoices.status, "issued")
          )
        )
        .orderBy(asc(invoices.id))
        .for("update")

      const custInvoiceIds = custInvoices.map((i) => i.id)
      const allocatedMap = await loadInvoiceAllocated(tx, ctx, custInvoiceIds)

      const openList: Array<{
        invoiceId: string
        invoiceDate: string
        number: string
        open: bigint
      }> = []
      const invNumberMap = new Map<string, string>()

      for (const inv of custInvoices) {
        invNumberMap.set(inv.id, inv.number)
        const alloc = allocatedMap.get(inv.id) ?? 0n
        const open = inv.total - alloc
        if (open > 0n) {
          openList.push({
            invoiceId: inv.id,
            invoiceDate: inv.invoiceDate,
            number: inv.number,
            open,
          })
        }
      }

      const { allocations: autoAllocs } = allocateOldestFirst(
        normalized.amount,
        openList
      )

      finalAllocations = autoAllocs.map((a) => ({
        invoiceId: a.invoiceId,
        invoiceNumber: invNumberMap.get(a.invoiceId) ?? "",
        amount: a.amount,
      }))
    }

    const [insertedPayment] = await tx
      .insert(customerPayments)
      .values({
        tenantId: ctx.tenantId,
        customerId: customer.id,
        payDate: normalized.payDate,
        amount: normalized.amount,
        method: normalized.method,
        reference: normalized.reference,
        note: normalized.note,
        requestId: requestId ?? null,
        createdBy: ctx.userId,
      })
      .returning()

    if (!insertedPayment) {
      throw new Error("Failed to insert customer payment")
    }

    for (const alloc of finalAllocations) {
      if (alloc.amount > 0n) {
        await tx.insert(paymentAllocations).values({
          tenantId: ctx.tenantId,
          paymentId: insertedPayment.id,
          invoiceId: alloc.invoiceId,
          amount: alloc.amount,
          createdBy: ctx.userId,
        })
      }
    }

    await writeAudit(tx, ctx, {
      action: "customer_payment.create",
      entityType: "customer_payments",
      entityId: insertedPayment.id,
      after: auditSnapshot({
        ...insertedPayment,
        allocations: finalAllocations,
      }),
    })

    let totalAllocated = 0n
    for (const a of finalAllocations) {
      totalAllocated += a.amount
    }

    const unallocated = insertedPayment.amount - totalAllocated

    return {
      id: insertedPayment.id,
      customerId: customer.id,
      customerName: customer.name,
      payDate: insertedPayment.payDate,
      amount: insertedPayment.amount,
      method: insertedPayment.method as CustomerPaymentMethod,
      reference: insertedPayment.reference,
      note: insertedPayment.note,
      reason: insertedPayment.reason,
      reversesId: insertedPayment.reversesId,
      reversedById: null,
      allocations: finalAllocations,
      unallocated: unallocated >= 0n ? unallocated : 0n,
      createdAt: insertedPayment.createdAt,
      createdBy: insertedPayment.createdBy,
      createdByName: null,
    }
  })
}

export async function reversePayment(
  db: Db | Tx,
  ctx: TenantContext,
  input: { paymentId: string; reason: string; requestId?: string }
): Promise<PaymentRow> {
  assertCanTakePayments(ctx)

  const reason = normalizeReason(input.reason)
  const requestId = readRequestId(input)
  if (!isUuid(input.paymentId)) {
    throw new PaymentNotFoundError()
  }

  return withTx(db, ctx, null, async (tx) => {
    // 1. Plain select payment
    const [payment] = await tx
      .select()
      .from(customerPayments)
      .where(
        and(
          eq(customerPayments.tenantId, ctx.tenantId),
          eq(customerPayments.id, input.paymentId)
        )
      )

    if (!payment) {
      throw new PaymentNotFoundError()
    }

    // 2. Lock customer FOR UPDATE
    const [customer] = await tx
      .select({ id: customers.id, name: customers.name })
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          eq(customers.id, payment.customerId)
        )
      )
      .for("update")

    if (!customer) {
      throw new CustomerNotFoundError()
    }

    // Idempotency under the customer lock (see recordPayment).
    if (requestId) {
      const existing = await findPaymentByRequestId(tx, ctx, requestId)
      if (existing) return existing
    }

    // 3. A reversal cannot be reversed
    if (payment.reversesId !== null) {
      throw new PaymentCannotReverseReversalError()
    }

    // 4. Check if payment already reversed
    const [existingReversal] = await tx
      .select({ id: customerPayments.id })
      .from(customerPayments)
      .where(
        and(
          eq(customerPayments.tenantId, ctx.tenantId),
          eq(customerPayments.reversesId, payment.id)
        )
      )
      .limit(1)

    if (existingReversal) {
      throw new PaymentAlreadyReversedError()
    }

    const today = todayInAlgeria()

    try {
      const [reversal] = await tx
        .insert(customerPayments)
        .values({
          tenantId: ctx.tenantId,
          customerId: payment.customerId,
          payDate: today,
          amount: payment.amount,
          method: payment.method,
          reference: payment.reference,
          note: payment.note,
          requestId: requestId ?? null,
          reversesId: payment.id,
          reason,
          createdBy: ctx.userId,
        })
        .returning()

      if (!reversal) {
        throw new Error("Failed to insert payment reversal")
      }

      await writeAudit(tx, ctx, {
        action: "customer_payment.reverse",
        entityType: "customer_payments",
        entityId: reversal.id,
        after: auditSnapshot(reversal),
      })

      return {
        id: reversal.id,
        customerId: payment.customerId,
        customerName: customer.name,
        payDate: reversal.payDate,
        amount: reversal.amount,
        method: reversal.method as CustomerPaymentMethod,
        reference: reversal.reference,
        note: reversal.note,
        reason: reversal.reason,
        reversesId: reversal.reversesId,
        reversedById: null,
        allocations: [],
        unallocated: reversal.amount,
        createdAt: reversal.createdAt,
        createdBy: reversal.createdBy,
        createdByName: null,
      }
    } catch (err) {
      // The customer lock serialises reversals, so this only fires on a
      // racing writer that skipped it. Never query here: the transaction is
      // aborted after a unique violation.
      if (isUniqueViolation(err)) {
        throw new PaymentAlreadyReversedError()
      }
      throw err
    }
  })
}

export async function listPayments(
  db: Db | Tx,
  ctx: TenantContext,
  filter?: { customerId?: string; from?: string; to?: string }
): Promise<PaymentRow[]> {
  assertCanReadSales(ctx)
  if (filter?.customerId && !isUuid(filter.customerId)) {
    return []
  }

  return withTx(db, ctx, null, async (tx) => {
    const conditions = [eq(customerPayments.tenantId, ctx.tenantId)]

    if (filter?.customerId) {
      conditions.push(eq(customerPayments.customerId, filter.customerId))
    }
    if (filter?.from) {
      conditions.push(sql`${customerPayments.payDate} >= ${filter.from}`)
    }
    if (filter?.to) {
      conditions.push(sql`${customerPayments.payDate} <= ${filter.to}`)
    }

    const rows = await tx
      .select({
        id: customerPayments.id,
        customerId: customerPayments.customerId,
        payDate: customerPayments.payDate,
        amount: customerPayments.amount,
        method: customerPayments.method,
        reference: customerPayments.reference,
        note: customerPayments.note,
        reason: customerPayments.reason,
        reversesId: customerPayments.reversesId,
        createdAt: customerPayments.createdAt,
        createdBy: customerPayments.createdBy,
        customerName: customers.name,
      })
      .from(customerPayments)
      .innerJoin(customers, eq(customerPayments.customerId, customers.id))
      .where(and(...conditions))
      .orderBy(desc(customerPayments.payDate), desc(customerPayments.createdAt))

    if (rows.length === 0) {
      return []
    }

    const paymentIds = rows.map((r) => r.id)

    // Reversals mapping
    const reversalRows = await tx
      .select({
        reversesId: customerPayments.reversesId,
        id: customerPayments.id,
      })
      .from(customerPayments)
      .where(
        and(
          eq(customerPayments.tenantId, ctx.tenantId),
          inArray(customerPayments.reversesId, paymentIds)
        )
      )

    const reversalMap = new Map<string, string>()
    for (const rev of reversalRows) {
      if (rev.reversesId) {
        reversalMap.set(rev.reversesId, rev.id)
      }
    }

    // Allocations mapping
    const allocRows = await tx
      .select({
        paymentId: paymentAllocations.paymentId,
        invoiceId: paymentAllocations.invoiceId,
        invoiceNumber: invoices.number,
        amount: paymentAllocations.amount,
      })
      .from(paymentAllocations)
      .innerJoin(invoices, eq(paymentAllocations.invoiceId, invoices.id))
      .where(
        and(
          eq(paymentAllocations.tenantId, ctx.tenantId),
          inArray(paymentAllocations.paymentId, paymentIds)
        )
      )

    const allocMap = new Map<
      string,
      Array<{ invoiceId: string; invoiceNumber: string; amount: bigint }>
    >()
    for (const a of allocRows) {
      const list = allocMap.get(a.paymentId) ?? []
      list.push({
        invoiceId: a.invoiceId,
        invoiceNumber: a.invoiceNumber,
        amount: a.amount,
      })
      allocMap.set(a.paymentId, list)
    }

    const userNames = await loadUserNames(
      tx,
      rows.map((r) => r.createdBy)
    )

    return rows.map((r) => {
      const isReversal = r.reversesId !== null
      const allocations = isReversal ? [] : allocMap.get(r.id) ?? []
      let totalAlloc = 0n
      for (const a of allocations) {
        totalAlloc += a.amount
      }
      const unallocated = isReversal ? r.amount : r.amount - totalAlloc

      return {
        id: r.id,
        customerId: r.customerId,
        customerName: r.customerName,
        payDate: r.payDate,
        amount: r.amount,
        method: r.method as CustomerPaymentMethod,
        reference: r.reference,
        note: r.note,
        reason: r.reason,
        reversesId: r.reversesId,
        reversedById: reversalMap.get(r.id) ?? null,
        allocations,
        unallocated: unallocated >= 0n ? unallocated : 0n,
        createdAt: r.createdAt,
        createdBy: r.createdBy,
        createdByName: r.createdBy ? (userNames.get(r.createdBy) ?? null) : null,
      }
    })
  })
}

export async function previewAllocation(
  db: Db | Tx,
  ctx: TenantContext,
  input: { customerId: string; amount: string | bigint | number }
): Promise<{
  allocations: Array<{
    invoiceId: string
    invoiceNumber: string
    open: bigint
    amount: bigint
  }>
  unallocated: bigint
}> {
  assertCanTakePayments(ctx)
  if (!isUuid(input.customerId)) {
    throw new CustomerNotFoundError()
  }

  let amountBigInt: bigint
  if (typeof input.amount === "bigint") {
    amountBigInt = input.amount
  } else if (typeof input.amount === "number") {
    amountBigInt = parseDZD(String(input.amount))
  } else {
    amountBigInt = parseDZD(input.amount.trim())
  }

  if (amountBigInt <= 0n) {
    throw new ValidationError({ amount: "errors.field.range" })
  }

  return withTx(db, ctx, null, async (tx) => {
    const [customer] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          eq(customers.id, input.customerId)
        )
      )

    if (!customer) {
      throw new CustomerNotFoundError()
    }

    const custInvoices = await tx
      .select({
        id: invoices.id,
        number: invoices.number,
        invoiceDate: invoices.invoiceDate,
        total: invoices.total,
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.tenantId, ctx.tenantId),
          eq(invoices.customerId, customer.id),
          eq(invoices.status, "issued")
        )
      )
      .orderBy(asc(invoices.invoiceDate), asc(invoices.number))

    const invoiceIds = custInvoices.map((i) => i.id)
    const allocatedMap = await loadInvoiceAllocated(tx, ctx, invoiceIds)

    const openList: Array<{
      invoiceId: string
      invoiceNumber: string
      invoiceDate: string
      number: string
      open: bigint
    }> = []

    for (const inv of custInvoices) {
      const alloc = allocatedMap.get(inv.id) ?? 0n
      const open = inv.total - alloc
      if (open > 0n) {
        openList.push({
          invoiceId: inv.id,
          invoiceNumber: inv.number,
          invoiceDate: inv.invoiceDate,
          number: inv.number,
          open,
        })
      }
    }

    const { allocations, unallocated } = allocateOldestFirst(
      amountBigInt,
      openList
    )

    return {
      allocations: allocations.map((a) => {
        const found = openList.find((i) => i.invoiceId === a.invoiceId)
        return {
          invoiceId: a.invoiceId,
          invoiceNumber: found ? found.invoiceNumber : "",
          open: found ? found.open : 0n,
          amount: a.amount,
        }
      }),
      unallocated,
    }
  })
}
