import { and, asc, desc, eq, inArray, sql } from "drizzle-orm"

import {
  can,
  COST_SCALE,
  formatScaled,
  movementValue,
  parseScaled,
  QTY_SCALE,
  ValidationError,
} from "@workspace/domain"

import type { Db } from "../client.ts"
import {
  materialLots,
  materialValuation,
  materials,
  stockBalances,
  stockLocations,
  stockMovements,
} from "../schema.ts"
import { readPolicies } from "../settings/policies.ts"
import { PermissionDeniedError, runAsTenant, type TenantContext } from "../tenant.ts"

export type BalanceRow = {
  materialId: string
  materialName: string
  baseUnit: string
  locationId: string
  locationName: string
  lotId: string
  lotCode: string
  isAuto: boolean
  expiryDate: string | null
  onHand: string
  unitCost: string | null
  value: string | null
  minStock: string | null
  low: boolean
  expired: boolean
  expiringSoon: boolean
}

export type ListBalancesFilter = {
  materialId?: string
  locationId?: string
  lowOnly?: boolean
  expiringWithinDays?: number
}

export type LotRow = {
  id: string
  materialId: string
  materialName: string
  baseUnit: string
  lotCode: string
  isAuto: boolean
  expiryDate: string | null
  germinationPct: number | null
  unitCost: string | null
  receivedAt: string
  onHand: string
}

export type ListLotsFilter = {
  materialId?: string
  includeEmpty?: boolean
}

export type MovementRow = {
  id: string
  groupId: string
  type: string
  materialId: string
  materialName: string
  baseUnit: string
  lotCode: string
  isAuto: boolean
  locationId: string
  locationName: string
  qty: string
  unitCost: string | null
  value: string | null
  reason: string | null
  refType: string | null
  refId: string | null
  reversesId: string | null
  reversed: boolean
  postedAt: Date
  createdBy: string | null
}

export type ListMovementsFilter = {
  materialId?: string
  locationId?: string
  groupId?: string
  type?: string
  from?: string
  to?: string
  limit?: number
  cursor?: string
}

export type ListMovementsResult = {
  rows: MovementRow[]
  nextCursor: string | null
}

export function checkStockReadPermission(ctx: TenantContext): void {
  const hasPermission =
    can(ctx.permissions, "stock.issue") ||
    can(ctx.permissions, "stock.receive") ||
    can(ctx.permissions, "stock.adjust") ||
    can(ctx.permissions, "reports.view.stock")
  if (!hasPermission) {
    throw new PermissionDeniedError("reports.view.stock")
  }
}

function canViewCosts(ctx: TenantContext): boolean {
  return can(ctx.permissions, "stock.receive") || can(ctx.permissions, "reports.view.finance")
}

export async function listBalances(
  db: Db,
  ctx: TenantContext,
  filter?: ListBalancesFilter
): Promise<BalanceRow[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkStockReadPermission(ctx)
    const costsVisible = canViewCosts(ctx)
    const policies = await readPolicies(tx)
    const isWA = policies["costing.valuation"] === "weighted_average"
    const expiringWithinDays = filter?.expiringWithinDays ?? 30

    // 1. Get material totals across all locations to evaluate low stock
    const materialTotals = await tx
      .select({
        materialId: stockBalances.materialId,
        totalOnHand: sql<string>`coalesce(sum(${stockBalances.onHand}), 0)`,
      })
      .from(stockBalances)
      .groupBy(stockBalances.materialId)

    const materialTotalMap = new Map<string, bigint>()
    for (const row of materialTotals) {
      materialTotalMap.set(row.materialId, parseScaled(row.totalOnHand, QTY_SCALE))
    }

    // 2. Query balances excluding on_hand = 0
    const conditions = [sql`coalesce(${stockBalances.onHand}::numeric, 0) <> 0`]
    if (filter?.materialId) {
      conditions.push(eq(stockBalances.materialId, filter.materialId))
    }
    if (filter?.locationId) {
      conditions.push(eq(stockBalances.locationId, filter.locationId))
    }

    const rows = await tx
      .select({
        materialId: stockBalances.materialId,
        materialName: materials.name,
        baseUnit: materials.baseUnit,
        minStock: materials.minStock,
        locationId: stockBalances.locationId,
        locationName: stockLocations.name,
        lotId: stockBalances.lotId,
        lotCode: materialLots.lotCode,
        isAuto: materialLots.isAuto,
        expiryDate: materialLots.expiryDate,
        lotUnitCost: materialLots.unitCost,
        onHand: stockBalances.onHand,
        valuationAvgCost: materialValuation.avgUnitCost,
      })
      .from(stockBalances)
      .innerJoin(materials, eq(stockBalances.materialId, materials.id))
      .innerJoin(stockLocations, eq(stockBalances.locationId, stockLocations.id))
      .innerJoin(materialLots, eq(stockBalances.lotId, materialLots.id))
      .leftJoin(materialValuation, eq(stockBalances.materialId, materialValuation.materialId))
      .where(and(...conditions))
      .orderBy(asc(materials.name), asc(materialLots.lotCode), asc(stockLocations.name))

    const today = new Date()
    const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())

    const result: BalanceRow[] = []
    for (const r of rows) {
      let low = false
      if (r.minStock !== null) {
        const minStockMilli = parseScaled(r.minStock.toFixed(QTY_SCALE), QTY_SCALE)
        const totalMilli = materialTotalMap.get(r.materialId) ?? 0n
        low = totalMilli < minStockMilli
      }

      if (filter?.lowOnly && !low) {
        continue
      }

      let expired = false
      let expiringSoon = false
      if (r.expiryDate !== null) {
        const parts = r.expiryDate.split("-").map(Number)
        const y = parts[0] ?? 0
        const m = (parts[1] ?? 1) - 1
        const d = parts[2] ?? 1
        const expUtc = Date.UTC(y, m, d)
        const diffDays = Math.floor((expUtc - todayUtc) / 86400000)
        expired = diffDays < 0
        expiringSoon = !expired && diffDays <= expiringWithinDays
      }

      let unitCost: string | null = null
      let value: string | null = null

      if (costsVisible) {
        const chosenCostStr = isWA ? (r.valuationAvgCost ?? "0.000000") : (r.lotUnitCost ?? "0.000000")
        unitCost = chosenCostStr
        const costMicro = parseScaled(chosenCostStr, COST_SCALE)
        const onHandMilli = parseScaled(r.onHand, QTY_SCALE)
        const valCentimes = movementValue(onHandMilli, costMicro)
        value = valCentimes.toString()
      }

      result.push({
        materialId: r.materialId,
        materialName: r.materialName,
        baseUnit: r.baseUnit,
        locationId: r.locationId,
        locationName: r.locationName,
        lotId: r.lotId,
        lotCode: r.lotCode,
        isAuto: r.isAuto,
        expiryDate: r.expiryDate,
        onHand: formatScaled(parseScaled(r.onHand, QTY_SCALE), QTY_SCALE),
        unitCost,
        value,
        minStock: r.minStock !== null ? r.minStock.toFixed(QTY_SCALE) : null,
        low,
        expired,
        expiringSoon,
      })
    }

    return result
  })
}

export async function listLots(
  db: Db,
  ctx: TenantContext,
  filter?: ListLotsFilter
): Promise<LotRow[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkStockReadPermission(ctx)
    const costsVisible = canViewCosts(ctx)

    const lotBalances = await tx
      .select({
        lotId: stockBalances.lotId,
        totalOnHand: sql<string>`coalesce(sum(${stockBalances.onHand}), 0)`,
      })
      .from(stockBalances)
      .groupBy(stockBalances.lotId)

    const lotBalanceMap = new Map<string, bigint>()
    for (const lb of lotBalances) {
      lotBalanceMap.set(lb.lotId, parseScaled(lb.totalOnHand, QTY_SCALE))
    }

    const conditions = []
    if (filter?.materialId) {
      conditions.push(eq(materialLots.materialId, filter.materialId))
    }

    const rows = await tx
      .select({
        id: materialLots.id,
        materialId: materialLots.materialId,
        materialName: materials.name,
        baseUnit: materials.baseUnit,
        lotCode: materialLots.lotCode,
        isAuto: materialLots.isAuto,
        expiryDate: materialLots.expiryDate,
        germinationPct: materialLots.germinationPct,
        unitCost: materialLots.unitCost,
        receivedAt: materialLots.receivedAt,
      })
      .from(materialLots)
      .innerJoin(materials, eq(materialLots.materialId, materials.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(
        asc(materials.name),
        asc(materialLots.expiryDate),
        asc(materialLots.receivedAt),
        asc(materialLots.id)
      )

    const result: LotRow[] = []
    for (const r of rows) {
      const onHandMilli = lotBalanceMap.get(r.id) ?? 0n
      if (!filter?.includeEmpty && onHandMilli <= 0n) {
        continue
      }

      result.push({
        id: r.id,
        materialId: r.materialId,
        materialName: r.materialName,
        baseUnit: r.baseUnit,
        lotCode: r.lotCode,
        isAuto: r.isAuto,
        expiryDate: r.expiryDate,
        germinationPct: r.germinationPct,
        unitCost: costsVisible ? (r.unitCost ?? null) : null,
        receivedAt: r.receivedAt.toISOString(),
        onHand: formatScaled(onHandMilli, QTY_SCALE),
      })
    }

    return result
  })
}

export async function listMovements(
  db: Db,
  ctx: TenantContext,
  filter?: ListMovementsFilter
): Promise<ListMovementsResult> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkStockReadPermission(ctx)
    const costsVisible = canViewCosts(ctx)

    const limit = filter?.limit ?? 50
    if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new ValidationError({ limit: "errors.field.range" })
    }

    const conditions = []
    if (filter?.materialId) {
      conditions.push(eq(stockMovements.materialId, filter.materialId))
    }
    if (filter?.locationId) {
      conditions.push(eq(stockMovements.locationId, filter.locationId))
    }
    if (filter?.groupId) {
      conditions.push(eq(stockMovements.groupId, filter.groupId))
    }
    if (filter?.type) {
      conditions.push(eq(stockMovements.type, filter.type))
    }
    if (filter?.from) {
      conditions.push(sql`${stockMovements.postedAt} >= ${new Date(filter.from)}`)
    }
    if (filter?.to) {
      conditions.push(sql`${stockMovements.postedAt} <= ${new Date(filter.to)}`)
    }
    if (filter?.cursor) {
      const [cursorPostedAt, cursorId] = filter.cursor.split("|")
      if (cursorPostedAt && cursorId) {
        const cDate = new Date(cursorPostedAt)
        conditions.push(
          sql`(${stockMovements.postedAt} < ${cDate} or (${stockMovements.postedAt} = ${cDate} and ${stockMovements.id} < ${cursorId}))`
        )
      }
    }

    const fetched = await tx
      .select({
        id: stockMovements.id,
        groupId: stockMovements.groupId,
        type: stockMovements.type,
        materialId: stockMovements.materialId,
        materialName: materials.name,
        baseUnit: materials.baseUnit,
        lotCode: materialLots.lotCode,
        isAuto: materialLots.isAuto,
        locationId: stockMovements.locationId,
        locationName: stockLocations.name,
        qty: stockMovements.qty,
        unitCost: stockMovements.unitCost,
        value: stockMovements.value,
        reason: stockMovements.reason,
        refType: stockMovements.refType,
        refId: stockMovements.refId,
        reversesId: stockMovements.reversesId,
        postedAt: stockMovements.postedAt,
        createdBy: stockMovements.createdBy,
      })
      .from(stockMovements)
      .innerJoin(materials, eq(stockMovements.materialId, materials.id))
      .innerJoin(stockLocations, eq(stockMovements.locationId, stockLocations.id))
      .innerJoin(materialLots, eq(stockMovements.lotId, materialLots.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(desc(stockMovements.postedAt), desc(stockMovements.id))
      .limit(limit + 1)

    const hasMore = fetched.length > limit
    const pageRows = hasMore ? fetched.slice(0, limit) : fetched

    const pageIds = pageRows.map((r) => r.id)
    const reversalRows =
      pageIds.length > 0
        ? await tx
            .select({ reversesId: stockMovements.reversesId })
            .from(stockMovements)
            .where(inArray(stockMovements.reversesId, pageIds))
        : []
    const reversedSet = new Set(
      reversalRows.map((r) => r.reversesId).filter((id): id is string => id !== null)
    )

    const lastRow = pageRows[pageRows.length - 1]
    const nextCursor =
      hasMore && lastRow ? `${lastRow.postedAt.toISOString()}|${lastRow.id}` : null

    const rows: MovementRow[] = pageRows.map((r) => ({
      id: r.id,
      groupId: r.groupId,
      type: r.type,
      materialId: r.materialId,
      materialName: r.materialName,
      baseUnit: r.baseUnit,
      lotCode: r.lotCode,
      isAuto: r.isAuto,
      locationId: r.locationId,
      locationName: r.locationName,
      qty: formatScaled(parseScaled(r.qty, QTY_SCALE), QTY_SCALE),
      unitCost: costsVisible ? r.unitCost : null,
      value: costsVisible ? r.value.toString() : null,
      reason: r.reason,
      refType: r.refType,
      refId: r.refId,
      reversesId: r.reversesId,
      reversed: reversedSet.has(r.id),
      postedAt: r.postedAt,
      createdBy: r.createdBy,
    }))

    return { rows, nextCursor }
  })
}

export type LowStockRow = {
  materialId: string
  materialName: string
  baseUnit: string
  onHand: string
  minStock: string
}

export async function listLowStock(
  db: Db,
  ctx: TenantContext
): Promise<LowStockRow[]> {
  return runAsTenant(db, ctx, null, async (tx) => {
    checkStockReadPermission(ctx)

    const rows = await tx
      .select({
        materialId: materials.id,
        materialName: materials.name,
        baseUnit: materials.baseUnit,
        minStock: materials.minStock,
        totalOnHand: sql<string>`coalesce(sum(${stockBalances.onHand}), 0)`,
      })
      .from(materials)
      .leftJoin(stockBalances, eq(materials.id, stockBalances.materialId))
      .where(
        and(
          eq(materials.active, true),
          sql`${materials.minStock} is not null`
        )
      )
      .groupBy(materials.id, materials.name, materials.baseUnit, materials.minStock)
      .having(sql`coalesce(sum(${stockBalances.onHand}), 0)::numeric < ${materials.minStock}::numeric`)
      .orderBy(asc(materials.name))

    return rows.map((r) => {
      const minStockNum = Number(r.minStock)
      const totalMilli = parseScaled(String(r.totalOnHand), QTY_SCALE)
      return {
        materialId: r.materialId,
        materialName: r.materialName,
        baseUnit: r.baseUnit,
        onHand: formatScaled(totalMilli, QTY_SCALE),
        minStock: minStockNum.toFixed(QTY_SCALE),
      }
    })
  })
}
