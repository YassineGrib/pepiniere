import { createServerFn } from "@tanstack/react-start"
import { asc, eq } from "drizzle-orm"
import { z } from "zod"

import {
  cancelOrder,
  closeOrderShort,
  confirmOrder,
  createCustomer,
  createOrder,
  getBatchAvailability,
  getCustomer,
  getOrder,
  listCustomers,
  listOrders,
  PermissionDeniedError,
  reserveOrder,
  setCustomerActive,
  suggestLinesFromOldest,
  treeSpecies,
  updateCustomer,
  updateOrder
  
  
  
  
} from "@workspace/db"
import type {CustomerDetail, CustomerRow, OrderDetail, OrderLine} from "@workspace/db";
import type {CustomerSegment, DeliveryStatus, InvoicePayState, OrderStatus} from "@workspace/domain";

import { action  } from "./action"
import type {ActionResult} from "./action";
import { tenantFn } from "./tenant"

// -----------------------------------------------------------------------------
// DTOs
// -----------------------------------------------------------------------------

export type CustomerRowDto = {
  id: string
  name: string
  segment: CustomerSegment
  phone: string | null
  address: string | null
  wilaya: string | null
  taxIds: string | null
  creditLimit: string | null
  notes: string | null
  active: boolean
  createdAt: string
  balance?: string
}

export type CustomerDetailDto = Omit<CustomerRowDto, "balance"> & {
  balance: {
    invoiced: string
    netPaid: string
    credits: string
    balance: string
  }
  invoices: Array<{
    id: string
    number: string
    invoiceDate: string
    dueDate: string
    total: string
    allocated: string
    state: InvoicePayState
  }>
  payments: Array<{
    id: string
    payDate: string
    amount: string
    method: string
    reference: string | null
    reversed: boolean
    isReversal: boolean
  }>
  returns: Array<{
    id: string
    returnDate: string
    deliveryNumber: string
    creditAmount: string
  }>
  orders: Array<{
    id: string
    number: string
    status: OrderStatus
    total: string
  }>
}

export type OrderLineDto = {
  id: string
  position: number
  batchId: string
  batchNumber: string
  speciesId: string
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
  reservations: Array<{ locationId: string; locationName: string; qty: number }>
}

export type OrderDetailDto = {
  id: string
  number: string
  status: OrderStatus
  orderDate: string
  closedShort: boolean
  closeReason: string | null
  customer: {
    id: string
    name: string
    segment: CustomerSegment
    creditLimit: string | null
    balance: string
  }
  lines: OrderLineDto[]
  total: string
  reserveOn: "confirmation" | "manual"
  deliveries: Array<{
    id: string
    number: string
    status: DeliveryStatus
    deliveryDate: string
    qty: number
  }>
  confirmedAt: string | null
  cancelledAt: string | null
  cancelReason: string | null
  notes: string | null
}

export type OrderListRowDto = {
  id: string
  number: string
  status: OrderStatus
  orderDate: string
  customerName: string
  total: string
  qty: number
  dispatched: number
}

export type BatchAvailabilityDto = {
  batchId: string
  batchNumber: string
  speciesId: string
  firstReadyDate: string
  onHand: number
  reserved: number
  available: number
}

export type OldestSuggestionDto = {
  lines: Array<{ batchId: string; batchNumber: string; qty: number }>
  shortfall: number
}

export type SpeciesOptionDto = {
  id: string
  nameAr: string
  nameFr: string
}

// -----------------------------------------------------------------------------
// Mapping Helpers
// -----------------------------------------------------------------------------

function toCustomerRowDto(c: CustomerRow & { balance?: bigint }): CustomerRowDto {
  return {
    id: c.id,
    name: c.name,
    segment: c.segment,
    phone: c.phone,
    address: c.address,
    wilaya: c.wilaya,
    taxIds: c.taxIds,
    creditLimit: c.creditLimit !== null ? c.creditLimit.toString() : null,
    notes: c.notes,
    active: c.active,
    createdAt: c.createdAt.toISOString(),
    balance: c.balance !== undefined ? c.balance.toString() : undefined,
  }
}

function toCustomerDetailDto(d: CustomerDetail): CustomerDetailDto {
  return {
    id: d.id,
    name: d.name,
    segment: d.segment,
    phone: d.phone,
    address: d.address,
    wilaya: d.wilaya,
    taxIds: d.taxIds,
    creditLimit: d.creditLimit !== null ? d.creditLimit.toString() : null,
    notes: d.notes,
    active: d.active,
    createdAt: d.createdAt.toISOString(),
    balance: {
      invoiced: d.balance.invoiced.toString(),
      netPaid: d.balance.netPaid.toString(),
      credits: d.balance.credits.toString(),
      balance: d.balance.balance.toString(),
    },
    invoices: d.invoices.map((inv) => ({
      id: inv.id,
      number: inv.number,
      invoiceDate: inv.invoiceDate,
      dueDate: inv.dueDate,
      total: inv.total.toString(),
      allocated: inv.allocated.toString(),
      state: inv.state,
    })),
    payments: d.payments.map((p) => ({
      id: p.id,
      payDate: p.payDate,
      amount: p.amount.toString(),
      method: p.method,
      reference: p.reference,
      reversed: p.reversed,
      isReversal: p.isReversal,
    })),
    returns: d.returns.map((r) => ({
      id: r.id,
      returnDate: r.returnDate,
      deliveryNumber: r.deliveryNumber,
      creditAmount: r.creditAmount.toString(),
    })),
    orders: d.orders.map((o) => ({
      id: o.id,
      number: o.number,
      status: o.status,
      total: o.total.toString(),
    })),
  }
}

function toOrderLineDto(l: OrderLine): OrderLineDto {
  return {
    id: l.id,
    position: l.position,
    batchId: l.batchId,
    batchNumber: l.batchNumber,
    speciesId: l.speciesId,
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
    reservations: l.reservations.map((r) => ({
      locationId: r.locationId,
      locationName: r.locationName,
      qty: r.qty,
    })),
  }
}

function toOrderDetailDto(o: OrderDetail): OrderDetailDto {
  return {
    id: o.id,
    number: o.number,
    status: o.status,
    orderDate: o.orderDate,
    closedShort: o.closedShort,
    closeReason: o.closeReason,
    customer: {
      id: o.customer.id,
      name: o.customer.name,
      segment: o.customer.segment,
      creditLimit: o.customer.creditLimit !== null ? o.customer.creditLimit.toString() : null,
      balance: o.customer.balance.toString(),
    },
    lines: o.lines.map(toOrderLineDto),
    total: o.total.toString(),
    reserveOn: o.reserveOn,
    deliveries: o.deliveries.map((d) => ({
      id: d.id,
      number: d.number,
      status: d.status,
      deliveryDate: d.deliveryDate,
      qty: d.qty,
    })),
    confirmedAt: o.confirmedAt ? o.confirmedAt.toISOString() : null,
    cancelledAt: o.cancelledAt ? o.cancelledAt.toISOString() : null,
    cancelReason: o.cancelReason,
    notes: o.notes,
  }
}

// -----------------------------------------------------------------------------
// Customers Server Functions
// -----------------------------------------------------------------------------

const listCustomersFilterSchema = z
  .object({
    search: z.string().optional(),
    segment: z.string().optional(),
    active: z.boolean().optional(),
  })
  .optional()

export const listCustomersFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listCustomersFilterSchema.parse(input))
  .handler(async ({ context, data }): Promise<CustomerRowDto[]> => {
    try {
      const rows = await listCustomers(context.appDb, context.tenant, data ?? {})
      return rows.map(toCustomerRowDto)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getCustomerInputSchema = z.object({
  id: z.string().uuid(),
})

export const getCustomerFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getCustomerInputSchema.parse(input))
  .handler(async ({ context, data }): Promise<CustomerDetailDto> => {
    try {
      const detail = await getCustomer(context.appDb, context.tenant, data.id)
      return toCustomerDetailDto(detail)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

export const createCustomerFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => input)
  .handler(
    ({ context, data }): Promise<ActionResult<CustomerRowDto>> =>
      action(async () => {
        const row = await createCustomer(context.appDb, context.tenant, data)
        return toCustomerRowDto(row)
      })
  )

const updateCustomerInputSchema = z.object({
  id: z.string().uuid(),
  input: z.unknown(),
})

export const updateCustomerFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => updateCustomerInputSchema.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<CustomerRowDto>> =>
      action(async () => {
        const row = await updateCustomer(context.appDb, context.tenant, data.id, data.input)
        return toCustomerRowDto(row)
      })
  )

const setCustomerActiveInputSchema = z.object({
  id: z.string().uuid(),
  active: z.boolean(),
})

export const setCustomerActiveFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => setCustomerActiveInputSchema.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<CustomerRowDto>> =>
      action(async () => {
        const row = await setCustomerActive(context.appDb, context.tenant, data.id, data.active)
        return toCustomerRowDto(row)
      })
  )

// -----------------------------------------------------------------------------
// Orders Server Functions
// -----------------------------------------------------------------------------

const listOrdersFilterSchema = z
  .object({
    status: z.enum(["draft", "confirmed", "partially_delivered", "delivered", "cancelled"]).optional(),
    customerId: z.string().uuid().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
  })
  .optional()

export const listOrdersFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listOrdersFilterSchema.parse(input))
  .handler(async ({ context, data }): Promise<OrderListRowDto[]> => {
    try {
      const rows = await listOrders(context.appDb, context.tenant, data ?? {})
      return rows.map((r) => ({
        id: r.id,
        number: r.number,
        status: r.status,
        orderDate: r.orderDate,
        customerName: r.customerName,
        total: r.total.toString(),
        qty: r.qty,
        dispatched: r.dispatched,
      }))
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getOrderInputSchema = z.object({
  id: z.string().uuid(),
})

export const getOrderFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getOrderInputSchema.parse(input))
  .handler(async ({ context, data }): Promise<OrderDetailDto> => {
    try {
      const order = await getOrder(context.appDb, context.tenant, data.id)
      return toOrderDetailDto(order)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

export const createOrderFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => input)
  .handler(
    ({ context, data }): Promise<ActionResult<OrderDetailDto>> =>
      action(async () => {
        const order = await createOrder(context.appDb, context.tenant, data)
        return toOrderDetailDto(order)
      })
  )

const updateOrderInputSchema = z.object({
  id: z.string().uuid(),
  input: z.unknown(),
})

export const updateOrderFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => updateOrderInputSchema.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<OrderDetailDto>> =>
      action(async () => {
        const order = await updateOrder(context.appDb, context.tenant, data.id, data.input)
        return toOrderDetailDto(order)
      })
  )

const confirmOrderInputSchema = z.object({
  id: z.string().uuid(),
  acknowledgeCreditLimit: z.boolean().optional(),
})

export const confirmOrderFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => confirmOrderInputSchema.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<OrderDetailDto>> =>
      action(async () => {
        const order = await confirmOrder(context.appDb, context.tenant, data.id, {
          acknowledgeCreditLimit: data.acknowledgeCreditLimit,
        })
        return toOrderDetailDto(order)
      })
  )

const reserveOrderInputSchema = z.object({
  id: z.string().uuid(),
})

export const reserveOrderFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => reserveOrderInputSchema.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<OrderDetailDto>> =>
      action(async () => {
        const order = await reserveOrder(context.appDb, context.tenant, data.id)
        return toOrderDetailDto(order)
      })
  )

const cancelOrderInputSchema = z.object({
  id: z.string().uuid(),
  reason: z.string().min(1).max(200),
})

export const cancelOrderFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => cancelOrderInputSchema.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<OrderDetailDto>> =>
      action(async () => {
        const order = await cancelOrder(context.appDb, context.tenant, data.id, {
          reason: data.reason,
        })
        return toOrderDetailDto(order)
      })
  )

const closeOrderShortInputSchema = z.object({
  id: z.string().uuid(),
  reason: z.string().min(1).max(200),
})

export const closeOrderShortFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => closeOrderShortInputSchema.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<OrderDetailDto>> =>
      action(async () => {
        const order = await closeOrderShort(context.appDb, context.tenant, data.id, {
          reason: data.reason,
        })
        return toOrderDetailDto(order)
      })
  )

const suggestLinesInputSchema = z.object({
  speciesId: z.string().uuid(),
  qty: z.number().int().positive(),
})

export const suggestLinesFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => suggestLinesInputSchema.parse(input))
  .handler(async ({ context, data }): Promise<OldestSuggestionDto> => {
    try {
      return await suggestLinesFromOldest(context.appDb, context.tenant, data)
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const batchAvailabilityInputSchema = z
  .object({
    speciesId: z.string().uuid().optional(),
  })
  .optional()

export const batchAvailabilityFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => batchAvailabilityInputSchema.parse(input))
  .handler(async ({ context, data }): Promise<BatchAvailabilityDto[]> => {
    try {
      return await getBatchAvailability(context.appDb, context.tenant, data ?? {})
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

export const listSpeciesFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .handler(async ({ context }): Promise<SpeciesOptionDto[]> => {
    try {
      const rows = await context.appDb
        .select({
          id: treeSpecies.id,
          nameAr: treeSpecies.nameAr,
          nameFr: treeSpecies.nameFr,
        })
        .from(treeSpecies)
        .where(eq(treeSpecies.tenantId, context.tenant.tenantId))
        .orderBy(asc(treeSpecies.nameFr))
      return rows
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })
