import { and, asc, desc, eq, inArray, ne, or, sql } from "drizzle-orm"

import {
  invoicePayState,
  normalizeCustomer,
  orderTotal,
  todayInAlgeria,
  type CustomerSegment,
  type InvoicePayState,
  type NormalizedCustomer,
  type OrderStatus,
} from "@workspace/domain"

import type { Db } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  customerPayments,
  customers,
  deliveries,
  invoices,
  salesItems,
  salesOrders,
  salesReturns,
} from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import {
  isUuid,
  assertCanReadSales,
  assertCanSell,
  CustomerNameTakenError,
  CustomerNotFoundError,
  loadCustomerBalances,
  loadInvoiceAllocated,
} from "./shared.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type CustomerRow = NormalizedCustomer & {
  id: string
  active: boolean
  createdAt: Date
}

export type CustomerDetail = CustomerRow & {
  balance: {
    invoiced: bigint
    netPaid: bigint
    credits: bigint
    balance: bigint
  }
  invoices: Array<{
    id: string
    number: string
    invoiceDate: string
    dueDate: string
    total: bigint
    allocated: bigint
    state: InvoicePayState
  }>
  payments: Array<{
    id: string
    payDate: string
    amount: bigint
    method: string
    reference: string | null
    reversed: boolean
    isReversal: boolean
  }>
  returns: Array<{
    id: string
    returnDate: string
    deliveryNumber: string
    creditAmount: bigint
  }>
  orders: Array<{
    id: string
    number: string
    status: OrderStatus
    total: bigint
  }>
}

function toCustomerRow(row: typeof customers.$inferSelect): CustomerRow {
  return {
    id: row.id,
    name: row.name,
    segment: row.segment as CustomerSegment,
    phone: row.phone,
    address: row.address,
    wilaya: row.wilaya,
    taxIds: row.taxIds,
    creditLimit: row.creditLimit,
    notes: row.notes,
    active: row.active,
    createdAt: row.createdAt,
  }
}

export async function createCustomer(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<CustomerRow> {
  assertCanSell(ctx)
  const normalized = normalizeCustomer(input)

  return runAsTenant(db, ctx, "sales.create", async (tx) => {
    const [existing] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          sql`lower(${customers.name}) = lower(${normalized.name})`
        )
      )
      .limit(1)

    if (existing) {
      throw new CustomerNameTakenError()
    }

    try {
      const [inserted] = await tx
        .insert(customers)
        .values({
          tenantId: ctx.tenantId,
          name: normalized.name,
          segment: normalized.segment,
          phone: normalized.phone,
          address: normalized.address,
          wilaya: normalized.wilaya,
          taxIds: normalized.taxIds,
          creditLimit: normalized.creditLimit,
          notes: normalized.notes,
          active: true,
          createdBy: ctx.userId,
        })
        .returning()

      if (!inserted) {
        throw new Error("Failed to insert customer")
      }

      await writeAudit(tx, ctx, {
        action: "customer.create",
        entityType: "customers",
        entityId: inserted.id,
        after: auditSnapshot(inserted),
      })

      return toCustomerRow(inserted)
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new CustomerNameTakenError()
      }
      throw err
    }
  })
}

export async function updateCustomer(
  db: Db,
  ctx: TenantContext,
  id: string,
  input: unknown
): Promise<CustomerRow> {
  assertCanSell(ctx)
  if (!isUuid(id)) {
    throw new CustomerNotFoundError()
  }
  if (!UUID_REGEX.test(id)) {
    throw new CustomerNotFoundError()
  }

  const normalized = normalizeCustomer(input)

  return runAsTenant(db, ctx, "sales.create", async (tx) => {
    const [before] = await tx
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          eq(customers.id, id)
        )
      )
      .for("update")

    if (!before) {
      throw new CustomerNotFoundError()
    }

    const [existing] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          sql`lower(${customers.name}) = lower(${normalized.name})`,
          ne(customers.id, id)
        )
      )
      .limit(1)

    if (existing) {
      throw new CustomerNameTakenError()
    }

    try {
      const [updated] = await tx
        .update(customers)
        .set({
          name: normalized.name,
          segment: normalized.segment,
          phone: normalized.phone,
          address: normalized.address,
          wilaya: normalized.wilaya,
          taxIds: normalized.taxIds,
          creditLimit: normalized.creditLimit,
          notes: normalized.notes,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(customers.tenantId, ctx.tenantId),
            eq(customers.id, id)
          )
        )
        .returning()

      if (!updated) {
        throw new CustomerNotFoundError()
      }

      await writeAudit(tx, ctx, {
        action: "customer.update",
        entityType: "customers",
        entityId: id,
        before: auditSnapshot(before),
        after: auditSnapshot(updated),
      })

      return toCustomerRow(updated)
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new CustomerNameTakenError()
      }
      throw err
    }
  })
}

export async function setCustomerActive(
  db: Db,
  ctx: TenantContext,
  id: string,
  active: boolean
): Promise<CustomerRow> {
  assertCanSell(ctx)
  if (!isUuid(id)) {
    throw new CustomerNotFoundError()
  }
  if (!UUID_REGEX.test(id)) {
    throw new CustomerNotFoundError()
  }

  return runAsTenant(db, ctx, "sales.create", async (tx) => {
    const [before] = await tx
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          eq(customers.id, id)
        )
      )
      .for("update")

    if (!before) {
      throw new CustomerNotFoundError()
    }

    const [updated] = await tx
      .update(customers)
      .set({
        active,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          eq(customers.id, id)
        )
      )
      .returning()

    if (!updated) {
      throw new CustomerNotFoundError()
    }

    await writeAudit(tx, ctx, {
      action: "customer.set_active",
      entityType: "customers",
      entityId: id,
      before: auditSnapshot(before),
      after: auditSnapshot(updated),
    })

    return toCustomerRow(updated)
  })
}

export async function listCustomers(
  db: Db,
  ctx: TenantContext,
  filter: { search?: string; segment?: string; active?: boolean }
): Promise<Array<CustomerRow & { balance: bigint }>> {
  assertCanReadSales(ctx)

  return runAsTenant(db, ctx, null, async (tx) => {
    const conditions = [eq(customers.tenantId, ctx.tenantId)]

    if (filter.segment) {
      conditions.push(eq(customers.segment, filter.segment))
    }
    if (filter.active !== undefined) {
      conditions.push(eq(customers.active, filter.active))
    }
    if (filter.search && filter.search.trim().length > 0) {
      const term = `%${filter.search.trim().toLowerCase()}%`
      const searchOr = or(
        sql`lower(${customers.name}) like ${term}`,
        sql`lower(coalesce(${customers.phone}, '')) like ${term}`,
        sql`lower(coalesce(${customers.wilaya}, '')) like ${term}`
      )
      if (searchOr) {
        conditions.push(searchOr)
      }
    }

    const rows = await tx
      .select()
      .from(customers)
      .where(and(...conditions))
      .orderBy(asc(sql`lower(${customers.name})`))

    const customerIds = rows.map((r) => r.id)
    const balances = await loadCustomerBalances(tx, ctx, customerIds)

    return rows.map((r) => ({
      ...toCustomerRow(r),
      balance: balances.get(r.id)?.balance ?? 0n,
    }))
  })
}

export async function getCustomer(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<CustomerDetail> {
  assertCanReadSales(ctx)
  if (!isUuid(id)) {
    throw new CustomerNotFoundError()
  }
  if (!UUID_REGEX.test(id)) {
    throw new CustomerNotFoundError()
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    const [customer] = await tx
      .select()
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          eq(customers.id, id)
        )
      )

    if (!customer) {
      throw new CustomerNotFoundError()
    }

    const balances = await loadCustomerBalances(tx, ctx, [id])
    const balance = balances.get(id) ?? {
      invoiced: 0n,
      netPaid: 0n,
      credits: 0n,
      balance: 0n,
    }

    // Invoices
    const invRows = await tx
      .select({
        id: invoices.id,
        number: invoices.number,
        invoiceDate: invoices.invoiceDate,
        dueDate: invoices.dueDate,
        total: invoices.total,
        status: invoices.status,
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.tenantId, ctx.tenantId),
          eq(invoices.customerId, id)
        )
      )
      .orderBy(desc(invoices.invoiceDate), desc(invoices.number))

    const allocatedMap = await loadInvoiceAllocated(
      tx,
      ctx,
      invRows.map((i) => i.id)
    )
    const today = todayInAlgeria()

    const invoiceList = invRows.map((inv) => {
      const allocated = allocatedMap.get(inv.id) ?? 0n
      const state = invoicePayState({
        status: inv.status as "issued" | "cancelled",
        total: inv.total,
        allocated,
        dueDate: inv.dueDate,
        today,
      })
      return {
        id: inv.id,
        number: inv.number,
        invoiceDate: inv.invoiceDate,
        dueDate: inv.dueDate,
        total: inv.total,
        allocated,
        state,
      }
    })

    // Payments
    const paymentRows = await tx
      .select({
        id: customerPayments.id,
        payDate: customerPayments.payDate,
        amount: customerPayments.amount,
        method: customerPayments.method,
        reference: customerPayments.reference,
        reversesId: customerPayments.reversesId,
      })
      .from(customerPayments)
      .where(
        and(
          eq(customerPayments.tenantId, ctx.tenantId),
          eq(customerPayments.customerId, id)
        )
      )
      .orderBy(desc(customerPayments.payDate), desc(customerPayments.id))

    const allReversals = await tx
      .select({ reversesId: customerPayments.reversesId })
      .from(customerPayments)
      .where(
        and(
          eq(customerPayments.tenantId, ctx.tenantId),
          sql`${customerPayments.reversesId} is not null`
        )
      )
    const reversedIds = new Set(allReversals.map((r) => r.reversesId))

    const paymentList = paymentRows.map((p) => ({
      id: p.id,
      payDate: p.payDate,
      amount: p.amount,
      method: p.method,
      reference: p.reference,
      reversed: reversedIds.has(p.id),
      isReversal: p.reversesId !== null,
    }))

    // Returns
    const returnRows = await tx
      .select({
        id: salesReturns.id,
        returnDate: salesReturns.returnDate,
        deliveryNumber: deliveries.number,
        creditAmount: salesReturns.creditAmount,
      })
      .from(salesReturns)
      .innerJoin(deliveries, eq(salesReturns.deliveryId, deliveries.id))
      .where(
        and(
          eq(salesReturns.tenantId, ctx.tenantId),
          eq(salesReturns.customerId, id)
        )
      )
      .orderBy(desc(salesReturns.returnDate), desc(salesReturns.id))

    const returnList = returnRows.map((r) => ({
      id: r.id,
      returnDate: r.returnDate,
      deliveryNumber: r.deliveryNumber,
      creditAmount: r.creditAmount,
    }))

    // Orders
    const orderRows = await tx
      .select({
        id: salesOrders.id,
        number: salesOrders.number,
        status: salesOrders.status,
      })
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.tenantId, ctx.tenantId),
          eq(salesOrders.customerId, id)
        )
      )
      .orderBy(desc(salesOrders.orderDate), desc(salesOrders.number))

    const orderIds = orderRows.map((o) => o.id)
    const orderItems =
      orderIds.length > 0
        ? await tx
            .select({
              orderId: salesItems.orderId,
              qty: salesItems.qty,
              unitPrice: salesItems.unitPrice,
            })
            .from(salesItems)
            .where(
              and(
                eq(salesItems.tenantId, ctx.tenantId),
                inArray(salesItems.orderId, orderIds)
              )
            )
        : []

    const itemsByOrder = new Map<string, Array<{ qty: number; unitPrice: bigint }>>()
    for (const it of orderItems) {
      let list = itemsByOrder.get(it.orderId)
      if (!list) {
        list = []
        itemsByOrder.set(it.orderId, list)
      }
      list.push({ qty: it.qty, unitPrice: it.unitPrice })
    }

    const orderList = orderRows.map((o) => ({
      id: o.id,
      number: o.number,
      status: o.status as OrderStatus,
      total: orderTotal(itemsByOrder.get(o.id) ?? []),
    }))

    return {
      ...toCustomerRow(customer),
      balance,
      invoices: invoiceList,
      payments: paymentList,
      returns: returnList,
      orders: orderList,
    }
  })
}
