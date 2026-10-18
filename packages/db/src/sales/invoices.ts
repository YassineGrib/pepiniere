import { and, asc, desc, eq, inArray, sql, type SQL } from "drizzle-orm"

import {
  computeInvoiceTotals,
  invoicePayState,
  normalizeInvoiceInput,
  todayInAlgeria,
  ValidationError,
  type InvoicePayState,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  customers,
  deliveries,
  deliveryItems,
  invoices,
  productionBatches,
  salesItems,
  salesOrders,
  tenants,
  treeSpecies,
} from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { readPolicies } from "../settings/policies.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { nextDocumentNumber } from "../purchasing/numbering.ts"
import {
  isUuid,
  assertCanIssueInvoice,
  assertCanReadSales,
  assertCanTakePayments,
  CustomerNotFoundError,
  DeliveryNotDispatchedError,
  DeliveryNotFoundError,
  InvoiceExistsError,
  InvoiceHasPaymentsError,
  InvoiceNotFoundError,
  isoDateToDocDate,
  loadInvoiceAllocated,
  SalesNotFoundError,
} from "./shared.ts"

export type InvoiceView = {
  id: string
  number: string
  status: "issued" | "cancelled"
  state: InvoicePayState
  invoiceDate: string
  dueDate: string
  paymentTerms: "cash" | "credit"
  subtotal: bigint
  tvaRateBp: number
  tvaAmount: bigint
  stampAmount: bigint
  total: bigint
  allocated: bigint
  open: bigint
  headerText: string
  customer: {
    id: string
    name: string
    taxIds: string | null
    address: string | null
    wilaya: string | null
  }
  delivery: { id: string; number: string }
  orderNumber: string
  lines: Array<{
    batchNumber: string
    speciesNameAr: string
    speciesNameFr: string
    qty: number
    unitPrice: bigint
    amount: bigint
  }>
  cancelReason: string | null
}

/**
 * Loads invoice views with derived state within a transaction: one header
 * query, one batched lines query and one batched allocation query, whatever
 * the number of invoices.
 */
async function loadInvoiceViews(
  tx: Tx,
  ctx: TenantContext,
  conditions: SQL[]
): Promise<InvoiceView[]> {
  const rows = await tx
    .select({
      id: invoices.id,
      number: invoices.number,
      status: invoices.status,
      invoiceDate: invoices.invoiceDate,
      dueDate: invoices.dueDate,
      paymentTerms: invoices.paymentTerms,
      subtotal: invoices.subtotal,
      tvaRateBp: invoices.tvaRateBp,
      tvaAmount: invoices.tvaAmount,
      stampAmount: invoices.stampAmount,
      total: invoices.total,
      headerText: invoices.headerText,
      cancelReason: invoices.cancelReason,
      customerId: invoices.customerId,
      customerName: customers.name,
      customerTaxIds: customers.taxIds,
      customerAddress: customers.address,
      customerWilaya: customers.wilaya,
      deliveryId: invoices.deliveryId,
      deliveryNumber: deliveries.number,
      orderNumber: salesOrders.number,
    })
    .from(invoices)
    .innerJoin(customers, eq(invoices.customerId, customers.id))
    .innerJoin(deliveries, eq(invoices.deliveryId, deliveries.id))
    .innerJoin(salesOrders, eq(deliveries.orderId, salesOrders.id))
    .where(and(eq(invoices.tenantId, ctx.tenantId), ...conditions))
    .orderBy(desc(invoices.invoiceDate), desc(invoices.createdAt))

  if (rows.length === 0) {
    return []
  }

  // Lines of every listed invoice's delivery, in one query
  const deliveryIds = [...new Set(rows.map((r) => r.deliveryId))]
  const linesRows = await tx
    .select({
      deliveryId: deliveryItems.deliveryId,
      batchNumber: productionBatches.number,
      speciesNameAr: treeSpecies.nameAr,
      speciesNameFr: treeSpecies.nameFr,
      qty: deliveryItems.qty,
      unitPrice: salesItems.unitPrice,
    })
    .from(deliveryItems)
    .innerJoin(salesItems, eq(deliveryItems.itemId, salesItems.id))
    .innerJoin(productionBatches, eq(deliveryItems.batchId, productionBatches.id))
    .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
    .where(
      and(
        eq(deliveryItems.tenantId, ctx.tenantId),
        inArray(deliveryItems.deliveryId, deliveryIds)
      )
    )
    .orderBy(asc(deliveryItems.id))

  const linesByDelivery = new Map<string, InvoiceView["lines"]>()
  for (const l of linesRows) {
    const qty = l.qty
    const unitPrice = BigInt(l.unitPrice)
    const list = linesByDelivery.get(l.deliveryId) ?? []
    list.push({
      batchNumber: l.batchNumber,
      speciesNameAr: l.speciesNameAr,
      speciesNameFr: l.speciesNameFr,
      qty,
      unitPrice,
      amount: BigInt(qty) * unitPrice,
    })
    linesByDelivery.set(l.deliveryId, list)
  }

  const allocatedMap = await loadInvoiceAllocated(
    tx,
    ctx,
    rows.map((r) => r.id)
  )
  const today = todayInAlgeria()

  return rows.map((row) => {
    const allocated = allocatedMap.get(row.id) ?? 0n
    const total = BigInt(row.total)
    const open = total > allocated ? total - allocated : 0n
    const status = row.status as "issued" | "cancelled"

    return {
      id: row.id,
      number: row.number,
      status,
      state: invoicePayState({
        status,
        total,
        allocated,
        dueDate: row.dueDate,
        today,
      }),
      invoiceDate: row.invoiceDate,
      dueDate: row.dueDate,
      paymentTerms: row.paymentTerms as "cash" | "credit",
      subtotal: BigInt(row.subtotal),
      tvaRateBp: row.tvaRateBp,
      tvaAmount: BigInt(row.tvaAmount),
      stampAmount: BigInt(row.stampAmount),
      total,
      allocated,
      open,
      headerText: row.headerText,
      customer: {
        id: row.customerId,
        name: row.customerName,
        taxIds: row.customerTaxIds,
        address: row.customerAddress,
        wilaya: row.customerWilaya,
      },
      delivery: {
        id: row.deliveryId,
        number: row.deliveryNumber,
      },
      orderNumber: row.orderNumber,
      lines: linesByDelivery.get(row.deliveryId) ?? [],
      cancelReason: row.cancelReason,
    }
  })
}

/**
 * Loads a single invoice view with derived state within a transaction.
 */
async function loadInvoiceView(
  tx: Tx,
  ctx: TenantContext,
  invoiceId: string
): Promise<InvoiceView> {
  const [view] = await loadInvoiceViews(tx, ctx, [eq(invoices.id, invoiceId)])
  if (!view) {
    throw new InvoiceNotFoundError()
  }
  return view
}

/**
 * Issues a new invoice for a dispatched or delivered delivery note.
 */
export async function issueInvoice(
  db: Db,
  ctx: TenantContext,
  input: {
    deliveryId: string
    invoiceDate?: string
    paymentTerms: "cash" | "credit"
    dueDate?: string
  }
): Promise<InvoiceView> {
  assertCanIssueInvoice(ctx)
  if (!isUuid(input.deliveryId)) {
    throw new DeliveryNotFoundError()
  }

  const effectiveInvoiceDate = input.invoiceDate ?? todayInAlgeria()
  const norm = normalizeInvoiceInput(
    {
      invoiceDate: effectiveInvoiceDate,
      paymentTerms: input.paymentTerms,
      dueDate: input.dueDate,
    },
    todayInAlgeria()
  )

  return runAsTenant(db, ctx, null, async (tx) => {
    // 1. Plain select delivery to find orderId
    const [del] = await tx
      .select({
        id: deliveries.id,
        orderId: deliveries.orderId,
      })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.id, input.deliveryId)
        )
      )

    if (!del) {
      throw new DeliveryNotFoundError()
    }

    // Find customer from sales order
    const [order] = await tx
      .select({
        id: salesOrders.id,
        customerId: salesOrders.customerId,
      })
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.tenantId, ctx.tenantId),
          eq(salesOrders.id, del.orderId)
        )
      )

    if (!order) {
      throw new SalesNotFoundError()
    }

    // 2. Lock customer FOR UPDATE
    const [cust] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          eq(customers.id, order.customerId)
        )
      )
      .for("update")

    if (!cust) {
      throw new CustomerNotFoundError()
    }

    // 3. Lock delivery FOR UPDATE
    const [lockedDel] = await tx
      .select({
        id: deliveries.id,
        status: deliveries.status,
      })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.id, del.id)
        )
      )
      .for("update")

    if (!lockedDel) {
      throw new DeliveryNotFoundError()
    }

    if (lockedDel.status !== "dispatched" && lockedDel.status !== "delivered") {
      throw new DeliveryNotDispatchedError()
    }

    // 4. Check existing issued invoice for this delivery
    const [existingInv] = await tx
      .select({ id: invoices.id })
      .from(invoices)
      .where(
        and(
          eq(invoices.tenantId, ctx.tenantId),
          eq(invoices.deliveryId, del.id),
          eq(invoices.status, "issued")
        )
      )
      .limit(1)

    if (existingInv) {
      throw new InvoiceExistsError()
    }

    // 5. Compute subtotal from delivery items × sales items unit prices
    const itemRows = await tx
      .select({
        qty: deliveryItems.qty,
        unitPrice: salesItems.unitPrice,
      })
      .from(deliveryItems)
      .innerJoin(salesItems, eq(deliveryItems.itemId, salesItems.id))
      .where(
        and(
          eq(deliveryItems.tenantId, ctx.tenantId),
          eq(deliveryItems.deliveryId, del.id)
        )
      )

    const subtotal = itemRows.reduce(
      (sum, it) => sum + BigInt(it.qty) * BigInt(it.unitPrice),
      0n
    )

    // 6. Read policies
    const policies = await readPolicies(tx)
    const tvaRateBp = policies["sales.tva_rate_bp"]
    const stamp = policies["sales.stamp_duty"]
    const headerText = policies["sales.invoice_header"]
    const pattern = policies["numbering.invoice_format"]

    const totals = computeInvoiceTotals({
      subtotal,
      tvaRateBp,
      paymentTerms: norm.paymentTerms,
      stamp,
    })

    // 7. Generate invoice number (counter last)
    const invoiceNumber = await nextDocumentNumber(
      tx,
      ctx,
      "invoice",
      pattern,
      isoDateToDocDate(norm.invoiceDate)
    )

    // 8. Insert invoice
    let newInvoiceId: string
    try {
      const [inserted] = await tx
        .insert(invoices)
        .values({
          tenantId: ctx.tenantId,
          number: invoiceNumber,
          customerId: cust.id,
          deliveryId: del.id,
          invoiceDate: norm.invoiceDate,
          dueDate: norm.dueDate,
          paymentTerms: norm.paymentTerms,
          subtotal: totals.subtotal,
          tvaAmount: totals.tvaAmount,
          stampAmount: totals.stampAmount,
          total: totals.total,
          tvaRateBp,
          headerText,
          status: "issued",
        })
        .returning({ id: invoices.id })

      if (!inserted) {
        throw new Error("Failed to insert invoice")
      }
      newInvoiceId = inserted.id
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new InvoiceExistsError()
      }
      throw err
    }

    await writeAudit(tx, ctx, {
      action: "invoice.issue",
      entityType: "invoices",
      entityId: newInvoiceId,
      after: auditSnapshot({
        id: newInvoiceId,
        number: invoiceNumber,
        deliveryId: del.id,
        total: totals.total,
        paymentTerms: norm.paymentTerms,
      }),
    })

    return loadInvoiceView(tx, ctx, newInvoiceId)
  })
}

/**
 * Cancels an issued invoice (reports.view.finance only), provided it has no non-reversed payment allocations.
 */
export async function cancelInvoice(
  db: Db,
  ctx: TenantContext,
  id: string,
  input: { reason: string }
): Promise<InvoiceView> {
  assertCanTakePayments(ctx)
  if (!isUuid(id)) {
    throw new InvoiceNotFoundError()
  }

  if (!input.reason || typeof input.reason !== "string" || input.reason.trim() === "") {
    throw new ValidationError({ reason: "errors.field.required" })
  }
  const cleanReason = input.reason.trim()
  if (cleanReason.length > 200) {
    throw new ValidationError({ reason: "errors.field.range" })
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    // 1. Plain select invoice
    const [inv] = await tx
      .select({
        id: invoices.id,
        customerId: invoices.customerId,
        status: invoices.status,
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.tenantId, ctx.tenantId),
          eq(invoices.id, id)
        )
      )

    if (!inv) {
      throw new InvoiceNotFoundError()
    }

    // 2. Lock customer FOR UPDATE
    await tx
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.tenantId, ctx.tenantId),
          eq(customers.id, inv.customerId)
        )
      )
      .for("update")

    // 3. Lock invoice FOR UPDATE
    const [lockedInv] = await tx
      .select({
        id: invoices.id,
        status: invoices.status,
      })
      .from(invoices)
      .where(
        and(
          eq(invoices.tenantId, ctx.tenantId),
          eq(invoices.id, id)
        )
      )
      .for("update")

    if (!lockedInv) {
      throw new InvoiceNotFoundError()
    }

    if (lockedInv.status === "cancelled") {
      return loadInvoiceView(tx, ctx, id)
    }

    // 4. Verify no non-reversed allocations exist
    const allocatedMap = await loadInvoiceAllocated(tx, ctx, [id])
    const allocated = allocatedMap.get(id) ?? 0n
    if (allocated > 0n) {
      throw new InvoiceHasPaymentsError()
    }

    // 5. Update invoice status
    await tx
      .update(invoices)
      .set({
        status: "cancelled",
        cancelledAt: new Date(),
        cancelledBy: ctx.userId,
        cancelReason: cleanReason,
      })
      .where(eq(invoices.id, id))

    await writeAudit(tx, ctx, {
      action: "invoice.cancel",
      entityType: "invoices",
      entityId: id,
      after: auditSnapshot({
        id,
        reason: cleanReason,
      }),
    })

    return loadInvoiceView(tx, ctx, id)
  })
}

/**
 * Retrieves an invoice view by ID.
 */
export async function getInvoice(
  db: Db | Tx,
  ctx: TenantContext,
  id: string
): Promise<InvoiceView> {
  assertCanReadSales(ctx)
  if (!isUuid(id)) {
    throw new InvoiceNotFoundError()
  }

  const isTransaction = typeof (db as unknown as { rollback?: unknown }).rollback === "function"
  if (isTransaction) {
    return loadInvoiceView(db as Tx, ctx, id)
  }

  return runAsTenant(db as Db, ctx, null, async (tx) => {
    return loadInvoiceView(tx, ctx, id)
  })
}

/**
 * Lists invoices matching filters.
 */
export async function listInvoices(
  db: Db,
  ctx: TenantContext,
  filter: {
    customerId?: string
    state?: InvoicePayState
    from?: string
    to?: string
  }
): Promise<InvoiceView[]> {
  assertCanReadSales(ctx)
  if (filter.customerId && !isUuid(filter.customerId)) {
    return []
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    const conditions: SQL[] = []

    if (filter.customerId) {
      conditions.push(eq(invoices.customerId, filter.customerId))
    }
    if (filter.from) {
      conditions.push(sql`${invoices.invoiceDate} >= ${filter.from}`)
    }
    if (filter.to) {
      conditions.push(sql`${invoices.invoiceDate} <= ${filter.to}`)
    }

    const views = await loadInvoiceViews(tx, ctx, conditions)
    return filter.state
      ? views.filter((v) => v.state === filter.state)
      : views
  })
}

/**
 * Returns invoice data formatted for printing.
 */
export async function getInvoicePrint(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<InvoiceView & { tenantName: string }> {
  assertCanReadSales(ctx)
  if (!isUuid(id)) {
    throw new InvoiceNotFoundError()
  }

  return runAsTenant(db, ctx, null, async (tx) => {
    const invoice = await loadInvoiceView(tx, ctx, id)

    const [tenant] = await tx
      .select({ name: tenants.name })
      .from(tenants)
      .where(eq(tenants.id, ctx.tenantId))

    return {
      ...invoice,
      tenantName: tenant?.name ?? "",
    }
  })
}
