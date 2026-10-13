import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { and, asc, eq, sql } from "drizzle-orm"

import {
  materialLots,
  materials,
  stockBalances,
  stockLocations,
  PermissionDeniedError,
  runAsTenant,
  listBalances,
  listLots,
  listMovements,
  listCounts,
  getCount,
  startCount,
  addCountLine,
  setCountedQty,
  postCount,
  cancelCount,
  postStock,
  reverseStock,
  type BalanceRow,
  type LotRow,
  type PostStockResult,
  type CountDetailLine,
} from "@workspace/db"
import {
  can,
  suggestLots,
  parseScaled,
  formatScaled,
  QTY_SCALE,
  COST_SCALE,
  STOCK_MOVEMENT_KINDS,
  type StockMovementKind,
  type LotBalance,
  type BaseUnit,
} from "@workspace/domain"

import { action, type ActionResult } from "./action"
import { tenantFn } from "./tenant"

export type BalanceRowDto = BalanceRow
export type LotRowDto = LotRow

export type CountSummaryRowDto = {
  id: string
  label: string | null
  locationId: string | null
  locationName: string | null
  status: string
  startedAt: string
  postedAt: string | null
  lineCount: number
  differenceCount: number
}

export type CountDetailLineDto = CountDetailLine

export type CountDetailDto = {
  id: string
  label: string | null
  locationId: string | null
  locationName: string | null
  status: string
  startedAt: string
  postedAt: string | null
  postingGroupId: string | null
  createdAt: string
  createdBy: string | null
  lineCount: number
  differenceCount: number
  lines: CountDetailLineDto[]
}

export type MovementRowDto = {
  id: string
  groupId: string
  type: string
  materialId: string
  materialName: string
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
  postedAt: string
  createdBy: string | null
}

export type StockMaterialOption = {
  id: string
  name: string
  category: string
  baseUnit: BaseUnit
  tracksLots: boolean
  tracksExpiry: boolean
}

export type StockLocationOption = {
  id: string
  name: string
  type: string
}

export type StockLotOption = {
  id: string
  materialId: string
  locationId: string
  lotCode: string
  isAuto: boolean
  expiryDate: string | null
  onHand: string
  receivedAt: string
}

export type StockFormOptions = {
  materials: StockMaterialOption[]
  locations: StockLocationOption[]
  lots: StockLotOption[]
}

const getStockOverviewInput = z
  .object({
    materialId: z.string().optional(),
    locationId: z.string().optional(),
    lowOnly: z.boolean().optional(),
    expiringWithinDays: z.number().int().optional(),
  })
  .optional()

export const getStockOverview = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getStockOverviewInput.parse(input))
  .handler(async ({ context, data }): Promise<{ rows: BalanceRowDto[] }> => {
    try {
      const rows = await listBalances(context.appDb, context.tenant, data ?? undefined)
      return { rows }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getLotsInput = z
  .object({
    materialId: z.string().optional(),
    includeEmpty: z.boolean().optional(),
  })
  .optional()

export const getLots = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getLotsInput.parse(input))
  .handler(async ({ context, data }): Promise<{ rows: LotRowDto[] }> => {
    try {
      const rows = await listLots(context.appDb, context.tenant, data ?? undefined)
      return { rows }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getMovementsInput = z
  .object({
    materialId: z.string().optional(),
    locationId: z.string().optional(),
    type: z.string().optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    limit: z.number().int().optional(),
    cursor: z.string().optional(),
  })
  .optional()

export const getMovements = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getMovementsInput.parse(input))
  .handler(async ({ context, data }): Promise<{ rows: MovementRowDto[]; nextCursor: string | null }> => {
    try {
      const result = await listMovements(context.appDb, context.tenant, data ?? undefined)
      const rows: MovementRowDto[] = result.rows.map((r) => ({
        ...r,
        postedAt: r.postedAt instanceof Date ? r.postedAt.toISOString() : String(r.postedAt),
      }))
      return { rows, nextCursor: result.nextCursor }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getStockFormOptionsInput = z.object({}).optional()

export const getStockFormOptions = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getStockFormOptionsInput.parse(input))
  .handler(async ({ context }): Promise<StockFormOptions> => {
    const hasPermission =
      can(context.tenant.permissions, "stock.issue") ||
      can(context.tenant.permissions, "stock.receive") ||
      can(context.tenant.permissions, "stock.adjust") ||
      can(context.tenant.permissions, "reports.view.stock")

    if (!hasPermission) {
      throw new Error("errors.permission")
    }

    return runAsTenant(context.appDb, context.tenant, null, async (tx) => {
      const materialRows = await tx
        .select({
          id: materials.id,
          name: materials.name,
          category: materials.category,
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

      const balanceRows = await tx
        .select({
          lotId: stockBalances.lotId,
          materialId: stockBalances.materialId,
          locationId: stockBalances.locationId,
          onHand: stockBalances.onHand,
          lotCode: materialLots.lotCode,
          isAuto: materialLots.isAuto,
          expiryDate: materialLots.expiryDate,
          receivedAt: materialLots.receivedAt,
          unitCost: materialLots.unitCost,
        })
        .from(stockBalances)
        .innerJoin(materialLots, eq(stockBalances.lotId, materialLots.id))
        .innerJoin(materials, eq(stockBalances.materialId, materials.id))
        .innerJoin(stockLocations, eq(stockBalances.locationId, stockLocations.id))
        .where(
          and(
            eq(materials.active, true),
            eq(stockLocations.active, true),
            sql`coalesce(${stockBalances.onHand}::numeric, 0) > 0`
          )
        )

      const groups = new Map<
        string,
        Array<{ row: (typeof balanceRows)[number]; balance: LotBalance }>
      >()

      for (const b of balanceRows) {
        const key = `${b.materialId}:${b.locationId}`
        let group = groups.get(key)
        if (!group) {
          group = []
          groups.set(key, group)
        }
        group.push({
          row: b,
          balance: {
            lotId: b.lotId,
            receivedAt: b.receivedAt,
            expiryDate: b.expiryDate,
            onHandMilli: parseScaled(b.onHand, QTY_SCALE),
            unitCostMicro: parseScaled(b.unitCost ?? "0", COST_SCALE),
          },
        })
      }

      const sortedLots: StockLotOption[] = []
      for (const group of groups.values()) {
        const suggested = suggestLots(group.map((g) => g.balance))
        const rowMap = new Map(group.map((g) => [g.row.lotId, g.row]))
        for (const item of suggested) {
          const row = rowMap.get(item.lotId)
          if (row) {
            sortedLots.push({
              id: row.lotId,
              materialId: row.materialId,
              locationId: row.locationId,
              lotCode: row.lotCode,
              isAuto: row.isAuto,
              expiryDate: row.expiryDate,
              onHand: formatScaled(item.onHandMilli, QTY_SCALE),
              receivedAt: row.receivedAt.toISOString(),
            })
          }
        }
      }

      return {
        materials: materialRows.map((m) => ({
          id: m.id,
          name: m.name,
          category: m.category,
          baseUnit: m.baseUnit as BaseUnit,
          tracksLots: m.tracksLots,
          tracksExpiry: m.tracksExpiry,
        })),
        locations: locationRows.map((l) => ({
          id: l.id,
          name: l.name,
          type: l.type,
        })),
        lots: sortedLots,
      }
    })
  })

const postStockInput = z.object({
  kind: z.enum(STOCK_MOVEMENT_KINDS),
  idempotencyKey: z.string().min(1).max(100),
  lines: z.array(z.unknown()),
})

export const postStockFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => postStockInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<PostStockResult>> =>
      action(async () => {
        return await postStock(context.appDb, context.tenant, {
          kind: data.kind as StockMovementKind,
          idempotencyKey: data.idempotencyKey,
          lines: data.lines,
        })
      })
  )

const reverseStockInput = z.object({
  movementId: z.string().uuid(),
  reason: z.string().min(1).max(500),
})

export const reverseStockFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => reverseStockInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ groupId: string }>> =>
      action(async () => {
        return await reverseStock(context.appDb, context.tenant, data.movementId, data.reason)
      })
  )

const getCountsInput = z.object({}).optional()

export const getCounts = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getCountsInput.parse(input))
  .handler(async ({ context }): Promise<{ rows: CountSummaryRowDto[] }> => {
    try {
      const rows = await listCounts(context.appDb, context.tenant)
      return {
        rows: rows.map((r) => ({
          ...r,
          startedAt: r.startedAt.toISOString(),
          postedAt: r.postedAt ? r.postedAt.toISOString() : null,
        })),
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getCountDetailInput = z.object({
  id: z.string().uuid(),
})

export const getCountDetail = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getCountDetailInput.parse(input))
  .handler(async ({ context, data }): Promise<{ detail: CountDetailDto }> => {
    try {
      const detail = await getCount(context.appDb, context.tenant, data.id)
      return {
        detail: {
          ...detail,
          startedAt: detail.startedAt.toISOString(),
          postedAt: detail.postedAt ? detail.postedAt.toISOString() : null,
          createdAt: detail.createdAt.toISOString(),
        },
      }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const startCountInput = z.object({
  locationId: z
    .string()
    .nullable()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : null)),
  label: z.string().max(80).nullable().optional(),
})

export const startCountFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => startCountInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ id: string }>> =>
      action(async () => {
        return await startCount(context.appDb, context.tenant, {
          locationId: data.locationId ?? null,
          label: data.label ?? null,
        })
      })
  )

const addCountLineInput = z.object({
  countId: z.string().uuid(),
  materialId: z.string().uuid(),
  lotId: z.string().uuid(),
  locationId: z.string().uuid(),
})

export const addCountLineFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => addCountLineInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ lineId: string }>> =>
      action(async () => {
        return await addCountLine(context.appDb, context.tenant, data.countId, {
          materialId: data.materialId,
          lotId: data.lotId,
          locationId: data.locationId,
        })
      })
  )

const setCountedQtyInput = z.object({
  countId: z.string().uuid(),
  lineId: z.string().uuid(),
  counted: z.string().nullable(),
})

export const setCountedQtyFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => setCountedQtyInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ success: true }>> =>
      action(async () => {
        await setCountedQty(
          context.appDb,
          context.tenant,
          data.countId,
          data.lineId,
          data.counted
        )
        return { success: true }
      })
  )

const postCountInput = z.object({
  countId: z.string().uuid(),
})

export const postCountFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => postCountInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ groupId: string | null }>> =>
      action(async () => {
        return await postCount(context.appDb, context.tenant, data.countId)
      })
  )

const cancelCountInput = z.object({
  countId: z.string().uuid(),
})

export const cancelCountFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => cancelCountInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<{ success: true }>> =>
      action(async () => {
        await cancelCount(context.appDb, context.tenant, data.countId)
        return { success: true }
      })
  )
