import { and, desc, eq, gte, lte } from "drizzle-orm"

import {
  can,
  isValidIsoDate,
  ValidationError,
} from "@workspace/domain"

import type { Db, Tx } from "../client.ts"
import {
  nurseryStock,
  nurseryStockMovements,
  productionBatches,
  stockLocations,
  treeSpecies,
} from "../schema.ts"
import { PermissionDeniedError, type TenantContext } from "../tenant.ts"
import { withTx } from "../care/schedules.ts"

export function checkNurseryStockReadPermission(ctx: TenantContext): void {
  if (
    !can(ctx.permissions, "batch.create") &&
    !can(ctx.permissions, "batch.approve") &&
    !can(ctx.permissions, "quality.approve") &&
    !can(ctx.permissions, "care.record") &&
    !can(ctx.permissions, "reports.view.agronomy") &&
    !can(ctx.permissions, "reports.view.production") &&
    !can(ctx.permissions, "reports.view.stock")
  ) {
    throw new PermissionDeniedError("reports.view.agronomy")
  }
}

export type ListNurseryStockFilter = {
  speciesId?: string
  locationId?: string
  batchId?: string
}

export type NurseryStockRow = {
  id: string
  batchId: string
  batchNumber: string
  batchStatus: string
  speciesId: string
  speciesNameAr: string
  speciesNameFr: string
  locationId: string
  locationName: string
  onHand: number
  reserved: number
  available: number
}

export async function listNurseryStock(
  db: Db | Tx,
  ctx: TenantContext,
  filter?: ListNurseryStockFilter
): Promise<NurseryStockRow[]> {
  checkNurseryStockReadPermission(ctx)

  return withTx(db, ctx, null, async (tx) => {
    const conditions = [eq(nurseryStock.tenantId, ctx.tenantId)]

    if (filter?.speciesId) {
      conditions.push(eq(productionBatches.speciesId, filter.speciesId))
    }
    if (filter?.locationId) {
      conditions.push(eq(nurseryStock.locationId, filter.locationId))
    }
    if (filter?.batchId) {
      conditions.push(eq(nurseryStock.batchId, filter.batchId))
    }

    const rows = await tx
      .select({
        id: nurseryStock.id,
        batchId: nurseryStock.batchId,
        batchNumber: productionBatches.number,
        batchStatus: productionBatches.status,
        speciesId: productionBatches.speciesId,
        speciesNameAr: treeSpecies.nameAr,
        speciesNameFr: treeSpecies.nameFr,
        locationId: nurseryStock.locationId,
        locationName: stockLocations.name,
        locationType: stockLocations.type,
        locationActive: stockLocations.active,
        onHand: nurseryStock.onHand,
        reserved: nurseryStock.reserved,
      })
      .from(nurseryStock)
      .innerJoin(productionBatches, eq(nurseryStock.batchId, productionBatches.id))
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .innerJoin(stockLocations, eq(nurseryStock.locationId, stockLocations.id))
      .where(and(...conditions))
      .orderBy(productionBatches.number, stockLocations.name)

    return rows.map((r) => ({
      id: r.id,
      batchId: r.batchId,
      batchNumber: r.batchNumber,
      batchStatus: r.batchStatus,
      speciesId: r.speciesId,
      speciesNameAr: r.speciesNameAr,
      speciesNameFr: r.speciesNameFr,
      locationId: r.locationId,
      locationName: r.locationName,
      onHand: r.onHand,
      reserved: r.reserved,
      available:
        !r.locationActive || r.locationType === "quarantine"
          ? 0
          : Math.max(0, r.onHand - r.reserved),
    }))
  })
}

export type ListNurseryMovementsFilter = {
  batchId?: string
  locationId?: string
  type?: string
  fromDate?: string
  toDate?: string
}

export type NurseryMovementRow = {
  id: string
  groupId: string
  batchId: string
  batchNumber: string
  speciesId: string
  speciesNameFr: string
  locationId: string
  locationName: string
  type: string
  qty: number
  reason: string | null
  refType: string | null
  refId: string | null
  reversesId: string | null
  idempotencyKey: string | null
  postedAt: Date
  createdAt: Date
  createdBy: string | null
}

export async function listNurseryMovements(
  db: Db | Tx,
  ctx: TenantContext,
  filter?: ListNurseryMovementsFilter
): Promise<NurseryMovementRow[]> {
  checkNurseryStockReadPermission(ctx)

  const dateErrors: Record<string, string> = {}
  if (filter?.fromDate !== undefined && filter?.fromDate !== null) {
    if (typeof filter.fromDate !== "string" || !isValidIsoDate(filter.fromDate.trim())) {
      dateErrors.fromDate = "errors.field.date"
    }
  }
  if (filter?.toDate !== undefined && filter?.toDate !== null) {
    if (typeof filter.toDate !== "string" || !isValidIsoDate(filter.toDate.trim())) {
      dateErrors.toDate = "errors.field.date"
    }
  }
  if (Object.keys(dateErrors).length > 0) {
    throw new ValidationError(dateErrors)
  }
  if (
    filter?.fromDate &&
    filter?.toDate &&
    filter.fromDate.trim() > filter.toDate.trim()
  ) {
    throw new ValidationError({
      fromDate: "errors.field.range",
      toDate: "errors.field.range",
    })
  }

  return withTx(db, ctx, null, async (tx) => {
    const conditions = [eq(nurseryStockMovements.tenantId, ctx.tenantId)]

    if (filter?.batchId) {
      conditions.push(eq(nurseryStockMovements.batchId, filter.batchId))
    }
    if (filter?.locationId) {
      conditions.push(eq(nurseryStockMovements.locationId, filter.locationId))
    }
    if (filter?.type) {
      conditions.push(eq(nurseryStockMovements.type, filter.type))
    }
    if (filter?.fromDate) {
      conditions.push(gte(nurseryStockMovements.postedAt, new Date(filter.fromDate.trim() + "T00:00:00.000Z")))
    }
    if (filter?.toDate) {
      conditions.push(lte(nurseryStockMovements.postedAt, new Date(filter.toDate.trim() + "T23:59:59.999Z")))
    }

    const rows = await tx
      .select({
        id: nurseryStockMovements.id,
        groupId: nurseryStockMovements.groupId,
        batchId: nurseryStockMovements.batchId,
        batchNumber: productionBatches.number,
        speciesId: productionBatches.speciesId,
        speciesNameFr: treeSpecies.nameFr,
        locationId: nurseryStockMovements.locationId,
        locationName: stockLocations.name,
        type: nurseryStockMovements.type,
        qty: nurseryStockMovements.qty,
        reason: nurseryStockMovements.reason,
        refType: nurseryStockMovements.refType,
        refId: nurseryStockMovements.refId,
        reversesId: nurseryStockMovements.reversesId,
        idempotencyKey: nurseryStockMovements.idempotencyKey,
        postedAt: nurseryStockMovements.postedAt,
        createdAt: nurseryStockMovements.createdAt,
        createdBy: nurseryStockMovements.createdBy,
      })
      .from(nurseryStockMovements)
      .innerJoin(productionBatches, eq(nurseryStockMovements.batchId, productionBatches.id))
      .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
      .innerJoin(stockLocations, eq(nurseryStockMovements.locationId, stockLocations.id))
      .where(and(...conditions))
      .orderBy(desc(nurseryStockMovements.postedAt), desc(nurseryStockMovements.id))

    return rows
  })
}
