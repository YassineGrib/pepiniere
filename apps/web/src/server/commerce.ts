import { createServerFn } from "@tanstack/react-start"
import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { z } from "zod"

import {
  cancelDelivery,
  cancelInvoice,
  createDelivery,
  createReturn,
  dispatchDelivery,
  getDelivery,
  getDeliveryPrint,
  getInvoice,
  getInvoicePrint,
  getOrder,
  getOrderMargin,
  getQuotePrint,
  getReturn,
  issueInvoice,
  listCustomerPayments,
  listCustomers,
  listDeliveries,
  listInvoices,
  listReturns,
  markDelivered,
  PermissionDeniedError,
  prepareDelivery,
  previewAllocation,
  readPolicies,
  recordCustomerPayment,
  releaseReturnItem,
  reverseCustomerPayment,
  runAsTenant,
  stockLocations,
  updateDelivery
  
  
  
  
  
  
  
} from "@workspace/db"
import type {CustomerPaymentRow, DeliveryDetail, DeliveryItemView, InvoiceView, OrderDetail, OrderMarginResult, ReturnView} from "@workspace/db";
import {
  can
  
  
  
  
  
} from "@workspace/domain"
import type {CustomerPaymentMethod, DeliveryStatus, InvoicePayState, OrderStatus, ReturnRouting} from "@workspace/domain";

import { action  } from "./action"
import type {ActionResult} from "./action";
import { tenantFn } from "./tenant"

// -----------------------------------------------------------------------------
// DTOs
// -----------------------------------------------------------------------------

export type DeliveryItemViewDto = {
  id: string
  itemId: string
  batchId: string
  batchNumber: string
  speciesNameAr: string
  speciesNameFr: string
  locationId: string
  locationName: string
  qty: number
  unitPrice: string
  returnedQty: number
  unitCostSnapshot?: string | null
}

export type DeliveryDetailDto = {
  id: string
  number: string
  status: DeliveryStatus
  deliveryDate: string
  recipient: string | null
  vehicle: string | null
  driver: string | null
  notes: string | null
  order: { id: string; number: string; status: OrderStatus }
  customer: { id: string; name: string }
  items: DeliveryItemViewDto[]
  dispatchedAt: string | null
  dispatchedBy: string | null
  dispatchedByName: string | null
  receivedAt: string | null
  receivedByName: string | null
  cancelledAt: string | null
  cancelReason: string | null
  invoice: { id: string; number: string } | null
  pickOptions: Array<{
    itemId: string
    locationId: string
    locationName: string
    pickable: number
  }>
}

export type DeliveryListItemDto = {
  id: string
  number: string
  status: DeliveryStatus
  deliveryDate: string
  orderNumber: string
  customerName: string
  qty: number
  invoiced: boolean
}

export type InvoiceLineDto = {
  batchNumber: string
  speciesNameAr: string
  speciesNameFr: string
  qty: number
  unitPrice: string
  amount: string
}

export type InvoiceViewDto = {
  id: string
  number: string
  status: "issued" | "cancelled"
  state: InvoicePayState
  invoiceDate: string
  dueDate: string
  paymentTerms: "cash" | "credit"
  subtotal: string
  tvaRateBp: number
  tvaAmount: string
  stampAmount: string
  total: string
  allocated: string
  open: string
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
  lines: InvoiceLineDto[]
  cancelReason: string | null
}

export type CustomerPaymentRowDto = {
  id: string
  customerId: string
  customerName: string
  payDate: string
  amount: string
  method: CustomerPaymentMethod
  reference: string | null
  note: string | null
  reason: string | null
  reversesId: string | null
  reversedById: string | null
  allocations: Array<{ invoiceId: string; invoiceNumber: string; amount: string }>
  unallocated: string
  createdAt: string
  createdBy: string | null
  createdByName: string | null
}

export type AllocationPreviewDto = {
  allocations: Array<{
    invoiceId: string
    invoiceNumber: string
    open: string
    amount: string
  }>
  unallocated: string
}

export type ReturnItemDto = {
  id: string
  deliveryItemId: string
  batchNumber: string
  qty: number
  locationId: string | null
  locationName: string | null
  unitPrice: string
  releasedQty: number
  unitCostSnapshot?: string | null
}

export type ReturnViewDto = {
  id: string
  delivery: { id: string; number: string }
  customer: { id: string; name: string }
  returnDate: string
  reason: string
  routing: ReturnRouting
  creditAmount: string
  items: ReturnItemDto[]
  createdAt: string
}

export type OrderMarginResultDto = {
  revenue: string
  costOfSales: string
  margin: string
  lines: Array<{
    batchNumber: string
    soldQty: number
    revenue: string
    costOfSales: string
  }>
}

export type QuotePrintDto = {
  id: string
  number: string
  status: OrderStatus
  orderDate: string
  closedShort: boolean
  closeReason: string | null
  customer: {
    id: string
    name: string
    segment: string
    creditLimit: string | null
    balance: string
  }
  lines: Array<{
    batchId: string
    batchNumber: string
    speciesNameAr: string
    speciesNameFr: string
    qty: number
    listPrice: string | null
    unitPrice: string
    priceNote: string | null
    amount: string
    reservedQty: number
    dispatchedQty: number
    returnedQty: number
    remaining: number
    available: number
  }>
  total: string
  notes: string | null
  tenantName: string
  headerText: string
  tvaRateBp: number
}

export type DeliveryPrintDto = DeliveryDetailDto & {
  tenantName: string
  headerText: string
}

export type InvoicePrintDto = InvoiceViewDto & {
  tenantName: string
}

export type CommerceReferenceDataDto = {
  customers: Array<{ id: string; name: string }>
  locations: Array<{ id: string; name: string; type: string }>
  /** Policy `sales.returns_go_to`: where returned seedlings of open batches go. */
  returnsGoTo: "quality_review" | "stock"
}

// -----------------------------------------------------------------------------
// Mappers
// -----------------------------------------------------------------------------

function toDeliveryItemViewDto(item: DeliveryItemView): DeliveryItemViewDto {
  const result: DeliveryItemViewDto = {
    id: item.id,
    itemId: item.itemId,
    batchId: item.batchId,
    batchNumber: item.batchNumber,
    speciesNameAr: item.speciesNameAr,
    speciesNameFr: item.speciesNameFr,
    locationId: item.locationId,
    locationName: item.locationName,
    qty: item.qty,
    unitPrice: item.unitPrice.toString(),
    returnedQty: item.returnedQty,
  }
  if (item.unitCostSnapshot !== undefined) {
    result.unitCostSnapshot =
      item.unitCostSnapshot !== null ? item.unitCostSnapshot.toString() : null
  }
  return result
}

function toDeliveryDetailDto(detail: DeliveryDetail): DeliveryDetailDto {
  return {
    id: detail.id,
    number: detail.number,
    status: detail.status,
    deliveryDate: detail.deliveryDate,
    recipient: detail.recipient,
    vehicle: detail.vehicle,
    driver: detail.driver,
    notes: detail.notes,
    order: detail.order,
    customer: detail.customer,
    items: detail.items.map(toDeliveryItemViewDto),
    dispatchedAt: detail.dispatchedAt ? detail.dispatchedAt.toISOString() : null,
    dispatchedBy: detail.dispatchedBy,
    dispatchedByName: detail.dispatchedByName,
    receivedAt: detail.receivedAt ? detail.receivedAt.toISOString() : null,
    receivedByName: detail.receivedByName,
    cancelledAt: detail.cancelledAt ? detail.cancelledAt.toISOString() : null,
    cancelReason: detail.cancelReason,
    invoice: detail.invoice,
    pickOptions: detail.pickOptions,
  }
}

function toInvoiceViewDto(inv: InvoiceView): InvoiceViewDto {
  return {
    id: inv.id,
    number: inv.number,
    status: inv.status,
    state: inv.state,
    invoiceDate: inv.invoiceDate,
    dueDate: inv.dueDate,
    paymentTerms: inv.paymentTerms,
    subtotal: inv.subtotal.toString(),
    tvaRateBp: inv.tvaRateBp,
    tvaAmount: inv.tvaAmount.toString(),
    stampAmount: inv.stampAmount.toString(),
    total: inv.total.toString(),
    allocated: inv.allocated.toString(),
    open: inv.open.toString(),
    headerText: inv.headerText,
    customer: inv.customer,
    delivery: inv.delivery,
    orderNumber: inv.orderNumber,
    lines: inv.lines.map((l) => ({
      batchNumber: l.batchNumber,
      speciesNameAr: l.speciesNameAr,
      speciesNameFr: l.speciesNameFr,
      qty: l.qty,
      unitPrice: l.unitPrice.toString(),
      amount: l.amount.toString(),
    })),
    cancelReason: inv.cancelReason,
  }
}

function toCustomerPaymentRowDto(row: CustomerPaymentRow): CustomerPaymentRowDto {
  return {
    id: row.id,
    customerId: row.customerId,
    customerName: row.customerName,
    payDate: row.payDate,
    amount: row.amount.toString(),
    method: row.method,
    reference: row.reference,
    note: row.note,
    reason: row.reason,
    reversesId: row.reversesId,
    reversedById: row.reversedById,
    allocations: row.allocations.map((a) => ({
      invoiceId: a.invoiceId,
      invoiceNumber: a.invoiceNumber,
      amount: a.amount.toString(),
    })),
    unallocated: row.unallocated.toString(),
    createdAt: row.createdAt.toISOString(),
    createdBy: row.createdBy,
    createdByName: row.createdByName,
  }
}

function toReturnViewDto(ret: ReturnView): ReturnViewDto {
  return {
    id: ret.id,
    delivery: ret.delivery,
    customer: ret.customer,
    returnDate: ret.returnDate,
    reason: ret.reason,
    routing: ret.routing,
    creditAmount: ret.creditAmount.toString(),
    items: ret.items.map((it) => {
      const res: ReturnItemDto = {
        id: it.id,
        deliveryItemId: it.deliveryItemId,
        batchNumber: it.batchNumber,
        qty: it.qty,
        locationId: it.locationId,
        locationName: it.locationName,
        unitPrice: it.unitPrice.toString(),
        releasedQty: it.releasedQty,
      }
      if (it.unitCostSnapshot !== undefined) {
        res.unitCostSnapshot =
          it.unitCostSnapshot !== null ? it.unitCostSnapshot.toString() : null
      }
      return res
    }),
    createdAt: ret.createdAt.toISOString(),
  }
}

function toOrderMarginResultDto(res: OrderMarginResult): OrderMarginResultDto {
  return {
    revenue: res.revenue.toString(),
    costOfSales: res.costOfSales.toString(),
    margin: res.margin.toString(),
    lines: res.lines.map((l) => ({
      batchNumber: l.batchNumber,
      soldQty: l.soldQty,
      revenue: l.revenue.toString(),
      costOfSales: l.costOfSales.toString(),
    })),
  }
}

function toQuotePrintDto(
  quote: OrderDetail & { tenantName: string; headerText: string; tvaRateBp: number }
): QuotePrintDto {
  return {
    id: quote.id,
    number: quote.number,
    status: quote.status,
    orderDate: quote.orderDate,
    closedShort: quote.closedShort,
    closeReason: quote.closeReason,
    customer: {
      id: quote.customer.id,
      name: quote.customer.name,
      segment: quote.customer.segment,
      creditLimit:
        quote.customer.creditLimit !== null
          ? quote.customer.creditLimit.toString()
          : null,
      balance: quote.customer.balance.toString(),
    },
    lines: quote.lines.map((l) => ({
      batchId: l.batchId,
      batchNumber: l.batchNumber,
      speciesNameAr: l.speciesNameAr,
      speciesNameFr: l.speciesNameFr,
      qty: l.qty,
      listPrice: l.listPrice !== null ? l.listPrice.toString() : null,
      unitPrice: l.unitPrice.toString(),
      priceNote: l.priceNote,
      amount: l.amount.toString(),
      reservedQty: l.reservedQty,
      dispatchedQty: l.dispatchedQty,
      returnedQty: l.returnedQty,
      remaining: l.remaining,
      available: l.available,
    })),
    total: quote.total.toString(),
    notes: quote.notes,
    tenantName: quote.tenantName,
    headerText: quote.headerText,
    tvaRateBp: quote.tvaRateBp,
  }
}

// -----------------------------------------------------------------------------
// Deliveries Server Functions
// -----------------------------------------------------------------------------

const listDeliveriesInput = z.object({
  status: z
    .enum(["draft", "prepared", "dispatched", "delivered", "cancelled"])
    .optional(),
  orderId: z.string().uuid().optional(),
  customerId: z.string().uuid().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
})

export const listDeliveriesFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listDeliveriesInput.parse(input))
  .handler(async ({ context, data }): Promise<DeliveryListItemDto[]> => {
    try {
      const deliveries = await listDeliveries(context.appDb, context.tenant, data)
      return deliveries
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getDeliveryInput = z.object({
  id: z.string().uuid(),
})

export const getDeliveryFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getDeliveryInput.parse(input))
  .handler(async ({ context, data }): Promise<DeliveryDetailDto> => {
    try {
      const delivery = await getDelivery(context.appDb, context.tenant, data.id)
      return toDeliveryDetailDto(delivery)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const createDeliveryInput = z.object({
  input: z.unknown(),
  requestId: z.string().uuid().optional(),
})

export const createDeliveryFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => createDeliveryInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<DeliveryDetailDto>> =>
      action(async () => {
        const payload =
          typeof data.input === "object" && data.input !== null
            ? { ...data.input, requestId: data.requestId }
            : data.input
        const delivery = await createDelivery(context.appDb, context.tenant, payload)
        return toDeliveryDetailDto(delivery)
      })
  )

const updateDeliveryInput = z.object({
  id: z.string().uuid(),
  input: z.unknown(),
})

export const updateDeliveryFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => updateDeliveryInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<DeliveryDetailDto>> =>
      action(async () => {
        const delivery = await updateDelivery(
          context.appDb,
          context.tenant,
          data.id,
          data.input
        )
        return toDeliveryDetailDto(delivery)
      })
  )

const prepareDeliveryInput = z.object({
  id: z.string().uuid(),
})

export const prepareDeliveryFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => prepareDeliveryInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<DeliveryDetailDto>> =>
      action(async () => {
        const delivery = await prepareDelivery(context.appDb, context.tenant, data.id)
        return toDeliveryDetailDto(delivery)
      })
  )

const dispatchDeliveryInput = z.object({
  id: z.string().uuid(),
  dispatchDate: z.string().optional(),
})

export const dispatchDeliveryFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => dispatchDeliveryInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<DeliveryDetailDto>> =>
      action(async () => {
        const delivery = await dispatchDelivery(
          context.appDb,
          context.tenant,
          data.id,
          { dispatchDate: data.dispatchDate }
        )
        return toDeliveryDetailDto(delivery)
      })
  )

const markDeliveredInput = z.object({
  id: z.string().uuid(),
  receivedByName: z.string().optional(),
})

export const markDeliveredFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => markDeliveredInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<DeliveryDetailDto>> =>
      action(async () => {
        const delivery = await markDelivered(
          context.appDb,
          context.tenant,
          data.id,
          { receivedByName: data.receivedByName }
        )
        return toDeliveryDetailDto(delivery)
      })
  )

const cancelDeliveryInput = z.object({
  id: z.string().uuid(),
  reason: z.string().min(1).max(200),
})

export const cancelDeliveryFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => cancelDeliveryInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<DeliveryDetailDto>> =>
      action(async () => {
        const delivery = await cancelDelivery(
          context.appDb,
          context.tenant,
          data.id,
          { reason: data.reason }
        )
        return toDeliveryDetailDto(delivery)
      })
  )

// -----------------------------------------------------------------------------
// Invoices Server Functions
// -----------------------------------------------------------------------------

const listInvoicesInput = z.object({
  customerId: z.string().uuid().optional(),
  state: z
    .enum(["unpaid", "partially_paid", "paid", "overdue", "cancelled"])
    .optional(),
  from: z.string().optional(),
  to: z.string().optional(),
})

export const listInvoicesFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listInvoicesInput.parse(input))
  .handler(async ({ context, data }): Promise<InvoiceViewDto[]> => {
    try {
      const invoices = await listInvoices(context.appDb, context.tenant, data)
      return invoices.map(toInvoiceViewDto)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getInvoiceInput = z.object({
  id: z.string().uuid(),
})

export const getInvoiceFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getInvoiceInput.parse(input))
  .handler(async ({ context, data }): Promise<InvoiceViewDto> => {
    try {
      const invoice = await getInvoice(context.appDb, context.tenant, data.id)
      return toInvoiceViewDto(invoice)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const issueInvoiceInput = z.object({
  deliveryId: z.string().uuid(),
  invoiceDate: z.string().optional(),
  paymentTerms: z.enum(["cash", "credit"]),
  dueDate: z.string().optional(),
})

export const issueInvoiceFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => issueInvoiceInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<InvoiceViewDto>> =>
      action(async () => {
        const invoice = await issueInvoice(context.appDb, context.tenant, data)
        return toInvoiceViewDto(invoice)
      })
  )

const cancelInvoiceInput = z.object({
  id: z.string().uuid(),
  reason: z.string().min(1).max(200),
})

export const cancelInvoiceFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => cancelInvoiceInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<InvoiceViewDto>> =>
      action(async () => {
        const invoice = await cancelInvoice(
          context.appDb,
          context.tenant,
          data.id,
          { reason: data.reason }
        )
        return toInvoiceViewDto(invoice)
      })
  )

// -----------------------------------------------------------------------------
// Payments Server Functions
// -----------------------------------------------------------------------------

const listPaymentsInput = z.object({
  customerId: z.string().uuid().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
})

export const listPaymentsFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listPaymentsInput.parse(input))
  .handler(async ({ context, data }): Promise<CustomerPaymentRowDto[]> => {
    try {
      const payments = await listCustomerPayments(
        context.appDb,
        context.tenant,
        data
      )
      return payments.map(toCustomerPaymentRowDto)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const previewAllocationInput = z.object({
  customerId: z.string().uuid(),
  amount: z.string(),
})

export const previewAllocationFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => previewAllocationInput.parse(input))
  .handler(async ({ context, data }): Promise<AllocationPreviewDto> => {
    try {
      const res = await previewAllocation(context.appDb, context.tenant, data)
      return {
        allocations: res.allocations.map((a) => ({
          invoiceId: a.invoiceId,
          invoiceNumber: a.invoiceNumber,
          open: a.open.toString(),
          amount: a.amount.toString(),
        })),
        unallocated: res.unallocated.toString(),
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const recordPaymentInput = z.object({
  input: z.unknown(),
  requestId: z.string().uuid().optional(),
})

export const recordPaymentFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => recordPaymentInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<CustomerPaymentRowDto>> =>
      action(async () => {
        const payload =
          typeof data.input === "object" && data.input !== null
            ? { ...data.input, requestId: data.requestId }
            : data.input
        const row = await recordCustomerPayment(
          context.appDb,
          context.tenant,
          payload
        )
        return toCustomerPaymentRowDto(row)
      })
  )

const reversePaymentInput = z.object({
  paymentId: z.string().uuid(),
  reason: z.string().min(1).max(200),
  requestId: z.string().uuid().optional(),
})

export const reversePaymentFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => reversePaymentInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<CustomerPaymentRowDto>> =>
      action(async () => {
        const row = await reverseCustomerPayment(
          context.appDb,
          context.tenant,
          data
        )
        return toCustomerPaymentRowDto(row)
      })
  )

// -----------------------------------------------------------------------------
// Returns Server Functions
// -----------------------------------------------------------------------------

const listReturnsInput = z.object({
  customerId: z.string().uuid().optional(),
  pendingRelease: z.boolean().optional(),
})

export const listReturnsFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listReturnsInput.parse(input))
  .handler(async ({ context, data }): Promise<ReturnViewDto[]> => {
    try {
      const returns = await listReturns(context.appDb, context.tenant, data)
      return returns.map(toReturnViewDto)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getReturnInput = z.object({
  id: z.string().uuid(),
})

export const getReturnFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getReturnInput.parse(input))
  .handler(async ({ context, data }): Promise<ReturnViewDto> => {
    try {
      const ret = await getReturn(context.appDb, context.tenant, data.id)
      return toReturnViewDto(ret)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const createReturnInput = z.object({
  input: z.unknown(),
  requestId: z.string().uuid().optional(),
})

export const createReturnFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => createReturnInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<ReturnViewDto>> =>
      action(async () => {
        const payload =
          typeof data.input === "object" && data.input !== null
            ? { ...data.input, requestId: data.requestId }
            : data.input
        const ret = await createReturn(context.appDb, context.tenant, payload)
        return toReturnViewDto(ret)
      })
  )

const releaseReturnItemInput = z.object({
  returnItemId: z.string().uuid(),
  healthyQty: z.number().int().min(0),
  toLocationId: z.string().uuid(),
  lossCause: z.string().optional(),
  requestId: z.string().uuid().optional(),
})

export const releaseReturnItemFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => releaseReturnItemInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<ReturnViewDto>> =>
      action(async () => {
        const ret = await releaseReturnItem(context.appDb, context.tenant, data)
        return toReturnViewDto(ret)
      })
  )

// -----------------------------------------------------------------------------
// Margin & Print Server Functions
// -----------------------------------------------------------------------------

const getOrderMarginInput = z.object({
  orderId: z.string().uuid(),
})

export const getOrderMarginFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getOrderMarginInput.parse(input))
  .handler(async ({ context, data }): Promise<OrderMarginResultDto> => {
    try {
      const margin = await getOrderMargin(
        context.appDb,
        context.tenant,
        data.orderId
      )
      return toOrderMarginResultDto(margin)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getPrintInput = z.object({
  id: z.string().uuid(),
})

export const getQuotePrintFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getPrintInput.parse(input))
  .handler(async ({ context, data }): Promise<QuotePrintDto> => {
    try {
      const quote = await getQuotePrint(context.appDb, context.tenant, data.id)
      return toQuotePrintDto(quote)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

export const getDeliveryPrintFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getPrintInput.parse(input))
  .handler(async ({ context, data }): Promise<DeliveryPrintDto> => {
    try {
      const print = await getDeliveryPrint(
        context.appDb,
        context.tenant,
        data.id
      )
      return {
        ...toDeliveryDetailDto(print),
        tenantName: print.tenantName,
        headerText: print.headerText,
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

export const getInvoicePrintFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getPrintInput.parse(input))
  .handler(async ({ context, data }): Promise<InvoicePrintDto> => {
    try {
      const print = await getInvoicePrint(context.appDb, context.tenant, data.id)
      return {
        ...toInvoiceViewDto(print),
        tenantName: print.tenantName,
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

// -----------------------------------------------------------------------------
// Form Reference Options Helpers
// -----------------------------------------------------------------------------

export const getCommerceReferenceDataFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .handler(async ({ context }): Promise<CommerceReferenceDataDto> => {
    const hasSalesRead =
      can(context.tenant.permissions, "sales.create") ||
      can(context.tenant.permissions, "delivery.approve") ||
      can(context.tenant.permissions, "reports.view.sales") ||
      can(context.tenant.permissions, "reports.view.finance")

    const custs = hasSalesRead
      ? await listCustomers(context.appDb, context.tenant, {
          active: true,
        })
      : []

    const { locs, returnsGoTo } = await runAsTenant(
      context.appDb,
      context.tenant,
      null,
      async (tx) => {
        const rows = await tx
          .select({
            id: stockLocations.id,
            name: stockLocations.name,
            type: stockLocations.type,
          })
          .from(stockLocations)
          .where(
            and(
              eq(stockLocations.tenantId, context.tenant.tenantId),
              eq(stockLocations.active, true)
            )
          )
          .orderBy(asc(stockLocations.name))
        const policies = await readPolicies(tx)
        const goTo: "quality_review" | "stock" =
          policies["sales.returns_go_to"] === "stock" ? "stock" : "quality_review"
        return { locs: rows, returnsGoTo: goTo }
      }
    )

    return {
      customers: custs.map((c) => ({ id: c.id, name: c.name })),
      locations: locs,
      returnsGoTo,
    }
  })

const getOrderForDeliveryInput = z.object({
  orderId: z.string().uuid(),
})

export type OrderForDeliveryDto = {
  id: string
  number: string
  status: OrderStatus
  customer: { id: string; name: string }
  lines: Array<{
    id: string
    batchId: string
    batchNumber: string
    speciesNameAr: string
    speciesNameFr: string
    qty: number
    dispatchedQty: number
    remaining: number
  }>
  pickOptions: Array<{
    itemId: string
    locationId: string
    locationName: string
    pickable: number
  }>
}

export const getOrderForDeliveryFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getOrderForDeliveryInput.parse(input))
  .handler(async ({ context, data }): Promise<OrderForDeliveryDto> => {
    const order = await getOrder(context.appDb, context.tenant, data.orderId)
    // Build pick options for this order's lines
    const batchIds = [...new Set(order.lines.map((l) => l.batchId))]
    const stockCells =
      batchIds.length > 0
        ? await runAsTenant(context.appDb, context.tenant, null, async (tx) => {
            const { nurseryStock } = await import("@workspace/db")
            return tx
              .select({
                batchId: nurseryStock.batchId,
                locationId: nurseryStock.locationId,
                locationName: stockLocations.name,
                onHand: nurseryStock.onHand,
                reserved: nurseryStock.reserved,
              })
              .from(nurseryStock)
              .innerJoin(
                stockLocations,
                eq(nurseryStock.locationId, stockLocations.id)
              )
              .where(
                and(
                  eq(nurseryStock.tenantId, context.tenant.tenantId),
                  inArray(nurseryStock.batchId, batchIds),
                  eq(stockLocations.active, true),
                  sql`${stockLocations.type} <> 'quarantine'`
                )
              )
          })
        : []

    const pickOptions: OrderForDeliveryDto["pickOptions"] = []
    for (const line of order.lines) {
      const cells = stockCells.filter((c) => c.batchId === line.batchId)
      for (const cell of cells) {
        // pickable: onHand - (reserved - ownReserved)
        const ownRes =
          line.reservations.find((r) => r.locationId === cell.locationId)?.qty ??
          0
        const avail = cell.onHand - (cell.reserved - ownRes)
        if (avail > 0) {
          pickOptions.push({
            itemId: line.id,
            locationId: cell.locationId,
            locationName: cell.locationName,
            pickable: avail,
          })
        }
      }
    }

    return {
      id: order.id,
      number: order.number,
      status: order.status,
      customer: { id: order.customer.id, name: order.customer.name },
      lines: order.lines.map((l) => ({
        id: l.id,
        batchId: l.batchId,
        batchNumber: l.batchNumber,
        speciesNameAr: l.speciesNameAr,
        speciesNameFr: l.speciesNameFr,
        qty: l.qty,
        dispatchedQty: l.dispatchedQty,
        remaining: l.remaining,
      })),
      pickOptions,
    }
  })
