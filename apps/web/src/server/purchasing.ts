import { createServerFn } from "@tanstack/react-start"
import { asc, eq } from "drizzle-orm"
import { z } from "zod"

import {
  cancelPurchase,
  closeShort,
  createPurchase,
  getPurchase,
  listPurchases,
  orderPurchase,
  receivePurchase,
  readPolicies,
  reverseReceipt,
  updatePurchase,
  materials,
  stockLocations,
  suppliers,
  PermissionDeniedError,
  runAsTenant
  
  
  
  
  
  
} from "@workspace/db"
import type {PurchaseDetailItem, PurchaseDetailReceiptLine, PurchaseSummaryRow, PurchaseTotals, ReceivePurchaseInput, ReceivePurchaseResult} from "@workspace/db";
import { can, PURCHASE_STATUSES   } from "@workspace/domain"
import type {BaseUnit, PurchaseStatus} from "@workspace/domain";

import { action  } from "./action"
import type {ActionResult} from "./action";
import { tenantFn } from "./tenant"

export type { ActionResult }

export type PurchaseSummaryRowDto = PurchaseSummaryRow

export type PurchaseDetailItemDto = Omit<PurchaseDetailItem, "baseUnit"> & {
  baseUnit: BaseUnit
}

export type PurchaseDetailReceiptDto = {
  id: string
  receivedAt: string
  notes: string | null
  reversedAt: string | null
  reversalReason: string | null
  lines: PurchaseDetailReceiptLine[]
}

export type PurchaseDetailDto = {
  id: string
  number: string
  supplierId: string
  supplierName: string
  orderedAt: string
  supplierInvoiceRef: string | null
  status: PurchaseStatus
  closedShort: boolean
  notes: string | null
  createdAt: string
  createdBy: string | null
  transportCost: string | null
  items: PurchaseDetailItemDto[]
  receipts: PurchaseDetailReceiptDto[]
  totals: PurchaseTotals | null
}

export type PurchaseFormSupplierOption = {
  id: string
  name: string
}

export type PurchaseFormMaterialOption = {
  id: string
  name: string
  baseUnit: BaseUnit
  tracksLots: boolean
  tracksExpiry: boolean
}

export type PurchaseFormLocationOption = {
  id: string
  name: string
  type: string
}

export type PurchaseFormOptions = {
  suppliers: PurchaseFormSupplierOption[]
  materials: PurchaseFormMaterialOption[]
  locations: PurchaseFormLocationOption[]
  weightUnit: "ton" | "kg"
  includeTransportInMaterial: boolean
}

function isBaseUnit(value: unknown): value is BaseUnit {
  return value === "g" || value === "ml" || value === "unit"
}

const getPurchasesInput = z
  .object({
    status: z.enum(PURCHASE_STATUSES).optional(),
    supplierId: z.string().uuid().optional(),
  })
  .optional()

export const getPurchases = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getPurchasesInput.parse(input))
  .handler(async ({ context, data }): Promise<{ rows: PurchaseSummaryRowDto[] }> => {
    try {
      const rows = await listPurchases(
        context.appDb,
        context.tenant,
        data
          ? {
              status: data.status,
              supplierId: data.supplierId,
            }
          : undefined
      )
      return { rows }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getPurchaseDetailInput = z.object({
  id: z.string().uuid(),
})

export const getPurchaseDetail = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getPurchaseDetailInput.parse(input))
  .handler(async ({ context, data }): Promise<{ detail: PurchaseDetailDto }> => {
    try {
      const detail = await getPurchase(context.appDb, context.tenant, data.id)
      return {
        detail: {
          ...detail,
          createdAt: detail.createdAt.toISOString(),
          items: detail.items.map((it) => ({
            ...it,
            baseUnit: isBaseUnit(it.baseUnit) ? it.baseUnit : "unit",
          })),
          receipts: detail.receipts.map((r) => ({
            ...r,
            receivedAt: r.receivedAt.toISOString(),
            reversedAt: r.reversedAt ? r.reversedAt.toISOString() : null,
          })),
        },
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getPurchaseFormOptionsInput = z.object({}).optional()

export const getPurchaseFormOptions = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getPurchaseFormOptionsInput.parse(input))
  .handler(async ({ context }): Promise<PurchaseFormOptions> => {
    const hasPermission =
      can(context.tenant.permissions, "stock.receive") ||
      can(context.tenant.permissions, "stock.issue") ||
      can(context.tenant.permissions, "stock.adjust") ||
      can(context.tenant.permissions, "reports.view.stock") ||
      can(context.tenant.permissions, "reports.view.finance")

    if (!hasPermission) {
      throw new Error("errors.permission")
    }

    return runAsTenant(context.appDb, context.tenant, null, async (tx) => {
      const supplierRows = await tx
        .select({
          id: suppliers.id,
          name: suppliers.name,
        })
        .from(suppliers)
        .where(eq(suppliers.active, true))
        .orderBy(asc(suppliers.name))

      const materialRows = await tx
        .select({
          id: materials.id,
          name: materials.name,
          baseUnit: materials.baseUnit,
          tracksLots: materials.tracksLots,
          tracksExpiry: materials.tracksExpiry,
        })
        .from(materials)
        .where(eq(materials.active, true))
        .orderBy(asc(materials.name))

      const locationRows = await tx
        .select({
          id: stockLocations.id,
          name: stockLocations.name,
          type: stockLocations.type,
        })
        .from(stockLocations)
        .where(eq(stockLocations.active, true))
        .orderBy(asc(stockLocations.name))

      const policies = await readPolicies(tx)
      const weightUnit = (policies["display.weight_unit"] === "kg" ? "kg" : "ton")
      const includeTransportInMaterial = Boolean(policies["costing.include_transport_in_material"])

      return {
        suppliers: supplierRows,
        materials: materialRows.map((m) => ({
          id: m.id,
          name: m.name,
          baseUnit: isBaseUnit(m.baseUnit) ? m.baseUnit : "unit",
          tracksLots: m.tracksLots,
          tracksExpiry: m.tracksExpiry,
        })),
        locations: locationRows,
        weightUnit,
        includeTransportInMaterial,
      }
    })
  })

const createPurchaseInput = z.object({
  input: z.unknown(),
})

export const createPurchaseFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => createPurchaseInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string; number: string }>> =>
      action(async () => {
        return await createPurchase(context.appDb, context.tenant, data.input)
      })
  )

const updatePurchaseInput = z.object({
  id: z.string().uuid(),
  input: z.unknown(),
})

export const updatePurchaseFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => updatePurchaseInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string; number: string }>> =>
      action(async () => {
        return await updatePurchase(context.appDb, context.tenant, data.id, data.input)
      })
  )

const idOnlyInput = z.object({
  id: z.string().uuid(),
})

export const orderPurchaseFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => idOnlyInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string }>> =>
      action(async () => {
        return await orderPurchase(context.appDb, context.tenant, data.id)
      })
  )

export const cancelPurchaseFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => idOnlyInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string }>> =>
      action(async () => {
        return await cancelPurchase(context.appDb, context.tenant, data.id)
      })
  )

export const closeShortFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => idOnlyInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string }>> =>
      action(async () => {
        return await closeShort(context.appDb, context.tenant, data.id)
      })
  )

const receivePurchaseServerInput = z.object({
  id: z.string().uuid(),
  input: z.unknown(),
})

export const receivePurchaseFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => receivePurchaseServerInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<ReceivePurchaseResult>> =>
      action(async () => {
        let sanitizedInput = data.input
        if (typeof data.input === "object" && data.input !== null) {
          const { receivedAt: _unused, ...rest } = data.input as Record<string, unknown>
          sanitizedInput = rest
        }
        return await receivePurchase(
          context.appDb,
          context.tenant,
          data.id,
          sanitizedInput as ReceivePurchaseInput
        )
      })
  )

const reverseReceiptServerInput = z.object({
  receiptId: z.string().uuid(),
  reason: z.string().min(1).max(200),
})

export const reverseReceiptFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => reverseReceiptServerInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string }>> =>
      action(async () => {
        return await reverseReceipt(
          context.appDb,
          context.tenant,
          data.receiptId,
          data.reason
        )
      })
  )
