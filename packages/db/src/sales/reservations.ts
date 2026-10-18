import { and, asc, eq, inArray, sql } from "drizzle-orm"

import { spreadReservation } from "@workspace/domain"

import type { Tx } from "../client.ts"
import { nurseryStock, salesItems, salesReservations } from "../schema.ts"
import type { TenantContext } from "../tenant.ts"
import {
  lockBatchCells,
  SalesBatchNotReadyError,
  SalesNotFoundError,
} from "./shared.ts"

/**
 * Spreads and records reservations for order items:
 * - Locks batches and nursery stock cells FOR UPDATE (lockBatchCells)
 * - Computes reservation spread per line (largest available bed first, ties by name then id)
 * - Updates in-memory cells so subsequent lines see updated reserved counts
 * - Updates nursery_stock.reserved
 * - Upserts sales_reservations
 * - Updates sales_items.reserved_qty
 */
export async function reserveItems(
  tx: Tx,
  ctx: TenantContext,
  items: ReadonlyArray<{ itemId: string; batchId: string; qty: number }>
): Promise<void> {
  const activeItems = items.filter((it) => it.qty > 0)
  if (activeItems.length === 0) return

  const batchIds = [...new Set(activeItems.map((it) => it.batchId))]
  const { batches, cells } = await lockBatchCells(tx, ctx, batchIds)

  for (const bId of batchIds) {
    const b = batches.get(bId)
    if (!b) {
      throw new SalesNotFoundError()
    }
    if (b.status !== "ready") {
      throw new SalesBatchNotReadyError()
    }
  }

  for (const item of activeItems) {
    const batchCells = cells.get(item.batchId) ?? []
    const allocations = spreadReservation(item.qty, batchCells)

    for (const alloc of allocations) {
      // 1. Update in-memory cell
      const memCell = batchCells.find((c) => c.locationId === alloc.locationId)
      if (memCell) {
        memCell.reserved += alloc.qty
      }

      // 2. Update nursery_stock.reserved
      await tx
        .update(nurseryStock)
        .set({ reserved: sql`${nurseryStock.reserved} + ${alloc.qty}` })
        .where(
          and(
            eq(nurseryStock.tenantId, ctx.tenantId),
            eq(nurseryStock.batchId, item.batchId),
            eq(nurseryStock.locationId, alloc.locationId)
          )
        )

      // 3. Upsert sales_reservations
      await tx
        .insert(salesReservations)
        .values({
          tenantId: ctx.tenantId,
          itemId: item.itemId,
          batchId: item.batchId,
          locationId: alloc.locationId,
          qty: alloc.qty,
        })
        .onConflictDoUpdate({
          target: [salesReservations.itemId, salesReservations.locationId],
          set: { qty: sql`${salesReservations.qty} + ${alloc.qty}` },
        })
    }

    // 4. Update sales_items.reserved_qty
    await tx
      .update(salesItems)
      .set({ reservedQty: sql`${salesItems.reservedQty} + ${item.qty}` })
      .where(
        and(
          eq(salesItems.tenantId, ctx.tenantId),
          eq(salesItems.id, item.itemId)
        )
      )
  }
}

/**
 * Releases all reservations for the specified order items:
 * - Locks batches and nursery stock cells FOR UPDATE (lockBatchCells)
 * - Locks sales_reservations rows FOR UPDATE
 * - Decrements nursery_stock.reserved
 * - Deletes sales_reservations rows
 * - Sets sales_items.reserved_qty = 0
 */
export async function releaseItems(
  tx: Tx,
  ctx: TenantContext,
  itemIds: readonly string[]
): Promise<void> {
  const uniqueItemIds = [...new Set(itemIds)]
  if (uniqueItemIds.length === 0) return

  const items = await tx
    .select({
      id: salesItems.id,
      batchId: salesItems.batchId,
      reservedQty: salesItems.reservedQty,
    })
    .from(salesItems)
    .where(
      and(
        eq(salesItems.tenantId, ctx.tenantId),
        inArray(salesItems.id, uniqueItemIds)
      )
    )

  if (items.length === 0) return

  const batchIds = [...new Set(items.map((it) => it.batchId))]
  await lockBatchCells(tx, ctx, batchIds)

  const reservations = await tx
    .select({
      id: salesReservations.id,
      itemId: salesReservations.itemId,
      batchId: salesReservations.batchId,
      locationId: salesReservations.locationId,
      qty: salesReservations.qty,
    })
    .from(salesReservations)
    .where(
      and(
        eq(salesReservations.tenantId, ctx.tenantId),
        inArray(salesReservations.itemId, uniqueItemIds)
      )
    )
    .orderBy(asc(salesReservations.itemId), asc(salesReservations.locationId))
    .for("update")

  for (const r of reservations) {
    await tx
      .update(nurseryStock)
      .set({ reserved: sql`${nurseryStock.reserved} - ${r.qty}` })
      .where(
        and(
          eq(nurseryStock.tenantId, ctx.tenantId),
          eq(nurseryStock.batchId, r.batchId),
          eq(nurseryStock.locationId, r.locationId)
        )
      )
  }

  await tx
    .delete(salesReservations)
    .where(
      and(
        eq(salesReservations.tenantId, ctx.tenantId),
        inArray(salesReservations.itemId, uniqueItemIds)
      )
    )

  await tx
    .update(salesItems)
    .set({ reservedQty: 0 })
    .where(
      and(
        eq(salesItems.tenantId, ctx.tenantId),
        inArray(salesItems.id, uniqueItemIds)
      )
    )
}
