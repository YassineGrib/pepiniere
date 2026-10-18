import { createServerFn } from "@tanstack/react-start"
import { and, asc, eq, inArray } from "drizzle-orm"
import { z } from "zod"

import {
  batchOperations,
  cancelCareRecord,
  countLateCareTasks,
  getCareRecord,
  listCareRecords,
  listCareTasks,
  listGrowingBatchesAtLocation,
  materialLots,
  materials,
  PermissionDeniedError,
  postponeCareTask,
  productionBatches,
  recordCare,
  runAsTenant,
  skipCareTask,
  stockBalances,
  stockLocations,
  treeSpecies
  
  
  
  
  
  
  
} from "@workspace/db"
import type {CareRecordBatchShare, CareRecordConsumedMaterial, CareRecordDetail, CareRecordTaskDone, CareTaskDetail, GrowingBatchSummary, LaborEntryDetail} from "@workspace/db";
import {
  can,
  CARE_STEP_TYPES,
  CARE_TASK_STATUSES,
  formatScaled,
  QTY_SCALE
  
  
  
} from "@workspace/domain"
import type {BaseUnit, CareStepType, CareTaskStatus} from "@workspace/domain";

import { action  } from "./action"
import type {ActionResult} from "./action";
import { tenantFn } from "./tenant"

export type { ActionResult, CareStepType, CareTaskStatus }

// -----------------------------------------------------------------------------
// DTOs
// -----------------------------------------------------------------------------

export type CareTaskDetailDto = Omit<CareTaskDetail, "createdAt"> & {
  createdAt: string
}

export type CareRecordBatchShareDto = Omit<CareRecordBatchShare, "shareMicro"> & {
  shareMicro: string
  sharePct: number
}

export type CareRecordTaskDoneDto = CareRecordTaskDone

export type CareRecordConsumedMaterialDto = CareRecordConsumedMaterial

export type LaborEntryDetailDto = Omit<LaborEntryDetail, "createdAt"> & {
  createdAt: string
}

export type CareRecordDetailDto = Omit<CareRecordDetail, "createdAt" | "batches" | "labor"> & {
  createdAt: string
  batches: CareRecordBatchShareDto[]
  labor: LaborEntryDetailDto[]
}

export type GrowingBatchSummaryDto = GrowingBatchSummary

export type CareFormBatchOption = {
  id: string
  number: string
  speciesId: string
  speciesName: string
  speciesNameAr: string
  speciesNameFr: string
  locationId: string | null
  locationName: string | null
  sownSachets: number
}

export type CareFormLocationOption = {
  id: string
  name: string
  type: string
}

export type CareFormMaterialOption = {
  id: string
  name: string
  category: string
  baseUnit: BaseUnit
  tracksLots: boolean
  tracksExpiry: boolean
}

export type CareFormLotOption = {
  id: string
  materialId: string
  locationId: string
  lotCode: string
  isAuto: boolean
  expiryDate: string | null
  onHand: string
  receivedAt: string
}

export type CareFormOptions = {
  batches: CareFormBatchOption[]
  locations: CareFormLocationOption[]
  materials: CareFormMaterialOption[]
  lots: CareFormLotOption[]
}

function toCareTaskDetailDto(task: CareTaskDetail): CareTaskDetailDto {
  return {
    ...task,
    createdAt: task.createdAt.toISOString(),
  }
}

function toCareRecordDetailDto(rec: CareRecordDetail): CareRecordDetailDto {
  return {
    ...rec,
    createdAt: rec.createdAt.toISOString(),
    batches: rec.batches.map((b) => ({
      ...b,
      shareMicro: b.shareMicro.toString(),
      sharePct: Number((Number(b.shareMicro) / 10000).toFixed(2)),
    })),
    labor: rec.labor.map((l) => ({
      ...l,
      createdAt: l.createdAt.toISOString(),
    })),
  }
}

// -----------------------------------------------------------------------------
// Queries & Options
// -----------------------------------------------------------------------------

export const getCareFormOptions = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .handler(async ({ context }): Promise<CareFormOptions> => {
    try {
      if (
        !can(context.tenant.permissions, "care.schedule") &&
        !can(context.tenant.permissions, "care.record") &&
        !can(context.tenant.permissions, "batch.create") &&
        !can(context.tenant.permissions, "reports.view.agronomy")
      ) {
        throw new PermissionDeniedError("care.record")
      }

      return await runAsTenant(context.appDb, context.tenant, null, async (tx) => {
        // 1. Growing batches
        const batches = await tx
          .select({
            id: productionBatches.id,
            number: productionBatches.number,
            speciesId: productionBatches.speciesId,
            speciesNameAr: treeSpecies.nameAr,
            speciesNameFr: treeSpecies.nameFr,
            locationId: productionBatches.locationId,
            locationName: stockLocations.name,
          })
          .from(productionBatches)
          .innerJoin(treeSpecies, eq(productionBatches.speciesId, treeSpecies.id))
          .leftJoin(stockLocations, eq(productionBatches.locationId, stockLocations.id))
          .where(
            and(
              eq(productionBatches.tenantId, context.tenant.tenantId),
              eq(productionBatches.status, "growing")
            )
          )
          .orderBy(asc(productionBatches.number))

        const batchIds = batches.map((b) => b.id)
        const sownMap = new Map<string, number>()
        if (batchIds.length > 0) {
          const sowingOps = await tx
            .select({
              batchId: batchOperations.batchId,
              sachetsSown: batchOperations.sachetsSown,
            })
            .from(batchOperations)
            .where(
              and(
                eq(batchOperations.tenantId, context.tenant.tenantId),
                inArray(batchOperations.batchId, batchIds),
                eq(batchOperations.type, "sowing"),
                eq(batchOperations.status, "posted"),
                eq(batchOperations.resowing, false)
              )
            )
          for (const op of sowingOps) {
            sownMap.set(op.batchId, (sownMap.get(op.batchId) ?? 0) + (op.sachetsSown ?? 0))
          }
        }

        const batchOptions: CareFormBatchOption[] = batches.map((b) => ({
          id: b.id,
          number: b.number,
          speciesId: b.speciesId,
          speciesName: b.speciesNameFr,
          speciesNameAr: b.speciesNameAr,
          speciesNameFr: b.speciesNameFr,
          locationId: b.locationId,
          locationName: b.locationName,
          sownSachets: sownMap.get(b.id) ?? 0,
        }))

        // 2. Active Locations
        const locations = await tx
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

        // 3. Active Materials (mass/volume or all)
        const matRows = await tx
          .select({
            id: materials.id,
            name: materials.name,
            category: materials.category,
            baseUnit: materials.baseUnit,
            tracksLots: materials.tracksLots,
            tracksExpiry: materials.tracksExpiry,
          })
          .from(materials)
          .where(
            and(
              eq(materials.tenantId, context.tenant.tenantId),
              eq(materials.active, true)
            )
          )
          .orderBy(asc(materials.name))

        const matOptions: CareFormMaterialOption[] = matRows.map((m) => ({
          ...m,
          baseUnit: (m.baseUnit === "g" || m.baseUnit === "ml" ? m.baseUnit : "unit"),
        }))

        // 4. Lots with onHand balances
        const lotRows = await tx
          .select({
            id: materialLots.id,
            materialId: materialLots.materialId,
            lotCode: materialLots.lotCode,
            isAuto: materialLots.isAuto,
            expiryDate: materialLots.expiryDate,
            receivedAt: materialLots.receivedAt,
          })
          .from(materialLots)
          .innerJoin(materials, eq(materialLots.materialId, materials.id))
          .where(
            and(
              eq(materialLots.tenantId, context.tenant.tenantId),
              eq(materials.active, true)
            )
          )
          .orderBy(asc(materialLots.lotCode))

        const balanceRows = await tx
          .select({
            lotId: stockBalances.lotId,
            materialId: stockBalances.materialId,
            locationId: stockBalances.locationId,
            onHand: stockBalances.onHand,
          })
          .from(stockBalances)
          .where(eq(stockBalances.tenantId, context.tenant.tenantId))

        const balanceMap = new Map<string, string>()
        for (const b of balanceRows) {
          balanceMap.set(`${b.lotId}:${b.locationId}`, b.onHand)
        }

        const lotOptions: CareFormLotOption[] = []
        for (const loc of locations) {
          for (const lot of lotRows) {
            const onHand = balanceMap.get(`${lot.id}:${loc.id}`) ?? formatScaled(0n, QTY_SCALE)
            lotOptions.push({
              id: lot.id,
              materialId: lot.materialId,
              locationId: loc.id,
              lotCode: lot.lotCode,
              isAuto: lot.isAuto,
              expiryDate: lot.expiryDate,
              receivedAt: lot.receivedAt.toISOString(),
              onHand,
            })
          }
        }

        return {
          batches: batchOptions,
          locations,
          materials: matOptions,
          lots: lotOptions,
        }
      })
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const listCareTasksInput = z
  .object({
    view: z.enum(["today", "late", "upcoming", "all"]).optional(),
    batchId: z.string().uuid().optional(),
    locationId: z.string().uuid().optional(),
    type: z.enum(CARE_STEP_TYPES).optional(),
    status: z.enum(CARE_TASK_STATUSES).optional(),
  })
  .optional()

export const listCareTasksFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listCareTasksInput.parse(input))
  .handler(async ({ context, data }): Promise<{ tasks: CareTaskDetailDto[] }> => {
    try {
      const tasks = await listCareTasks(context.appDb, context.tenant, data ?? undefined)
      return { tasks: tasks.map(toCareTaskDetailDto) }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const listCareRecordsInput = z
  .object({
    batchId: z.string().uuid().optional(),
    type: z.enum(CARE_STEP_TYPES).optional(),
    status: z.enum(["posted", "cancelled"]).optional(),
    fromDate: z.string().optional(),
    toDate: z.string().optional(),
  })
  .optional()

export const listCareRecordsFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listCareRecordsInput.parse(input))
  .handler(async ({ context, data }): Promise<{ records: CareRecordDetailDto[] }> => {
    try {
      const records = await listCareRecords(context.appDb, context.tenant, data ?? undefined)
      return { records: records.map(toCareRecordDetailDto) }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const getCareRecordInput = z.object({
  id: z.string().uuid(),
})

export const getCareRecordDetail = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => getCareRecordInput.parse(input))
  .handler(async ({ context, data }): Promise<{ detail: CareRecordDetailDto }> => {
    try {
      const detail = await getCareRecord(context.appDb, context.tenant, data.id)
      return { detail: toCareRecordDetailDto(detail) }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

export const countLateCareTasksFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .handler(async ({ context }): Promise<{ count: number }> => {
    try {
      const count = await countLateCareTasks(context.appDb, context.tenant)
      return { count }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

const listGrowingBatchesAtLocationInput = z.object({
  locationId: z.string().uuid(),
})

export const listGrowingBatchesAtLocationFn = createServerFn({ method: "GET" })
  .middleware([tenantFn])
  .validator((input: unknown) => listGrowingBatchesAtLocationInput.parse(input))
  .handler(async ({ context, data }): Promise<{ batches: GrowingBatchSummaryDto[] }> => {
    try {
      const batches = await listGrowingBatchesAtLocation(
        context.appDb,
        context.tenant,
        data.locationId
      )
      return { batches }
    } catch (error) {
      if (error instanceof PermissionDeniedError) {
        throw new Error("errors.permission")
      }
      throw error
    }
  })

// -----------------------------------------------------------------------------
// Mutations
// -----------------------------------------------------------------------------

const postponeCareTaskInput = z.object({
  id: z.string().uuid(),
  newDate: z.string().min(1),
})

export const postponeCareTaskFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => postponeCareTaskInput.parse(input))
  .handler(
    ({
      context,
      data,
    }): Promise<
      ActionResult<{
        id: string
        status: "postponed"
        dueDate: string
        postponedTo: string
      }>
    > =>
      action(async () => {
        return await postponeCareTask(context.appDb, context.tenant, data.id, data.newDate)
      })
  )

const skipCareTaskInput = z.object({
  id: z.string().uuid(),
  reason: z.string().min(1).max(500),
})

export const skipCareTaskFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => skipCareTaskInput.parse(input))
  .handler(
    ({
      context,
      data,
    }): Promise<
      ActionResult<{
        id: string
        status: "skipped"
        skipReason: string
      }>
    > =>
      action(async () => {
        return await skipCareTask(context.appDb, context.tenant, data.id, data.reason)
      })
  )

const recordCareInput = z.object({
  input: z.unknown(),
  idempotencyKey: z.string().max(100).optional(),
})

export const recordCareFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => recordCareInput.parse(input))
  .handler(
    ({ context, data }): Promise<ActionResult<CareRecordDetailDto>> =>
      action(async () => {
        const raw =
          typeof data.input === "object" && data.input !== null
            ? {
                ...(data.input as Record<string, unknown>),
                ...(data.idempotencyKey ? { idempotencyKey: data.idempotencyKey } : {}),
              }
            : data.input
        const record = await recordCare(context.appDb, context.tenant, raw)
        return toCareRecordDetailDto(record)
      })
  )

const cancelCareRecordInput = z.object({
  id: z.string().uuid(),
  reason: z.string().min(1).max(500),
})

export const cancelCareRecordFn = createServerFn({ method: "POST" })
  .middleware([tenantFn])
  .validator((input: unknown) => cancelCareRecordInput.parse(input))
  .handler(
    ({
      context,
      data,
    }): Promise<
      ActionResult<{
        id: string
        status: "cancelled"
        cancelReason: string
      }>
    > =>
      action(async () => {
        return await cancelCareRecord(context.appDb, context.tenant, data.id, data.reason)
      })
  )
