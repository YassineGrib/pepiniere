import { and, asc, eq, inArray } from "drizzle-orm"

import {
  COST_SCALE,
  ConflictError,
  entryQtyToMilli,
  formatScaled,
  NotFoundError,
  parseScaled,
  QTY_SCALE,
  ValidationError,
  type BaseUnit,
  type PurchaseStatus,
  type Unit,
} from "@workspace/domain"

import type { Db } from "../client.ts"
import { writeAudit } from "../audit.ts"
import {
  materials,
  purchaseItems,
  purchaseReceiptLines,
  purchaseReceipts,
  purchases,
  stockMovements,
} from "../schema.ts"
import { auditSnapshot, isUniqueViolation } from "../settings/audit-snapshot.ts"
import { postStock, reverseStock } from "../stock/posting.ts"
import { runAsTenant, type TenantContext } from "../tenant.ts"
import {
  executeOrderStep,
  PurchaseInvalidStatusError,
} from "./repository.ts"

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function isReceiptIdempotencyUniqueViolation(error: unknown): boolean {
  if (!isUniqueViolation(error)) return false
  const err = error as { constraint?: string; cause?: { constraint?: string }; message?: string }
  const constraint = err.constraint ?? err.cause?.constraint
  if (constraint === "purchase_receipts_idempotency") return true
  return typeof err.message === "string" && err.message.includes("purchase_receipts_idempotency")
}

export class ReceiptAlreadyReversedError extends ConflictError {
  readonly fieldErrors: Record<string, string> = {
    receipt: "errors.stock.alreadyReversed",
  }
  constructor() {
    super("errors.stock.alreadyReversed")
  }
}

export type ReceivePurchaseLineInput = {
  purchaseItemId: string
  qty: string | number
  unit?: string
  locationId: string
  lotCode?: string
  expiryDate?: string
  germinationPct?: number
}

export type ReceivePurchaseInput = {
  idempotencyKey: string
  receiveNow?: boolean
  notes?: string | null
  lines: ReceivePurchaseLineInput[]
}

export type ReceivePurchaseResult = {
  id: string
  replayed: boolean
}

function validateIdempotencyKey(key: unknown): string {
  if (key === undefined || key === null || (typeof key === "string" && key.trim() === "")) {
    throw new ValidationError({ idempotencyKey: "errors.field.required" })
  }
  if (typeof key !== "string" || key.trim().length > 100) {
    throw new ValidationError({ idempotencyKey: "errors.field.range" })
  }
  return key.trim()
}

export async function receivePurchase(
  db: Db,
  ctx: TenantContext,
  id: string,
  input: ReceivePurchaseInput
): Promise<ReceivePurchaseResult> {
  const idempotencyKey = validateIdempotencyKey(input.idempotencyKey)

  try {
    return await runAsTenant(db, ctx, "stock.receive", async (tx) => {
      // 1. Idempotency check: if receipt exists with this key, verify purchaseId and return it
      const [existingReceipt] = await tx
        .select({ id: purchaseReceipts.id, purchaseId: purchaseReceipts.purchaseId })
        .from(purchaseReceipts)
        .where(
          and(
            eq(purchaseReceipts.tenantId, ctx.tenantId),
            eq(purchaseReceipts.idempotencyKey, idempotencyKey)
          )
        )

      if (existingReceipt) {
        if (existingReceipt.purchaseId !== id.trim()) {
          throw new ValidationError({ idempotencyKey: "errors.purchase.idempotencyMismatch" })
        }
        return { id: existingReceipt.id, replayed: true }
      }

      if (!UUID_REGEX.test(id.trim())) {
        throw new NotFoundError("errors.purchase.notFound")
      }

      // 2. Lock purchase FOR UPDATE, then items FOR UPDATE ordered by position
      const [purchase] = await tx
        .select()
        .from(purchases)
        .where(eq(purchases.id, id.trim()))
        .for("update")

      if (!purchase) {
        throw new NotFoundError("errors.purchase.notFound")
      }

      // After locking purchase FOR UPDATE, look the key up AGAIN
      const [lockedReceipt] = await tx
        .select({ id: purchaseReceipts.id, purchaseId: purchaseReceipts.purchaseId })
        .from(purchaseReceipts)
        .where(
          and(
            eq(purchaseReceipts.tenantId, ctx.tenantId),
            eq(purchaseReceipts.idempotencyKey, idempotencyKey)
          )
        )

      if (lockedReceipt) {
        if (lockedReceipt.purchaseId !== purchase.id) {
          throw new ValidationError({ idempotencyKey: "errors.purchase.idempotencyMismatch" })
        }
        return { id: lockedReceipt.id, replayed: true }
      }

      let items = await tx
        .select()
        .from(purchaseItems)
        .where(eq(purchaseItems.purchaseId, purchase.id))
        .orderBy(asc(purchaseItems.position))
        .for("update")

      if (purchase.status === "draft") {
        if (input.receiveNow) {
          const { updatedItems } = await executeOrderStep(tx, ctx, purchase, items)
          items = updatedItems
          purchase.status = "ordered"

          await writeAudit(tx, ctx, {
            action: "purchase.order",
            entityType: "purchases",
            entityId: purchase.id,
            after: auditSnapshot({
              id: purchase.id,
              status: "ordered",
            }),
          })
        } else {
          throw new PurchaseInvalidStatusError()
        }
      } else if (purchase.status !== "ordered" && purchase.status !== "partially_received") {
        throw new PurchaseInvalidStatusError()
      }

    // 3. Per line validation
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new ValidationError({ lines: "errors.purchase.noItems" })
    }

    const itemMap = new Map(items.map((it) => [it.id, it]))

    const matIds = [...new Set(items.map((it) => it.materialId))]
    const matRows = await tx.select().from(materials).where(inArray(materials.id, matIds))
    const materialMap = new Map(matRows.map((m) => [m.id, m]))

    const lineErrors: Record<string, string> = {}
    const requestReceivedMilliByItem = new Map<string, bigint>()

    type ValidLine = {
      originalIndex: number
      item: typeof purchaseItems.$inferSelect
      qtyMilli: bigint
      locationId: string
      lotCode?: string
      expiryDate?: string
      germinationPct?: number
    }
    const validLines: ValidLine[] = []

    for (let i = 0; i < input.lines.length; i++) {
      const rawLine = input.lines[i]
      if (typeof rawLine !== "object" || rawLine === null || Array.isArray(rawLine)) {
        lineErrors[`lines.${i}.form`] = "errors.validation"
        continue
      }

      const item = rawLine.purchaseItemId ? itemMap.get(rawLine.purchaseItemId) : undefined
      if (!item) {
        lineErrors[`lines.${i}.purchaseItemId`] = "errors.field.reference"
        continue
      }

      const mat = materialMap.get(item.materialId)
      if (!mat) {
        lineErrors[`lines.${i}.purchaseItemId`] = "errors.field.reference"
        continue
      }

      const rawQty = rawLine.qty
      if (rawQty === undefined || rawQty === null || String(rawQty).trim() === "") {
        lineErrors[`lines.${i}.qty`] = "errors.field.required"
        continue
      }

      const entryUnit = (rawLine.unit ? String(rawLine.unit).trim() : item.entryUnit) as Unit

      let qtyMilli: bigint
      try {
        qtyMilli = entryQtyToMilli(String(rawQty), entryUnit, mat.baseUnit as BaseUnit)
      } catch (err) {
        if (err instanceof ValidationError) {
          for (const [k, v] of Object.entries(err.fieldErrors)) {
            lineErrors[`lines.${i}.${k}`] = v
          }
        } else {
          lineErrors[`lines.${i}.qty`] = "errors.field.number"
        }
        continue
      }

      if (qtyMilli < 0n) {
        lineErrors[`lines.${i}.qty`] = "errors.field.range"
        continue
      }

      if (qtyMilli === 0n) {
        // Skipped line
        continue
      }

      const itemOrderedMilli = parseScaled(item.qty, QTY_SCALE)
      const itemReceivedMilli = parseScaled(item.receivedQty, QTY_SCALE)
      const alreadyInThisRequest = requestReceivedMilliByItem.get(item.id) ?? 0n
      const remainingMilli = itemOrderedMilli - itemReceivedMilli - alreadyInThisRequest

      if (qtyMilli > remainingMilli) {
        throw new ValidationError(
          { [`lines.${i}.qty`]: "errors.purchase.overReceipt" },
          { remaining: formatScaled(remainingMilli, 3) }
        )
      }

      requestReceivedMilliByItem.set(item.id, alreadyInThisRequest + qtyMilli)

      validLines.push({
        originalIndex: i,
        item,
        qtyMilli,
        locationId: rawLine.locationId,
        lotCode: rawLine.lotCode,
        expiryDate: rawLine.expiryDate,
        germinationPct: rawLine.germinationPct,
      })
    }

    if (Object.keys(lineErrors).length > 0) {
      throw new ValidationError(lineErrors)
    }

    if (validLines.length === 0) {
      throw new ValidationError({ lines: "errors.purchase.noItems" })
    }

    // 4. Call postStock
    const receiptId = crypto.randomUUID()
    const postStockLines = validLines.map((vl) => {
      const unitCostMicro = parseScaled(vl.item.unitCost, COST_SCALE)
      const transportCostMicro = parseScaled(vl.item.transportCostMicro, COST_SCALE)
      const costMicro = unitCostMicro + transportCostMicro

      return {
        materialId: vl.item.materialId,
        locationId: vl.locationId,
        qtyMilli: vl.qtyMilli,
        costMicro,
        lotCode: vl.lotCode,
        expiryDate: vl.expiryDate,
        germinationPct: vl.germinationPct,
        supplierId: purchase.supplierId,
      }
    })

    let postResult: Awaited<ReturnType<typeof postStock>>
    try {
      postResult = await postStock(
        db,
        ctx,
        {
          kind: "receipt",
          idempotencyKey: `receipt:${idempotencyKey}`,
          refType: "purchase_receipt",
          refId: receiptId,
          lines: postStockLines,
        },
        tx
      )
    } catch (err) {
      if (err instanceof ValidationError) {
        const remapped: Record<string, string> = {}
        for (const [k, v] of Object.entries(err.fieldErrors)) {
          const match = /^lines\.(\d+)\.(.+)$/.exec(k)
          if (match && match[1] && match[2]) {
            const postIdx = Number(match[1])
            const origLine = validLines[postIdx]
            const origIdx = origLine ? origLine.originalIndex : postIdx
            remapped[`lines.${origIdx}.${match[2]}`] = v
          } else {
            remapped[k] = v
          }
        }
        throw new ValidationError(remapped, err.params)
      }
      throw err
    }

    // 5. Insert purchaseReceipts + lines, update received_qty & status
    const movementRows = await tx
      .select({
        id: stockMovements.id,
        lotId: stockMovements.lotId,
      })
      .from(stockMovements)
      .where(inArray(stockMovements.id, postResult.movementIds))

    const mvMap = new Map(movementRows.map((m) => [m.id, m.lotId]))

    const receivedAtDate = new Date()

    await tx.insert(purchaseReceipts).values({
      id: receiptId,
      tenantId: ctx.tenantId,
      purchaseId: purchase.id,
      receivedAt: receivedAtDate,
      notes: input.notes ?? null,
      idempotencyKey,
      movementGroupId: postResult.groupId,
      createdBy: ctx.userId,
    })

    const receiptLinesToInsert = validLines.map((vl, i) => {
      const lineResult = postResult.lines[i]
      if (!lineResult || lineResult.movementIds.length !== 1) {
        throw new Error(
          `Expected exactly one movement for receipt line ${i}, got ${lineResult?.movementIds.length ?? 0}`
        )
      }
      const mvId = lineResult.movementIds[0]
      if (!mvId) throw new Error("Missing movement id from postStock")
      const lotId = mvMap.get(mvId)
      if (!lotId) throw new Error("Missing lot id for posted movement")

      return {
        tenantId: ctx.tenantId,
        receiptId,
        purchaseItemId: vl.item.id,
        qty: formatScaled(vl.qtyMilli, QTY_SCALE),
        locationId: vl.locationId,
        lotId,
        movementId: mvId,
      }
    })

    await tx.insert(purchaseReceiptLines).values(receiptLinesToInsert)

    // Update received_qty per item
    for (const [itemId, addedMilli] of requestReceivedMilliByItem.entries()) {
      const item = itemMap.get(itemId)
      if (!item) continue
      const currentRecMilli = parseScaled(item.receivedQty, QTY_SCALE)
      const nextRecMilli = currentRecMilli + addedMilli
      const nextRecStr = formatScaled(nextRecMilli, QTY_SCALE)

      await tx
        .update(purchaseItems)
        .set({ receivedQty: nextRecStr })
        .where(eq(purchaseItems.id, itemId))

      item.receivedQty = nextRecStr
    }

    // Status transition: received when every item fully received, else partially_received
    const allFullyReceived = items.every((it) => {
      const ordMilli = parseScaled(it.qty, QTY_SCALE)
      const recMilli = parseScaled(it.receivedQty, QTY_SCALE)
      return recMilli >= ordMilli
    })
    const nextStatus: PurchaseStatus = allFullyReceived ? "received" : "partially_received"

    await tx
      .update(purchases)
      .set({ status: nextStatus })
      .where(eq(purchases.id, purchase.id))

    await writeAudit(tx, ctx, {
      action: "purchase.receive",
      entityType: "purchase_receipts",
      entityId: receiptId,
      after: auditSnapshot({
        id: receiptId,
        purchaseId: purchase.id,
        status: nextStatus,
        movementGroupId: postResult.groupId,
        lineCount: receiptLinesToInsert.length,
      }),
    })

    return { id: receiptId, replayed: false }
  })
  } catch (err) {
    if (isReceiptIdempotencyUniqueViolation(err)) {
      const [replayed] = await runAsTenant(db, ctx, "stock.receive", async (tx) =>
        tx
          .select({ id: purchaseReceipts.id, purchaseId: purchaseReceipts.purchaseId })
          .from(purchaseReceipts)
          .where(
            and(
              eq(purchaseReceipts.tenantId, ctx.tenantId),
              eq(purchaseReceipts.idempotencyKey, idempotencyKey)
            )
          )
      )
      if (replayed) {
        if (replayed.purchaseId !== id.trim()) {
          throw new ValidationError({ idempotencyKey: "errors.purchase.idempotencyMismatch" })
        }
        return { id: replayed.id, replayed: true }
      }
    }
    throw err
  }
}

export async function reverseReceipt(
  db: Db,
  ctx: TenantContext,
  receiptId: string,
  reason: string
): Promise<{ id: string }> {
  if (reason === undefined || reason === null || (typeof reason === "string" && reason.trim() === "")) {
    throw new ValidationError({ reason: "errors.field.required" })
  }
  if (typeof reason !== "string" || reason.trim().length > 200) {
    throw new ValidationError({ reason: "errors.field.range" })
  }
  const cleanReason = reason.trim()

  return runAsTenant(db, ctx, "stock.receive", async (tx) => {
    if (!UUID_REGEX.test(receiptId.trim())) {
      throw new NotFoundError("errors.purchase.receiptNotFound")
    }

    const [receipt] = await tx
      .select()
      .from(purchaseReceipts)
      .where(eq(purchaseReceipts.id, receiptId.trim()))
      .for("update")

    if (!receipt) {
      throw new NotFoundError("errors.purchase.receiptNotFound")
    }

    if (receipt.reversedAt) {
      throw new ConflictError("errors.stock.alreadyReversed")
    }

    const [purchase] = await tx
      .select()
      .from(purchases)
      .where(eq(purchases.id, receipt.purchaseId))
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

    const rLines = await tx
      .select()
      .from(purchaseReceiptLines)
      .where(eq(purchaseReceiptLines.receiptId, receipt.id))

    if (rLines.length === 0) {
      throw new Error("Corrupted receipt: no lines found")
    }

    const firstMovementId = rLines[0]?.movementId
    if (!firstMovementId) {
      throw new Error("Corrupted receipt line: no movementId")
    }

    // Call reverseStock on any movement of movement_group_id
    // If negativity check fails, ValidationError({ movementId: "errors.stock.insufficient" }) propagates
    const { groupId: reversalGroupId } = await reverseStock(
      db,
      ctx,
      firstMovementId,
      cleanReason,
      tx
    )

    const now = new Date()
    await tx
      .update(purchaseReceipts)
      .set({
        reversedAt: now,
        reversalGroupId,
        reversalReason: cleanReason,
      })
      .where(eq(purchaseReceipts.id, receipt.id))

    // Lower received_qty per item
    for (const rl of rLines) {
      const item = items.find((it) => it.id === rl.purchaseItemId)
      if (item) {
        const lineQtyMilli = parseScaled(rl.qty, QTY_SCALE)
        const curMilli = parseScaled(item.receivedQty, QTY_SCALE)
        const nextMilli = curMilli - lineQtyMilli < 0n ? 0n : curMilli - lineQtyMilli
        const nextStr = formatScaled(nextMilli, QTY_SCALE)

        await tx
          .update(purchaseItems)
          .set({ receivedQty: nextStr })
          .where(eq(purchaseItems.id, item.id))

        item.receivedQty = nextStr
      }
    }

    // Recompute status
    const totalReceivedMilli = items.reduce(
      (sum, it) => sum + parseScaled(it.receivedQty, QTY_SCALE),
      0n
    )

    let nextStatus: PurchaseStatus
    if (totalReceivedMilli === 0n) {
      nextStatus = "ordered"
    } else {
      const allReceived = items.every(
        (it) => parseScaled(it.receivedQty, QTY_SCALE) >= parseScaled(it.qty, QTY_SCALE)
      )
      nextStatus = allReceived ? "received" : "partially_received"
    }

    await tx
      .update(purchases)
      .set({
        status: nextStatus,
        closedShort: false,
      })
      .where(eq(purchases.id, purchase.id))

    await writeAudit(tx, ctx, {
      action: "purchase.reverse_receipt",
      entityType: "purchase_receipts",
      entityId: receipt.id,
      after: auditSnapshot({
        id: receipt.id,
        purchaseId: purchase.id,
        status: nextStatus,
        reversalGroupId,
        reversalReason: cleanReason,
      }),
    })

    return { id: receipt.id }
  })
}
