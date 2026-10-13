import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm"

import {
  can,
  COST_SCALE,
  ConflictError,
  formatScaled,
  movementValue,
  NotFoundError,
  parseScaled,
  QTY_SCALE,
  ValidationError,
  allocateTransport,
  canTransition,
  normalizePurchase,
  type BaseUnit,
  type PurchaseStatus,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  materials,
  purchaseItems,
  purchaseReceiptLines,
  purchaseReceipts,
  purchases,
  stockLocations,
  materialLots,
  suppliers,
} from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { readPolicies } from "../settings/policies.ts"
import { checkStockReadPermission } from "../stock/reads.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import { nextDocumentNumber } from "./numbering.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isPurchaseNumberUniqueViolation(error: unknown): boolean {
  if (!isUniqueViolation(error)) return false
  const err = error as { constraint?: string; cause?: { constraint?: string }; message?: string }
  const constraint = err.constraint ?? err.cause?.constraint
  if (constraint === "purchases_tenant_number") return true
  return typeof err.message === "string" && err.message.includes("purchases_tenant_number")
}

export class PurchaseNotDraftError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    status: "errors.purchase.notDraft",
  }
  constructor() {
    super("errors.purchase.notDraft")
  }
}

export class PurchaseInvalidStatusError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    status: "errors.purchase.invalidStatus",
  }
  constructor() {
    super("errors.purchase.invalidStatus")
  }
}

export class PurchaseAlreadyReceivedError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    status: "errors.purchase.alreadyReceived",
  }
  constructor() {
    super("errors.purchase.alreadyReceived")
  }
}

export function canViewFinance(ctx: TenantContext): boolean {
  return can(ctx.permissions, "stock.receive") || can(ctx.permissions, "reports.view.finance")
}

export type ListPurchasesFilter = {
  status?: PurchaseStatus
  supplierId?: string
}

export type PurchaseSummaryRow = {
  id: string
  number: string
  supplierId: string
  supplierName: string
  orderedAt: string
  status: PurchaseStatus
  closedShort: boolean
  itemCount: number
  receivedPct: number
  total: string | null
}

export type PurchaseDetailItem = {
  id: string
  position: number
  materialId: string
  materialName: string
  baseUnit: string
  tracksLots: boolean
  tracksExpiry: boolean
  qty: string
  entryUnit: string
  receivedQty: string
  remainingQty: string
  unitPrice: string | null
  unitCost: string | null
  transportCostMicro: string | null
  lineValue: string | null
}

export type PurchaseDetailReceiptLine = {
  itemId: string
  materialName: string
  qty: string
  locationName: string
  lotCode: string
  isAuto: boolean
}

export type PurchaseDetailReceipt = {
  id: string
  receivedAt: Date
  notes: string | null
  reversedAt: Date | null
  reversalReason: string | null
  lines: PurchaseDetailReceiptLine[]
}

export type PurchaseTotals = {
  itemsValue: string
  transportCost: string
  total: string
}

export type PurchaseDetail = {
  id: string
  number: string
  supplierId: string
  supplierName: string
  orderedAt: string
  supplierInvoiceRef: string | null
  status: PurchaseStatus
  closedShort: boolean
  notes: string | null
  createdAt: Date
  createdBy: string | null
  transportCost: string | null
  items: PurchaseDetailItem[]
  receipts: PurchaseDetailReceipt[]
  totals: PurchaseTotals | null
}

async function loadActiveMaterialsMap(
  tx: Tx,
  input: unknown
): Promise<Map<string, { baseUnit: BaseUnit }>> {
  const materialIds = new Set<string>()
  if (typeof input === "object" && input !== null && !Array.isArray(input)) {
    const rawItems = (input as Record<string, unknown>).items
    if (Array.isArray(rawItems)) {
      for (const item of rawItems) {
        if (typeof item === "object" && item !== null && !Array.isArray(item)) {
          const rawId = (item as Record<string, unknown>).materialId
          if (typeof rawId === "string" && UUID_REGEX.test(rawId.trim())) {
            materialIds.add(rawId.trim().toLowerCase())
          }
        }
      }
    }
  }

  const matRows =
    materialIds.size > 0
      ? await tx
          .select({ id: materials.id, baseUnit: materials.baseUnit, active: materials.active })
          .from(materials)
          .where(inArray(materials.id, Array.from(materialIds)))
      : []

  const materialMap = new Map<string, { baseUnit: BaseUnit }>()
  for (const m of matRows) {
    if (m.active) {
      materialMap.set(m.id, { baseUnit: m.baseUnit as BaseUnit })
    }
  }

  return materialMap
}

/**
 * Freezes transport cost allocation across items for a draft purchase and transitions it to ordered.
 * Can be run standalone (orderPurchase) or as part of receivePurchase with receiveNow.
 */
export async function executeOrderStep(
  tx: Tx,
  _ctx: TenantContext,
  purchase: typeof purchases.$inferSelect,
  items: (typeof purchaseItems.$inferSelect)[]
): Promise<{ updatedItems: (typeof purchaseItems.$inferSelect)[] }> {
  if (!canTransition(purchase.status as PurchaseStatus, "order", false)) {
    throw new PurchaseInvalidStatusError()
  }

  const policies = await readPolicies(tx)
  const includeTransport = policies["costing.include_transport_in_material"]

  let extraCostsMicro: bigint[] = items.map(() => 0n)
  if (includeTransport && purchase.transportCost > 0n) {
    const allocationItems = items.map((it) => {
      const qtyMilli = parseScaled(it.qty, QTY_SCALE)
      const unitCostMicro = parseScaled(it.unitCost, COST_SCALE)
      const valueCentimes = movementValue(qtyMilli, unitCostMicro)
      return { qtyMilli, valueCentimes }
    })
    extraCostsMicro = allocateTransport(allocationItems, purchase.transportCost)
  }

  const updatedItems: (typeof purchaseItems.$inferSelect)[] = []
  for (let i = 0; i < items.length; i++) {
    const it = items[i]
    if (!it) continue
    const extraMicro = extraCostsMicro[i] ?? 0n
    const extraMicroFormatted = formatScaled(extraMicro, COST_SCALE)
    await tx
      .update(purchaseItems)
      .set({ transportCostMicro: extraMicroFormatted })
      .where(eq(purchaseItems.id, it.id))

    updatedItems.push({
      ...it,
      transportCostMicro: extraMicroFormatted,
    })
  }

  await tx
    .update(purchases)
    .set({ status: "ordered" })
    .where(eq(purchases.id, purchase.id))

  return { updatedItems }
}

export async function createPurchase(
  db: Db,
  ctx: TenantContext,
  input: unknown
): Promise<{ id: string; number: string }> {
  return runAsTenant(db, ctx, "stock.receive", async (tx) => {
    const materialsMap = await loadActiveMaterialsMap(tx, input)
    const values = normalizePurchase(input, materialsMap)

    // Validate supplier is visible and active
    const [supplierRow] = await tx
      .select({ id: suppliers.id, active: suppliers.active })
      .from(suppliers)
      .where(eq(suppliers.id, values.supplierId))
    if (!supplierRow || !supplierRow.active) {
      throw new ValidationError({ supplierId: "errors.field.reference" })
    }

    const policies = await readPolicies(tx)
    const pattern = policies["numbering.purchase_format"]
    const dateParts = values.orderedAt.split("-")
    const yearStr = dateParts[0]
    const monthStr = dateParts[1]
    const dayStr = dateParts[2]
    const yearNum = yearStr ? Number(yearStr) : new Date().getFullYear()
    const monthNum = monthStr ? Number(monthStr) - 1 : 0
    const dayNum = dayStr ? Number(dayStr) : 1
    const orderedDate = new Date(yearNum, monthNum, dayNum)

    const number = await nextDocumentNumber(tx, ctx, "purchase", pattern, orderedDate)

    let purchaseRow: typeof purchases.$inferSelect | undefined
    try {
      const [row] = await tx
        .insert(purchases)
        .values({
          tenantId: ctx.tenantId,
          number,
          supplierId: values.supplierId,
          orderedAt: values.orderedAt,
          supplierInvoiceRef: values.supplierInvoiceRef,
          transportCost: values.transportCost,
          status: "draft",
          closedShort: false,
          notes: values.notes,
          createdBy: ctx.userId,
        })
        .returning()
      purchaseRow = row
    } catch (err) {
      if (isPurchaseNumberUniqueViolation(err)) {
        throw new ConflictError("errors.purchase.numberTaken")
      }
      throw err
    }

    if (!purchaseRow) {
      throw new Error("Failed to insert purchase")
    }

    const itemRows = values.items.map((it, idx) => ({
      tenantId: ctx.tenantId,
      purchaseId: purchaseRow.id,
      position: idx + 1,
      materialId: it.materialId,
      qty: formatScaled(it.qtyMilli, QTY_SCALE),
      entryUnit: it.entryUnit,
      unitPrice: it.unitPrice,
      unitCost: formatScaled(it.unitCostMicro, COST_SCALE),
      transportCostMicro: "0.000000",
      receivedQty: "0.000",
    }))

    await tx.insert(purchaseItems).values(itemRows)

    await writeAudit(tx, ctx, {
      action: "purchase.create",
      entityType: "purchases",
      entityId: purchaseRow.id,
      after: auditSnapshot({
        id: purchaseRow.id,
        number,
        supplierId: values.supplierId,
        orderedAt: values.orderedAt,
        itemCount: values.items.length,
      }),
    })

    return { id: purchaseRow.id, number }
  })
}

export async function updatePurchase(
  db: Db,
  ctx: TenantContext,
  id: string,
  input: unknown
): Promise<{ id: string; number: string }> {
  return runAsTenant(db, ctx, "stock.receive", async (tx) => {
    if (!UUID_REGEX.test(id.trim())) {
      throw new NotFoundError("errors.purchase.notFound")
    }

    const [purchase] = await tx
      .select()
      .from(purchases)
      .where(eq(purchases.id, id.trim()))
      .for("update")

    if (!purchase) {
      throw new NotFoundError("errors.purchase.notFound")
    }

    if (purchase.status !== "draft") {
      throw new PurchaseNotDraftError()
    }

    const materialsMap = await loadActiveMaterialsMap(tx, input)
    const values = normalizePurchase(input, materialsMap)

    const newYear = values.orderedAt.split("-")[0]
    const match = /(?:^|[^\d])(19\d{2}|20\d{2})(?:[^\d]|$)/.exec(purchase.number)
    const numberYear = match?.[1] ?? purchase.orderedAt.split("-")[0]
    if (newYear !== numberYear) {
      throw new ValidationError({ orderedAt: "errors.purchase.yearLocked" })
    }

    const [supplierRow] = await tx
      .select({ id: suppliers.id, active: suppliers.active })
      .from(suppliers)
      .where(eq(suppliers.id, values.supplierId))
    if (!supplierRow || !supplierRow.active) {
      throw new ValidationError({ supplierId: "errors.field.reference" })
    }

    await tx
      .update(purchases)
      .set({
        supplierId: values.supplierId,
        orderedAt: values.orderedAt,
        supplierInvoiceRef: values.supplierInvoiceRef,
        transportCost: values.transportCost,
        notes: values.notes,
      })
      .where(eq(purchases.id, purchase.id))

    await tx.delete(purchaseItems).where(eq(purchaseItems.purchaseId, purchase.id))

    const itemRows = values.items.map((it, idx) => ({
      tenantId: ctx.tenantId,
      purchaseId: purchase.id,
      position: idx + 1,
      materialId: it.materialId,
      qty: formatScaled(it.qtyMilli, QTY_SCALE),
      entryUnit: it.entryUnit,
      unitPrice: it.unitPrice,
      unitCost: formatScaled(it.unitCostMicro, COST_SCALE),
      transportCostMicro: "0.000000",
      receivedQty: "0.000",
    }))

    await tx.insert(purchaseItems).values(itemRows)

    await writeAudit(tx, ctx, {
      action: "purchase.update",
      entityType: "purchases",
      entityId: purchase.id,
      before: auditSnapshot({
        supplierId: purchase.supplierId,
        orderedAt: purchase.orderedAt,
        transportCost: String(purchase.transportCost),
      }),
      after: auditSnapshot({
        supplierId: values.supplierId,
        orderedAt: values.orderedAt,
        transportCost: String(values.transportCost),
        itemCount: values.items.length,
      }),
    })

    return { id: purchase.id, number: purchase.number }
  })
}

export async function orderPurchase(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<{ id: string }> {
  return runAsTenant(db, ctx, "stock.receive", async (tx) => {
    if (!UUID_REGEX.test(id.trim())) {
      throw new NotFoundError("errors.purchase.notFound")
    }

    const [purchase] = await tx
      .select()
      .from(purchases)
      .where(eq(purchases.id, id.trim()))
      .for("update")

    if (!purchase) {
      throw new NotFoundError("errors.purchase.notFound")
    }

    const items = await tx
      .select()
      .from(purchaseItems)
      .where(eq(purchaseItems.purchaseId, purchase.id))
      .orderBy(asc(purchaseItems.position))
      .for("update")

    await executeOrderStep(tx, ctx, purchase, items)

    await writeAudit(tx, ctx, {
      action: "purchase.order",
      entityType: "purchases",
      entityId: purchase.id,
      after: auditSnapshot({
        id: purchase.id,
        status: "ordered",
      }),
    })

    return { id: purchase.id }
  })
}

export async function cancelPurchase(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<{ id: string }> {
  return runAsTenant(db, ctx, "stock.receive", async (tx) => {
    if (!UUID_REGEX.test(id.trim())) {
      throw new NotFoundError("errors.purchase.notFound")
    }

    const [purchase] = await tx
      .select()
      .from(purchases)
      .where(eq(purchases.id, id.trim()))
      .for("update")

    if (!purchase) {
      throw new NotFoundError("errors.purchase.notFound")
    }

    const items = await tx
      .select()
      .from(purchaseItems)
      .where(eq(purchaseItems.purchaseId, purchase.id))
      .for("update")

    const existingReceipts = await tx
      .select({ id: purchaseReceipts.id })
      .from(purchaseReceipts)
      .where(
        and(
          eq(purchaseReceipts.purchaseId, purchase.id),
          isNull(purchaseReceipts.reversedAt)
        )
      )
      .limit(1)

    const receivedAny =
      existingReceipts.length > 0 ||
      items.some((it) => parseScaled(it.receivedQty, QTY_SCALE) > 0n)

    if (receivedAny) {
      throw new PurchaseAlreadyReceivedError()
    }

    if (!canTransition(purchase.status as PurchaseStatus, "cancel", false)) {
      throw new PurchaseInvalidStatusError()
    }

    await tx
      .update(purchases)
      .set({ status: "cancelled" })
      .where(eq(purchases.id, purchase.id))

    await writeAudit(tx, ctx, {
      action: "purchase.cancel",
      entityType: "purchases",
      entityId: purchase.id,
      after: auditSnapshot({
        id: purchase.id,
        status: "cancelled",
      }),
    })

    return { id: purchase.id }
  })
}

export async function closeShort(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<{ id: string }> {
  return runAsTenant(db, ctx, "stock.receive", async (tx) => {
    if (!UUID_REGEX.test(id.trim())) {
      throw new NotFoundError("errors.purchase.notFound")
    }

    const [purchase] = await tx
      .select()
      .from(purchases)
      .where(eq(purchases.id, id.trim()))
      .for("update")

    if (!purchase) {
      throw new NotFoundError("errors.purchase.notFound")
    }

    if (!canTransition(purchase.status as PurchaseStatus, "close_short", false)) {
      throw new PurchaseInvalidStatusError()
    }

    await tx
      .update(purchases)
      .set({ status: "received", closedShort: true })
      .where(eq(purchases.id, purchase.id))

    await writeAudit(tx, ctx, {
      action: "purchase.close_short",
      entityType: "purchases",
      entityId: purchase.id,
      after: auditSnapshot({
        id: purchase.id,
        status: "received",
        closedShort: true,
      }),
    })

    return { id: purchase.id }
  })
}

export async function listPurchases(
  db: Db,
  ctx: TenantContext,
  filter?: ListPurchasesFilter
): Promise<PurchaseSummaryRow[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkStockReadPermission(ctx)
    const moneyVisible = canViewFinance(ctx)

    const conditions = []
    if (filter?.status) {
      conditions.push(eq(purchases.status, filter.status))
    }
    if (filter?.supplierId) {
      conditions.push(eq(purchases.supplierId, filter.supplierId))
    }

    const purchaseRows = await tx
      .select({
        id: purchases.id,
        number: purchases.number,
        supplierId: purchases.supplierId,
        supplierName: suppliers.name,
        orderedAt: purchases.orderedAt,
        transportCost: purchases.transportCost,
        status: purchases.status,
        closedShort: purchases.closedShort,
        createdAt: purchases.createdAt,
      })
      .from(purchases)
      .innerJoin(suppliers, eq(purchases.supplierId, suppliers.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(purchases.orderedAt), desc(purchases.createdAt))

    if (purchaseRows.length === 0) {
      return []
    }

    const purchaseIds = purchaseRows.map((p) => p.id)
    const itemRows = await tx
      .select({
        purchaseId: purchaseItems.purchaseId,
        qty: purchaseItems.qty,
        unitCost: purchaseItems.unitCost,
        receivedQty: purchaseItems.receivedQty,
      })
      .from(purchaseItems)
      .where(inArray(purchaseItems.purchaseId, purchaseIds))

    const itemsByPurchase = new Map<string, typeof itemRows>()
    for (const item of itemRows) {
      let list = itemsByPurchase.get(item.purchaseId)
      if (!list) {
        list = []
        itemsByPurchase.set(item.purchaseId, list)
      }
      list.push(item)
    }

    return purchaseRows.map((p) => {
      const items = itemsByPurchase.get(p.id) ?? []
      let sumRatios = 0
      let sumLinesValueCentimes = 0n

      for (const it of items) {
        const qMilli = parseScaled(it.qty, QTY_SCALE)
        const recMilli = parseScaled(it.receivedQty, QTY_SCALE)
        const cMicro = parseScaled(it.unitCost, COST_SCALE)

        const ratio = qMilli > 0n ? Math.min(1, Number(recMilli) / Number(qMilli)) : 0
        sumRatios += ratio
        sumLinesValueCentimes += movementValue(qMilli, cMicro)
      }

      const receivedPct =
        items.length === 0
          ? 0
          : Math.max(0, Math.min(100, Math.floor((sumRatios / items.length) * 100)))

      const total = moneyVisible ? String(sumLinesValueCentimes + p.transportCost) : null

      return {
        id: p.id,
        number: p.number,
        supplierId: p.supplierId,
        supplierName: p.supplierName,
        orderedAt: p.orderedAt,
        status: p.status as PurchaseStatus,
        closedShort: p.closedShort,
        itemCount: items.length,
        receivedPct,
        total,
      }
    })
  })
}

export async function getPurchase(
  db: Db,
  ctx: TenantContext,
  id: string
): Promise<PurchaseDetail> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkStockReadPermission(ctx)
    const moneyVisible = canViewFinance(ctx)

    if (!UUID_REGEX.test(id.trim())) {
      throw new NotFoundError("errors.purchase.notFound")
    }

    const [purchase] = await tx
      .select({
        id: purchases.id,
        number: purchases.number,
        supplierId: purchases.supplierId,
        supplierName: suppliers.name,
        orderedAt: purchases.orderedAt,
        supplierInvoiceRef: purchases.supplierInvoiceRef,
        transportCost: purchases.transportCost,
        status: purchases.status,
        closedShort: purchases.closedShort,
        notes: purchases.notes,
        createdAt: purchases.createdAt,
        createdBy: purchases.createdBy,
      })
      .from(purchases)
      .innerJoin(suppliers, eq(purchases.supplierId, suppliers.id))
      .where(eq(purchases.id, id.trim()))

    if (!purchase) {
      throw new NotFoundError("errors.purchase.notFound")
    }

    const itemRows = await tx
      .select({
        id: purchaseItems.id,
        position: purchaseItems.position,
        materialId: purchaseItems.materialId,
        materialName: materials.name,
        baseUnit: materials.baseUnit,
        tracksLots: materials.tracksLots,
        tracksExpiry: materials.tracksExpiry,
        qty: purchaseItems.qty,
        entryUnit: purchaseItems.entryUnit,
        receivedQty: purchaseItems.receivedQty,
        unitPrice: purchaseItems.unitPrice,
        unitCost: purchaseItems.unitCost,
        transportCostMicro: purchaseItems.transportCostMicro,
      })
      .from(purchaseItems)
      .innerJoin(materials, eq(purchaseItems.materialId, materials.id))
      .where(eq(purchaseItems.purchaseId, purchase.id))
      .orderBy(asc(purchaseItems.position))

    let sumItemsValueCentimes = 0n

    const items: PurchaseDetailItem[] = itemRows.map((it) => {
      const qMilli = parseScaled(it.qty, QTY_SCALE)
      const recMilli = parseScaled(it.receivedQty, QTY_SCALE)
      const remMilli = qMilli - recMilli < 0n ? 0n : qMilli - recMilli
      const cMicro = parseScaled(it.unitCost, COST_SCALE)
      const lineVal = movementValue(qMilli, cMicro)

      sumItemsValueCentimes += lineVal

      return {
        id: it.id,
        position: it.position,
        materialId: it.materialId,
        materialName: it.materialName,
        baseUnit: it.baseUnit,
        tracksLots: it.tracksLots,
        tracksExpiry: it.tracksExpiry,
        qty: it.qty,
        entryUnit: it.entryUnit,
        receivedQty: it.receivedQty,
        remainingQty: formatScaled(remMilli, QTY_SCALE),
        unitPrice: moneyVisible ? String(it.unitPrice) : null,
        unitCost: moneyVisible ? it.unitCost : null,
        transportCostMicro: moneyVisible ? it.transportCostMicro : null,
        lineValue: moneyVisible ? String(lineVal) : null,
      }
    })

    const receiptRows = await tx
      .select()
      .from(purchaseReceipts)
      .where(eq(purchaseReceipts.purchaseId, purchase.id))
      .orderBy(desc(purchaseReceipts.receivedAt), desc(purchaseReceipts.createdAt))

    const receiptIds = receiptRows.map((r) => r.id)
    const lineRows =
      receiptIds.length > 0
        ? await tx
            .select({
              id: purchaseReceiptLines.id,
              receiptId: purchaseReceiptLines.receiptId,
              purchaseItemId: purchaseReceiptLines.purchaseItemId,
              qty: purchaseReceiptLines.qty,
              materialName: materials.name,
              locationName: stockLocations.name,
              lotCode: materialLots.lotCode,
              isAuto: materialLots.isAuto,
            })
            .from(purchaseReceiptLines)
            .innerJoin(purchaseItems, eq(purchaseReceiptLines.purchaseItemId, purchaseItems.id))
            .innerJoin(materials, eq(purchaseItems.materialId, materials.id))
            .innerJoin(stockLocations, eq(purchaseReceiptLines.locationId, stockLocations.id))
            .innerJoin(materialLots, eq(purchaseReceiptLines.lotId, materialLots.id))
            .where(inArray(purchaseReceiptLines.receiptId, receiptIds))
            .orderBy(asc(purchaseReceiptLines.id))
        : []

    const linesByReceipt = new Map<string, PurchaseDetailReceiptLine[]>()
    for (const lr of lineRows) {
      let list = linesByReceipt.get(lr.receiptId)
      if (!list) {
        list = []
        linesByReceipt.set(lr.receiptId, list)
      }
      list.push({
        itemId: lr.purchaseItemId,
        materialName: lr.materialName,
        qty: lr.qty,
        locationName: lr.locationName,
        lotCode: lr.lotCode,
        isAuto: lr.isAuto,
      })
    }

    const receipts: PurchaseDetailReceipt[] = receiptRows.map((r) => ({
      id: r.id,
      receivedAt: r.receivedAt,
      notes: r.notes,
      reversedAt: r.reversedAt,
      reversalReason: r.reversalReason,
      lines: linesByReceipt.get(r.id) ?? [],
    }))

    const totals: PurchaseTotals | null = moneyVisible
      ? {
          itemsValue: String(sumItemsValueCentimes),
          transportCost: String(purchase.transportCost),
          total: String(sumItemsValueCentimes + purchase.transportCost),
        }
      : null

    return {
      id: purchase.id,
      number: purchase.number,
      supplierId: purchase.supplierId,
      supplierName: purchase.supplierName,
      orderedAt: purchase.orderedAt,
      supplierInvoiceRef: purchase.supplierInvoiceRef,
      status: purchase.status as PurchaseStatus,
      closedShort: purchase.closedShort,
      notes: purchase.notes,
      createdAt: purchase.createdAt,
      createdBy: purchase.createdBy,
      transportCost: moneyVisible ? String(purchase.transportCost) : null,
      items,
      receipts,
      totals,
    }
  })
}
