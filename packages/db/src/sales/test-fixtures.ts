import { and, eq, sql } from "drizzle-orm"

import { DEFAULT_ROLES } from "@workspace/domain"

import type { createTestDb } from "../client.ts"
import {
  batchOperations,
  customers,
  deliveries,
  deliveryItems,
  invoices,
  nurseryStock,
  nurseryStockMovements,
  overheadAllocationLines,
  overheadMonths,
  paymentAllocations,
  priceLists,
  productionBatches,
  qualityChecks,
  sachetTypes,
  salesItems,
  salesOrders,
  salesReservations,
  stockLocations,
  tenants,
  treeSpecies,
  customerPayments,
} from "../schema.ts"
import type { TenantContext } from "../tenant.ts"

export type InvoiceTotals = {
  subtotal: bigint
  tvaAmount: bigint
  stampAmount: bigint
  total: bigint
}

export type SalesTenantContexts = {
  A: TenantContext
  sales: TenantContext
  clerk: TenantContext
  accountant: TenantContext
  stockManager: TenantContext
  agronomist: TenantContext
  viewer: TenantContext
  B: TenantContext
}

/**
 * Creates two tenants (A and B) and returns standard actor contexts.
 */
export async function seedSalesTenant(
  testDb: Awaited<ReturnType<typeof createTestDb>>
): Promise<SalesTenantContexts> {
  const [tenantA, tenantB] = await testDb.asAdmin((admin) =>
    admin
      .insert(tenants)
      .values([
        { name: "Pépinière A", slug: `pepiniere-a-${crypto.randomUUID()}` },
        { name: "Pépinière B", slug: `pepiniere-b-${crypto.randomUUID()}` },
      ])
      .returning({ id: tenants.id })
  )
  if (!tenantA || !tenantB) throw new Error("failed to seed tenants")

  const A: TenantContext = {
    tenantId: tenantA.id,
    userId: "owner-a",
    permissions: DEFAULT_ROLES.owner,
  }
  const sales: TenantContext = {
    tenantId: tenantA.id,
    userId: "sales-a",
    permissions: DEFAULT_ROLES.sales,
  }
  const clerk: TenantContext = {
    tenantId: tenantA.id,
    userId: "clerk-a",
    permissions: ["sales.create"],
  }
  const accountant: TenantContext = {
    tenantId: tenantA.id,
    userId: "accountant-a",
    permissions: DEFAULT_ROLES.accountant,
  }
  const stockManager: TenantContext = {
    tenantId: tenantA.id,
    userId: "stock-manager-a",
    permissions: DEFAULT_ROLES.stock_manager,
  }
  const agronomist: TenantContext = {
    tenantId: tenantA.id,
    userId: "agronomist-a",
    permissions: DEFAULT_ROLES.agronomist,
  }
  const viewer: TenantContext = {
    tenantId: tenantA.id,
    userId: "viewer-a",
    permissions: DEFAULT_ROLES.viewer,
  }
  const B: TenantContext = {
    tenantId: tenantB.id,
    userId: "owner-b",
    permissions: DEFAULT_ROLES.owner,
  }

  return { A, sales, clerk, accountant, stockManager, agronomist, viewer, B }
}

export type SeedReadyBatchInput = {
  number: string
  speciesName?: string
  firstSowingDate?: string
  cells: Array<{ locationName: string; type?: string; onHand: number }>
  unitCostPerHealthy?: bigint
  withoutQualityCheck?: boolean
}

/**
 * Seeds a ready batch with locations, on_hand ready stock, quality check, and optional overhead unit cost.
 */
export async function seedReadyBatch(
  testDb: Awaited<ReturnType<typeof createTestDb>>,
  ctx: TenantContext,
  input: SeedReadyBatchInput
): Promise<{ batchId: string; speciesId: string; locations: Record<string, string> }> {
  return testDb.asAdmin(async (admin) => {
    // 1. Species
    const speciesName = input.speciesName ?? "Pin d'Alep"
    const [existingSpecies] = await admin
      .select({ id: treeSpecies.id })
      .from(treeSpecies)
      .where(
        and(
          eq(treeSpecies.tenantId, ctx.tenantId),
          sql`lower(${treeSpecies.nameFr}) = lower(${speciesName})`
        )
      )

    let speciesId = existingSpecies?.id
    if (!speciesId) {
      const [newSpecies] = await admin
        .insert(treeSpecies)
        .values({
          tenantId: ctx.tenantId,
          nameAr: "صنوبر حلبي",
          nameFr: speciesName,
          category: "conifer",
        })
        .returning({ id: treeSpecies.id })
      if (!newSpecies) throw new Error("failed to insert tree species")
      speciesId = newSpecies.id
    }

    // 2. Sachet type
    const [existingSachet] = await admin
      .select({ id: sachetTypes.id })
      .from(sachetTypes)
      .where(eq(sachetTypes.tenantId, ctx.tenantId))
      .limit(1)

    let sachetTypeId = existingSachet?.id
    if (!sachetTypeId) {
      const [newSachet] = await admin
        .insert(sachetTypes)
        .values({
          tenantId: ctx.tenantId,
          code: `ST-${crypto.randomUUID().slice(0, 8)}`,
          name: "Standard Sachet",
        })
        .returning({ id: sachetTypes.id })
      if (!newSachet) throw new Error("failed to insert sachet type")
      sachetTypeId = newSachet.id
    }

    // 3. Batch
    const totalOnHand = input.cells.reduce((sum, c) => sum + c.onHand, 0)
    const sowingDate = input.firstSowingDate ?? "2026-10-06"

    const [batch] = await admin
      .insert(productionBatches)
      .values({
        tenantId: ctx.tenantId,
        number: input.number,
        speciesId,
        sachetTypeId,
        plannedSachets: totalOnHand > 0 ? totalOnHand : 1000,
        status: "ready",
      })
      .returning({ id: productionBatches.id })
    if (!batch) throw new Error("failed to insert production batch")

    // 4. Initial posted sowing operation
    await admin.insert(batchOperations).values({
      tenantId: ctx.tenantId,
      batchId: batch.id,
      type: "sowing",
      opDate: sowingDate,
      status: "posted",
      movementGroupId: crypto.randomUUID(),
      sachetsSown: totalOnHand > 0 ? totalOnHand : 1000,
      resowing: false,
    })

    // 5. Locations and nursery stock cells
    const locations: Record<string, string> = {}
    for (const cell of input.cells) {
      const [existingLoc] = await admin
        .select({ id: stockLocations.id })
        .from(stockLocations)
        .where(
          and(
            eq(stockLocations.tenantId, ctx.tenantId),
            sql`lower(${stockLocations.name}) = lower(${cell.locationName})`
          )
        )

      let locationId = existingLoc?.id
      if (!locationId) {
        const [newLoc] = await admin
          .insert(stockLocations)
          .values({
            tenantId: ctx.tenantId,
            name: cell.locationName,
            type: cell.type ?? "bed",
            active: true,
          })
          .returning({ id: stockLocations.id })
        if (!newLoc) throw new Error("failed to insert stock location")
        locationId = newLoc.id
      }

      locations[cell.locationName] = locationId

      // Nursery stock balance row
      await admin.insert(nurseryStock).values({
        tenantId: ctx.tenantId,
        batchId: batch.id,
        locationId,
        onHand: cell.onHand,
        reserved: 0,
      })

      // Ready_in movement
      if (cell.onHand > 0) {
        await admin.insert(nurseryStockMovements).values({
          tenantId: ctx.tenantId,
          groupId: crypto.randomUUID(),
          batchId: batch.id,
          locationId,
          type: "ready_in",
          qty: cell.onHand,
          postedAt: new Date(`${sowingDate}T12:00:00Z`),
        })
      }
    }

    // 6. Quality check
    if (!input.withoutQualityCheck) {
      await admin.insert(qualityChecks).values({
        tenantId: ctx.tenantId,
        batchId: batch.id,
        checkDate: sowingDate,
        method: "full",
        inspected: totalOnHand,
        healthy: totalOnHand,
        weak: 0,
        rejected: 0,
        estimatedHealthy: totalOnHand,
        status: "approved",
        approvedBy: ctx.userId,
        approvedAt: new Date(),
      })
    }

    // 7. Allocated overhead month if unitCostPerHealthy is specified
    if (input.unitCostPerHealthy !== undefined) {
      const overheadAmount = input.unitCostPerHealthy * BigInt(totalOnHand)
      const [existingMonth] = await admin
        .select({ id: overheadMonths.id })
        .from(overheadMonths)
        .where(
          and(
            eq(overheadMonths.tenantId, ctx.tenantId),
            eq(overheadMonths.month, "2026-11")
          )
        )

      let monthId = existingMonth?.id
      if (!monthId) {
        const [newMonth] = await admin
          .insert(overheadMonths)
          .values({
            tenantId: ctx.tenantId,
            month: "2026-11",
            status: "allocated",
            method: "per_sachet",
            pool: overheadAmount,
            allocatedAt: new Date(),
            allocatedBy: ctx.userId,
          })
          .returning({ id: overheadMonths.id })
        if (!newMonth) throw new Error("failed to insert overhead month")
        monthId = newMonth.id
      } else {
        await admin
          .update(overheadMonths)
          .set({ pool: overheadAmount, status: "allocated" })
          .where(eq(overheadMonths.id, monthId))
      }

      await admin.insert(overheadAllocationLines).values({
        tenantId: ctx.tenantId,
        monthId,
        batchId: batch.id,
        weight: BigInt(totalOnHand > 0 ? totalOnHand : 1000),
        shareMicro: 1000000n,
        amount: overheadAmount,
      })
    }

    return { batchId: batch.id, speciesId, locations }
  })
}

/**
 * Adds extra overhead cost line for a batch in a given month.
 */
export async function addBatchCost(
  testDb: Awaited<ReturnType<typeof createTestDb>>,
  ctx: TenantContext,
  batchId: string,
  month: string,
  amount: bigint
): Promise<void> {
  await testDb.asAdmin(async (admin) => {
    const [existingMonth] = await admin
      .select({ id: overheadMonths.id, pool: overheadMonths.pool })
      .from(overheadMonths)
      .where(
        and(
          eq(overheadMonths.tenantId, ctx.tenantId),
          eq(overheadMonths.month, month)
        )
      )

    let monthId = existingMonth?.id
    if (!monthId) {
      const [newMonth] = await admin
        .insert(overheadMonths)
        .values({
          tenantId: ctx.tenantId,
          month,
          status: "allocated",
          method: "per_sachet",
          pool: amount,
          allocatedAt: new Date(),
          allocatedBy: ctx.userId,
        })
        .returning({ id: overheadMonths.id })
      if (!newMonth) throw new Error("failed to insert overhead month")
      monthId = newMonth.id
    } else {
      const newPool = (existingMonth?.pool ?? 0n) + amount
      await admin
        .update(overheadMonths)
        .set({ pool: newPool })
        .where(eq(overheadMonths.id, monthId))
    }

    const [existingLine] = await admin
      .select({ id: overheadAllocationLines.id, amount: overheadAllocationLines.amount })
      .from(overheadAllocationLines)
      .where(
        and(
          eq(overheadAllocationLines.monthId, monthId),
          eq(overheadAllocationLines.batchId, batchId)
        )
      )

    if (existingLine) {
      await admin
        .update(overheadAllocationLines)
        .set({ amount: existingLine.amount + amount })
        .where(eq(overheadAllocationLines.id, existingLine.id))
    } else {
      await admin.insert(overheadAllocationLines).values({
        tenantId: ctx.tenantId,
        monthId,
        batchId,
        weight: 1000n,
        shareMicro: 1000000n,
        amount,
      })
    }
  })
}

/**
 * Seeds a customer.
 */
export async function seedCustomer(
  testDb: Awaited<ReturnType<typeof createTestDb>>,
  ctx: TenantContext,
  input: { name: string; segment: string; creditLimit?: bigint | null }
): Promise<{ id: string; name: string; segment: string }> {
  return testDb.asAdmin(async (admin) => {
    const [customer] = await admin
      .insert(customers)
      .values({
        tenantId: ctx.tenantId,
        name: input.name,
        segment: input.segment,
        creditLimit: input.creditLimit ?? null,
        active: true,
      })
      .returning({ id: customers.id, name: customers.name, segment: customers.segment })
    if (!customer) throw new Error("failed to insert customer")
    return customer
  })
}

/**
 * Seeds a price list row.
 */
export async function seedPriceRow(
  testDb: Awaited<ReturnType<typeof createTestDb>>,
  ctx: TenantContext,
  input: { segment: string; speciesId: string; ageMonths?: number | null; unitPrice: bigint }
): Promise<string> {
  return testDb.asAdmin(async (admin) => {
    const [row] = await admin
      .insert(priceLists)
      .values({
        tenantId: ctx.tenantId,
        segment: input.segment,
        speciesId: input.speciesId,
        ageMonths: input.ageMonths ?? null,
        unitPrice: input.unitPrice,
        active: true,
      })
      .returning({ id: priceLists.id })
    if (!row) throw new Error("failed to seed price row")
    return row.id
  })
}

/**
 * Seeds a confirmed order with lines, reservations, and updated nursery stock reserved balances.
 */
export async function seedConfirmedOrder(
  testDb: Awaited<ReturnType<typeof createTestDb>>,
  ctx: TenantContext,
  input: {
    customerId: string
    number?: string
    lines: Array<{
      batchId: string
      qty: number
      unitPrice: bigint
      reserve?: Array<{ locationId: string; qty: number }>
    }>
  }
): Promise<{ orderId: string; itemIds: string[] }> {
  return testDb.asAdmin(async (admin) => {
    const orderNumber = input.number ?? `CMD-2026-${crypto.randomUUID().slice(0, 5)}`

    const [order] = await admin
      .insert(salesOrders)
      .values({
        tenantId: ctx.tenantId,
        number: orderNumber,
        customerId: input.customerId,
        orderDate: "2026-10-18",
        status: "confirmed",
        confirmedAt: new Date(),
        confirmedBy: ctx.userId,
      })
      .returning({ id: salesOrders.id })
    if (!order) throw new Error("failed to insert sales order")

    const itemIds: string[] = []

    for (let pos = 0; pos < input.lines.length; pos++) {
      const line = input.lines[pos]
      if (!line) continue

      const reservedTotal = line.reserve ? line.reserve.reduce((s, r) => s + r.qty, 0) : 0

      const [item] = await admin
        .insert(salesItems)
        .values({
          tenantId: ctx.tenantId,
          orderId: order.id,
          position: pos,
          batchId: line.batchId,
          qty: line.qty,
          listPrice: line.unitPrice,
          unitPrice: line.unitPrice,
          reservedQty: reservedTotal,
          dispatchedQty: 0,
          returnedQty: 0,
        })
        .returning({ id: salesItems.id })
      if (!item) throw new Error("failed to insert sales item")
      itemIds.push(item.id)

      if (line.reserve) {
        for (const res of line.reserve) {
          if (res.qty <= 0) continue

          await admin.insert(salesReservations).values({
            tenantId: ctx.tenantId,
            itemId: item.id,
            batchId: line.batchId,
            locationId: res.locationId,
            qty: res.qty,
          })

          await admin
            .update(nurseryStock)
            .set({ reserved: sql`${nurseryStock.reserved} + ${res.qty}` })
            .where(
              and(
                eq(nurseryStock.tenantId, ctx.tenantId),
                eq(nurseryStock.batchId, line.batchId),
                eq(nurseryStock.locationId, res.locationId)
              )
            )
        }
      }
    }

    return { orderId: order.id, itemIds }
  })
}

/**
 * Calculates remaining reservations after consuming dispatch picks.
 */
export function consumeOnDispatch(
  reservations: ReadonlyArray<{ locationId: string; locationName: string; qty: number }>,
  picks: ReadonlyArray<{ locationId: string; qty: number }>
): Array<{ locationId: string; qty: number }> {
  const current = reservations.map((r) => ({
    locationId: r.locationId,
    locationName: r.locationName,
    qty: r.qty,
  }))

  for (const pick of picks) {
    let pickRemaining = pick.qty
    // 1. Consume at the picked location first if present
    const match = current.find((r) => r.locationId === pick.locationId)
    if (match) {
      const take = Math.min(match.qty, pickRemaining)
      match.qty -= take
      pickRemaining -= take
    }

    // 2. Release excess from largest remaining reservations (ties by name then id)
    while (pickRemaining > 0) {
      let bestIdx = -1
      for (let i = 0; i < current.length; i++) {
        const item = current[i]
        if (!item || item.qty <= 0) continue
        if (bestIdx === -1) {
          bestIdx = i
          continue
        }
        const best = current[bestIdx]
        if (!best) continue
        if (item.qty > best.qty) {
          bestIdx = i
        } else if (item.qty === best.qty) {
          if (item.locationName.localeCompare(best.locationName, "fr", { sensitivity: "base" }) < 0) {
            bestIdx = i
          } else if (
            item.locationName.localeCompare(best.locationName, "fr", { sensitivity: "base" }) === 0 &&
            item.locationId < best.locationId
          ) {
            bestIdx = i
          }
        }
      }

      if (bestIdx === -1) {
        break
      }

      const candidate = current[bestIdx]
      if (!candidate) break
      const take = Math.min(candidate.qty, pickRemaining)
      candidate.qty -= take
      pickRemaining -= take
    }
  }

  return current.map((r) => ({ locationId: r.locationId, qty: r.qty }))
}

/**
 * Derives order status based on line dispatched quantities.
 */
export function deriveOrderStatus(
  lines: ReadonlyArray<{ qty: number; dispatched: number }>
): "confirmed" | "partially_delivered" | "delivered" {
  if (lines.length === 0) return "confirmed"
  const allDelivered = lines.every((l) => l.dispatched >= l.qty)
  if (allDelivered) return "delivered"
  const anyDispatched = lines.some((l) => l.dispatched > 0)
  if (anyDispatched) return "partially_delivered"
  return "confirmed"
}

/**
 * Seeds a dispatched delivery, updating nursery stock, reservations, and sales item quantities.
 */
export async function seedDispatchedDelivery(
  testDb: Awaited<ReturnType<typeof createTestDb>>,
  ctx: TenantContext,
  input: {
    orderId: string
    number?: string
    date: string
    items: Array<{ itemId: string; locationId: string; qty: number; unitCost: bigint }>
  }
): Promise<{ deliveryId: string; deliveryItemIds: string[] }> {
  return testDb.asAdmin(async (admin) => {
    const deliveryNumber = input.number ?? `BL-2026-${crypto.randomUUID().slice(0, 5)}`
    const dispatchDate = new Date(`${input.date}T12:00:00Z`)

    const [delivery] = await admin
      .insert(deliveries)
      .values({
        tenantId: ctx.tenantId,
        number: deliveryNumber,
        orderId: input.orderId,
        deliveryDate: input.date,
        status: "dispatched",
        dispatchedAt: dispatchDate,
        dispatchedBy: ctx.userId,
      })
      .returning({ id: deliveries.id })
    if (!delivery) throw new Error("failed to insert delivery")

    const deliveryItemIds: string[] = []

    // Map items by itemId to group picks
    const picksByItem = new Map<string, Array<{ locationId: string; qty: number; unitCost: bigint }>>()
    for (const item of input.items) {
      const list = picksByItem.get(item.itemId) ?? []
      list.push(item)
      picksByItem.set(item.itemId, list)
    }

    for (const [itemId, picks] of picksByItem.entries()) {
      // Find item details
      const [salesItem] = await admin
        .select({
          id: salesItems.id,
          batchId: salesItems.batchId,
          qty: salesItems.qty,
          dispatchedQty: salesItems.dispatchedQty,
          reservedQty: salesItems.reservedQty,
        })
        .from(salesItems)
        .where(
          and(
            eq(salesItems.tenantId, ctx.tenantId),
            eq(salesItems.id, itemId)
          )
        )
      if (!salesItem) throw new Error(`sales item ${itemId} not found`)

      // Read existing reservations for this item
      const existingRes = await admin
        .select({
          id: salesReservations.id,
          locationId: salesReservations.locationId,
          locationName: stockLocations.name,
          qty: salesReservations.qty,
        })
        .from(salesReservations)
        .innerJoin(stockLocations, eq(salesReservations.locationId, stockLocations.id))
        .where(
          and(
            eq(salesReservations.tenantId, ctx.tenantId),
            eq(salesReservations.itemId, itemId)
          )
        )

      // Collect stock changes per cell to update onHand and reserved together
      const cellDeltas = new Map<string, { locationId: string; picked: number; released: number }>()
      const getDelta = (locId: string) => {
        let d = cellDeltas.get(locId)
        if (!d) {
          d = { locationId: locId, picked: 0, released: 0 }
          cellDeltas.set(locId, d)
        }
        return d
      }

      // Insert delivery items and post movements
      let totalItemDispatched = 0
      for (const pick of picks) {
        totalItemDispatched += pick.qty
        getDelta(pick.locationId).picked += pick.qty

        const [deliveryItem] = await admin
          .insert(deliveryItems)
          .values({
            tenantId: ctx.tenantId,
            deliveryId: delivery.id,
            itemId,
            batchId: salesItem.batchId,
            locationId: pick.locationId,
            qty: pick.qty,
            unitCostSnapshot: pick.unitCost,
            returnedQty: 0,
          })
          .returning({ id: deliveryItems.id })
        if (!deliveryItem) throw new Error("failed to insert delivery item")
        deliveryItemIds.push(deliveryItem.id)

        // Post sale nursery movement
        await admin.insert(nurseryStockMovements).values({
          tenantId: ctx.tenantId,
          groupId: crypto.randomUUID(),
          batchId: salesItem.batchId,
          locationId: pick.locationId,
          type: "sale",
          qty: -pick.qty,
          refType: "delivery",
          refId: delivery.id,
          idempotencyKey: `delivery:${deliveryItem.id}`,
          postedAt: dispatchDate,
        })
      }

      // Consume reservations
      const newResMap = consumeOnDispatch(
        existingRes,
        picks.map((p) => ({ locationId: p.locationId, qty: p.qty }))
      )

      let newTotalReserved = 0
      for (const old of existingRes) {
        const matching = newResMap.find((nr) => nr.locationId === old.locationId)
        const newQty = matching ? matching.qty : 0
        const released = old.qty - newQty

        if (newQty > 0) {
          await admin
            .update(salesReservations)
            .set({ qty: newQty })
            .where(eq(salesReservations.id, old.id))
          newTotalReserved += newQty
        } else {
          await admin
            .delete(salesReservations)
            .where(eq(salesReservations.id, old.id))
        }

        if (released > 0) {
          getDelta(old.locationId).released += released
        }
      }

      // Apply unified stock updates per cell so on_hand and reserved move together
      for (const delta of cellDeltas.values()) {
        const setClause: Record<string, unknown> = {}
        if (delta.picked > 0) {
          setClause.onHand = sql`${nurseryStock.onHand} - ${delta.picked}`
        }
        if (delta.released > 0) {
          setClause.reserved = sql`${nurseryStock.reserved} - ${delta.released}`
        }
        if (Object.keys(setClause).length > 0) {
          await admin
            .update(nurseryStock)
            .set(setClause)
            .where(
              and(
                eq(nurseryStock.tenantId, ctx.tenantId),
                eq(nurseryStock.batchId, salesItem.batchId),
                eq(nurseryStock.locationId, delta.locationId)
              )
            )
        }
      }

      // Update sales_items dispatched_qty and reserved_qty
      await admin
        .update(salesItems)
        .set({
          dispatchedQty: salesItem.dispatchedQty + totalItemDispatched,
          reservedQty: newTotalReserved,
        })
        .where(eq(salesItems.id, itemId))
    }

    // Derive and update sales order status
    const allOrderLines = await admin
      .select({
        qty: salesItems.qty,
        dispatched: salesItems.dispatchedQty,
      })
      .from(salesItems)
      .where(
        and(
          eq(salesItems.tenantId, ctx.tenantId),
          eq(salesItems.orderId, input.orderId)
        )
      )

    const nextStatus = deriveOrderStatus(allOrderLines)
    await admin
      .update(salesOrders)
      .set({ status: nextStatus })
      .where(eq(salesOrders.id, input.orderId))

    return { deliveryId: delivery.id, deliveryItemIds }
  })
}

/**
 * Seeds an issued invoice for a delivery.
 */
export async function seedIssuedInvoice(
  testDb: Awaited<ReturnType<typeof createTestDb>>,
  ctx: TenantContext,
  input: {
    deliveryId: string
    number?: string
    paymentTerms: "cash" | "credit"
    invoiceDate: string
    dueDate?: string
    totals: InvoiceTotals
  }
): Promise<string> {
  return testDb.asAdmin(async (admin) => {
    // Find customerId from delivery -> order
    const [del] = await admin
      .select({ orderId: deliveries.orderId })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.tenantId, ctx.tenantId),
          eq(deliveries.id, input.deliveryId)
        )
      )
    if (!del) throw new Error(`delivery ${input.deliveryId} not found`)

    const [order] = await admin
      .select({ customerId: salesOrders.customerId })
      .from(salesOrders)
      .where(
        and(
          eq(salesOrders.tenantId, ctx.tenantId),
          eq(salesOrders.id, del.orderId)
        )
      )
    if (!order) throw new Error(`order ${del.orderId} not found`)

    const invoiceNumber = input.number ?? `FAC-2026-${crypto.randomUUID().slice(0, 5)}`
    const dueDate = input.dueDate ?? input.invoiceDate

    const [inv] = await admin
      .insert(invoices)
      .values({
        tenantId: ctx.tenantId,
        number: invoiceNumber,
        customerId: order.customerId,
        deliveryId: input.deliveryId,
        invoiceDate: input.invoiceDate,
        dueDate,
        paymentTerms: input.paymentTerms,
        subtotal: input.totals.subtotal,
        tvaAmount: input.totals.tvaAmount,
        stampAmount: input.totals.stampAmount,
        total: input.totals.total,
        tvaRateBp: 0,
        headerText: "",
        status: "issued",
      })
      .returning({ id: invoices.id })
    if (!inv) throw new Error("failed to insert invoice")
    return inv.id
  })
}

/**
 * Seeds a customer payment with optional allocations and optional reversal.
 */
export async function seedPayment(
  testDb: Awaited<ReturnType<typeof createTestDb>>,
  ctx: TenantContext,
  input: {
    customerId: string
    amount: bigint
    allocations?: Array<{ invoiceId: string; amount: bigint }>
    reversed?: boolean
  }
): Promise<string> {
  return testDb.asAdmin(async (admin) => {
    const [payment] = await admin
      .insert(customerPayments)
      .values({
        tenantId: ctx.tenantId,
        customerId: input.customerId,
        payDate: "2026-10-18",
        amount: input.amount,
        method: "bank",
        reference: "VIR-001",
        note: null,
      })
      .returning({ id: customerPayments.id })
    if (!payment) throw new Error("failed to insert payment")

    if (input.allocations) {
      for (const a of input.allocations) {
        await admin.insert(paymentAllocations).values({
          tenantId: ctx.tenantId,
          paymentId: payment.id,
          invoiceId: a.invoiceId,
          amount: a.amount,
        })
      }
    }

    if (input.reversed) {
      await admin.insert(customerPayments).values({
        tenantId: ctx.tenantId,
        customerId: input.customerId,
        payDate: "2026-10-18",
        amount: input.amount,
        method: "bank",
        reversesId: payment.id,
        reason: "Test reversal",
      })
    }

    return payment.id
  })
}

/**
 * Scenario A helper from the plan:
 * tenant + batch A (NUR-2026-00012, Pin d'Alep, Planche A 3 000 + Planche B 2 200 + Quarantaine 0, unit cost 1 282n)
 * + customer "Conservation des forêts de Blida" (administration)
 * + price row administration / Pin d'Alep / null age 4 500n.
 */
export async function scenarioA(testDb: Awaited<ReturnType<typeof createTestDb>>) {
  const tenantsCtx = await seedSalesTenant(testDb)
  const { A } = tenantsCtx

  const batchA = await seedReadyBatch(testDb, A, {
    number: "NUR-2026-00012",
    speciesName: "Pin d'Alep",
    firstSowingDate: "2026-10-06",
    cells: [
      { locationName: "Planche A", onHand: 3000 },
      { locationName: "Planche B", onHand: 2200 },
      { locationName: "Quarantaine", type: "quarantine", onHand: 0 },
    ],
    unitCostPerHealthy: 1282n,
  })

  const customer = await seedCustomer(testDb, A, {
    name: "Conservation des forêts de Blida",
    segment: "administration",
  })

  const priceRowId = await seedPriceRow(testDb, A, {
    segment: "administration",
    speciesId: batchA.speciesId,
    ageMonths: null,
    unitPrice: 4500n,
  })

  return {
    ...tenantsCtx,
    batch: batchA,
    customer,
    priceRowId,
  }
}

export type ScenarioAContext = Awaited<ReturnType<typeof scenarioA>>
